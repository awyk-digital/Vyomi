import { NextResponse } from 'next/server';
import { getAdminSession, MANAGEMENT_ROLES } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { mapVrLead, VR_STATUSES } from '@/lib/vrLeads';
import { logActivity } from '@/lib/activity';

/** Updates the follow-up status and staff notes of a VR walkthrough submission. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: { code: 'BAD_ID' } }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (body.status !== undefined) {
    if (!(VR_STATUSES as readonly string[]).includes(body.status)) {
      return NextResponse.json({ error: { code: 'INVALID', message: 'Unknown status.' } }, { status: 400 });
    }
    update.status = body.status;
  }
  if (body.staffNotes !== undefined) {
    update.staff_notes = String(body.staffNotes || '').trim().slice(0, 1000) || null;
  }

  const { data, error } = await supabaseAdmin
    .from('vr_walkthrough_leads')
    .update(update)
    .eq('id', id)
    .select('*')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: error.message } }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  }
  return NextResponse.json({ item: mapVrLead(data) });
}

/** Permanently deletes a VR walkthrough submission (managers and admins). Recorded in the activity log. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: { code: 'BAD_ID' } }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from('vr_walkthrough_leads')
    .delete()
    .eq('id', id)
    .select('full_name, phone')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: error.message } }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Record not found.' } }, { status: 404 });
  }

  await logActivity({
    adminId: session.id,
    adminName: session.name,
    adminRole: session.role,
    action: 'VR_LEAD_DELETED',
    entityType: 'VR_WALKTHROUGH',
    entityId: id,
    details: { name: data.full_name, phone: data.phone },
  });

  return NextResponse.json({ success: true });
}
