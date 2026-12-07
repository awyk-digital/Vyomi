import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { validateVrSubmission } from '@/lib/vrLeads';

/**
 * Public endpoint for the VR walkthrough interest form (opened from the QR code).
 * No sign-in: validated, rate limited per IP and protected by a honeypot field.
 */

const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > MAX_PER_WINDOW;
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid form data.' } }, { status: 400 });
  }

  // Honeypot: real people never see or fill this field.
  if (String(body.website || '').trim()) {
    return NextResponse.json({ ok: true });
  }

  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) {
    return NextResponse.json(
      { error: { code: 'TOO_MANY', message: 'Too many submissions. Please try again in a few minutes.' } },
      { status: 429 }
    );
  }

  const result = validateVrSubmission(body);
  if (!result.ok) {
    return NextResponse.json(
      { error: { code: 'INVALID', field: result.field, message: result.message } },
      { status: 400 }
    );
  }

  // Same mobile number already registered for the walkthrough in the last 24h:
  // update that entry instead of creating a duplicate.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const row: Record<string, unknown> = {
    ...result.row,
    user_agent: (req.headers.get('user-agent') || '').slice(0, 300),
  };

  const { data: existing, error: findErr } = await supabaseAdmin
    .from('vr_walkthrough_leads')
    .select('id')
    .eq('phone', row.phone as string)
    .gt('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1);

  if (findErr) {
    console.error('[VR walkthrough] lookup failed:', findErr.message);
    return NextResponse.json(
      { error: { code: 'SERVER_ERROR', message: 'Could not save your details right now. Please try again.' } },
      { status: 500 }
    );
  }

  // On a resubmit, only overwrite fields the person filled in this time,
  // so an earlier email / age / date etc. is not wiped by a shorter second entry.
  const changes = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null && v !== ''));

  const { error } =
    existing && existing.length > 0
      ? await supabaseAdmin
          .from('vr_walkthrough_leads')
          .update({ ...changes, updated_at: new Date().toISOString() })
          .eq('id', existing[0].id)
      : await supabaseAdmin.from('vr_walkthrough_leads').insert(row);

  if (error) {
    console.error('[VR walkthrough] save failed:', error.message);
    return NextResponse.json(
      { error: { code: 'SERVER_ERROR', message: 'Could not save your details right now. Please try again.' } },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
