import { NextResponse } from 'next/server';
import { getAdminSession, MANAGEMENT_ROLES, SUPER_ADMIN_ONLY } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/activity';
import { signedPhotoUrls } from '@/lib/memberPhoto';
import {
  checkEmailAlreadyRegistered,
  checkPhoneAlreadyRegistered,
  DUPLICATE_EMAIL_MESSAGE,
  DUPLICATE_PHONE_MESSAGE,
} from '@/lib/registrationPhone';

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

  const { id } = await params;

  // 1. Try Supabase
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    const selectCols = [
      'id',
      'reference',
      'status',
      'preferred_slot',
      'start_date',
      'end_date',
      'amount_inr',
      'notes',
      'created_at',
      'photo_path',
      'clients(id, full_name, phone, email, gender, member_code, fitness_goal, created_at, photo_path)',
      'packages(id, name, duration_days, price_inr)',
      'payments(id, method, status, utr_number, paid_at, amount_inr, created_at)'
    ].join(', ');

    let query = supabaseAdmin
      .from('registrations')
      .select(selectCols);

    if (isUuid) {
      query = query.eq('id', id);
    } else {
      query = query.eq('reference', id);
    }

    const { data: rawRow, error } = await query.maybeSingle();

    if (rawRow && !error) {
      const row = rawRow as any;
      const clientData = Array.isArray(row.clients) ? row.clients[0] : row.clients;
      const packageData = Array.isArray(row.packages) ? row.packages[0] : row.packages;
      const paymentList = Array.isArray(row.payments) ? row.payments : row.payments ? [row.payments] : [];
      const paymentData = paymentList[0];

      const amountInr = Number(row.amount_inr || 0);
      const totalPaise = Math.round(amountInr * 100);
      const rawMethod = paymentData?.method || (row.status === 'PENDING_CASH_COLLECTION' ? 'CASH' : 'UPI');

      const mappedReg = {
        id: row.id,
        reference: row.reference,
        pricePaise: totalPaise,
        joiningFeePaise: 0,
        discountPaise: 0,
        gstPaise: Math.round((totalPaise * 0.18) / 1.18),
        totalPaise,
        status: row.status,
        startDate: row.start_date,
        endDate: row.end_date,
        preferredSlot: row.preferred_slot,
        referralSource: 'Direct Intake',
        acceptedTermsAt: row.created_at,
        acceptedIp: '127.0.0.1',
        notes: row.notes,
        createdAt: row.created_at,
        client: {
          id: clientData?.id,
          fullName: clientData?.full_name || 'Valued Member',
          phone: clientData?.phone || '',
          email: clientData?.email || '',
          dateOfBirth: row.start_date || '1995-01-01',
          gender: clientData?.gender || 'Prefer not to say',
          address: 'Patamata, Vijayawada',
          memberCode: clientData?.member_code,
          fitnessGoal: clientData?.fitness_goal || 'Luxury Wellness & Conditioning',
          medicalNotes: null,
          emergencyContactName: 'Self',
          emergencyContactPhone: clientData?.phone || '',
          guardianName: null,
        },
        package: {
          id: packageData?.id || 'pkg-vip-1y',
          name: packageData?.name || 'VIP Membership',
          durationDays: packageData?.duration_days || 365,
          pricePaise: totalPaise,
          joiningFeePaise: 0,
          isActive: true,
        },
        payment: {
          id: paymentData?.id || `pay-${row.id.slice(0, 8)}`,
          registrationId: row.id,
          method: rawMethod,
          amountPaise: totalPaise,
          currency: 'INR',
          status: paymentData?.status || (row.status === 'CONFIRMED' ? 'PAID' : 'PENDING_COLLECTION'),
          paidAt: paymentData?.paid_at || (row.status === 'CONFIRMED' ? row.created_at : null),
          createdAt: paymentData?.created_at || row.created_at,
        },
      };

      const photoPath = row.photo_path || clientData?.photo_path || null;
      const urls = await signedPhotoUrls([photoPath]);
      return NextResponse.json({ registration: { ...mappedReg, photoUrl: photoPath ? urls[photoPath] || null : null } });
    }
  } catch (err) {
    console.warn('Supabase fetch failed, falling back to local DB:', err);
  }

  // Fallback to local DB
  const reg = db.findRegistrationByRef(id);
  if (!reg) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Registration record not found' } }, { status: 404 });
  }

  return NextResponse.json({ registration: reg });
}

async function findRegistrationRow(id: string) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  const q = supabaseAdmin.from('registrations').select('id, reference, client_id, status');
  const { data } = await (isUuid ? q.eq('id', id) : q.eq('reference', id)).maybeSingle();
  return data as { id: string; reference: string; client_id: string; status: string } | null;
}

/** Edit member details / notes. Saves to Supabase. */
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not allowed.' } }, { status: 403 });
  }

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const reg = await findRegistrationRow(id);
  if (!reg) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Registration not found.' } }, { status: 404 });
  }

  const clean = (v: unknown) => String(v ?? '').replace(/<[^>]*>?/gm, '').trim();

  // Member (client) fields
  const clientUpdate: Record<string, unknown> = {};
  if (body.fullName !== undefined) {
    const name = clean(body.fullName);
    if (name.length < 2) return NextResponse.json({ error: { code: 'INVALID', message: 'Name is too short.' } }, { status: 400 });
    clientUpdate.full_name = name;
  }
  if (body.phone !== undefined) {
    const phone = clean(body.phone).replace(/\D/g, '');
    if (phone.length !== 10) return NextResponse.json({ error: { code: 'INVALID', message: 'Mobile number must be 10 digits.' } }, { status: 400 });
    const phoneCheck = await checkPhoneAlreadyRegistered(phone);
    if (phoneCheck.exists && phoneCheck.existingClientId !== reg.client_id) {
      return NextResponse.json({ error: { code: 'DUPLICATE_PHONE', message: DUPLICATE_PHONE_MESSAGE } }, { status: 409 });
    }
    clientUpdate.phone = phone;
  }
  if (body.email !== undefined) {
    const email = clean(body.email).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: { code: 'INVALID', message: 'Email address is not valid.' } }, { status: 400 });
    }
    if (email) {
      const emailCheck = await checkEmailAlreadyRegistered(email, reg.client_id);
      if (emailCheck.exists) {
        return NextResponse.json({ error: { code: 'DUPLICATE_EMAIL', message: DUPLICATE_EMAIL_MESSAGE } }, { status: 409 });
      }
    }
    clientUpdate.email = email || null;
  }
  if (body.gender !== undefined) clientUpdate.gender = clean(body.gender);
  if (body.fitnessGoal !== undefined) clientUpdate.fitness_goal = clean(body.fitnessGoal);

  // Registration fields
  const regUpdate: Record<string, unknown> = {};
  if (body.notes !== undefined) regUpdate.notes = clean(body.notes).slice(0, 2000) || null;
  if (body.preferredSlot !== undefined) regUpdate.preferred_slot = clean(body.preferredSlot);
  if (body.startDate) regUpdate.start_date = clean(body.startDate);
  if (body.endDate) regUpdate.end_date = clean(body.endDate);

  if (Object.keys(clientUpdate).length) {
    clientUpdate.updated_at = new Date().toISOString();
    const { error } = await supabaseAdmin.from('clients').update(clientUpdate).eq('id', reg.client_id);
    if (error) {
      const isDup = error.code === '23505';
      const msg = isDup
        ? /email/i.test(error.message || '')
          ? DUPLICATE_EMAIL_MESSAGE
          : 'Another member already uses this mobile number.'
        : error.message;
      return NextResponse.json({ error: { code: 'DB_ERROR', message: msg } }, { status: isDup ? 409 : 400 });
    }
  }
  if (Object.keys(regUpdate).length) {
    regUpdate.updated_at = new Date().toISOString();
    const { error } = await supabaseAdmin.from('registrations').update(regUpdate).eq('id', reg.id);
    if (error) return NextResponse.json({ error: { code: 'DB_ERROR', message: error.message } }, { status: 500 });
  }

  await logActivity({
    adminId: session.id,
    adminName: session.name,
    adminRole: session.role,
    action: body.notes !== undefined && Object.keys(body).length === 1 ? 'NOTES_UPDATED' : 'MEMBER_UPDATED',
    entityType: 'REGISTRATION',
    entityId: reg.reference,
    details: { ...clientUpdate, ...regUpdate },
  });

  return NextResponse.json({ success: true });
}

/**
 * Permanently delete a member registration record, payments, receipts,
 * and orphaned client profile. Super Admin only.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession(SUPER_ADMIN_ONLY);
  if (!session) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Only the Super Admin can delete member records.' } },
      { status: 403 }
    );
  }

  const { id } = await params;
  const url = new URL(req.url);
  const reasonParam = url.searchParams.get('reason') || '';

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

  // 1. Check Supabase
  let deletedFromSupabase = false;
  let clientName = '';
  let clientPhone = '';
  let refCode = id;
  let regId = id;
  let clientId = '';
  let photoPath: string | null = null;

  try {
    const q = supabaseAdmin
      .from('registrations')
      .select('id, reference, client_id, amount_inr, photo_path, clients(id, full_name, phone)');

    const { data: reg, error } = await (isUuid ? q.eq('id', id) : q.eq('reference', id)).maybeSingle();

    if (reg && !error) {
      regId = reg.id;
      refCode = reg.reference;
      clientId = reg.client_id;
      photoPath = reg.photo_path || null;
      const clientData = Array.isArray(reg.clients) ? reg.clients[0] : reg.clients;
      clientName = clientData?.full_name || '';
      clientPhone = clientData?.phone || '';

      // 1a. Delete receipts
      try {
        await supabaseAdmin.from('receipts').delete().eq('registration_reference', refCode);
      } catch (err) {
        console.warn('Failed deleting receipts:', err);
      }

      // 1b. Delete payments
      const { error: payErr } = await supabaseAdmin.from('payments').delete().eq('registration_id', regId);
      if (payErr) console.warn('Payment delete warning:', payErr.message);

      // 1c. Delete registration
      const { error: regDelErr } = await supabaseAdmin.from('registrations').delete().eq('id', regId);
      if (regDelErr) {
        console.error('Supabase registration delete failed:', regDelErr);
        return NextResponse.json(
          { error: { code: 'DB_ERROR', message: `Could not delete registration: ${regDelErr.message}` } },
          { status: 500 }
        );
      }
      deletedFromSupabase = true;

      // 1d. Clean up client if no other registrations exist
      if (clientId) {
        const { count } = await supabaseAdmin
          .from('registrations')
          .select('id', { count: 'exact', head: true })
          .eq('client_id', clientId);
        if (!count || count === 0) {
          await supabaseAdmin.from('clients').delete().eq('id', clientId);
        }
      }

      // 1e. Clean up member photo from Supabase Storage if present
      if (photoPath) {
        try {
          await supabaseAdmin.storage.from('member-photos').remove([photoPath]);
        } catch (err) {
          console.warn('Could not remove member photo from storage:', err);
        }
      }
    }
  } catch (err) {
    console.warn('Supabase delete attempt had an issue:', err);
  }

  // 2. Also delete from local db
  const deletedFromLocal = db.deleteRegistration(
    refCode,
    session.id,
    session.name,
    reasonParam || 'Super admin permanently deleted record'
  );

  if (!deletedFromSupabase && !deletedFromLocal) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Registration record not found.' } },
      { status: 404 }
    );
  }

  // 3. Log audit activity
  await logActivity({
    adminId: session.id,
    adminName: session.name,
    adminRole: session.role,
    action: 'RECORD_DELETED',
    entityType: 'REGISTRATION',
    entityId: refCode,
    details: {
      registrationId: regId,
      clientName,
      clientPhone,
      reason: reasonParam || 'Permanently deleted by Super Admin',
      deletedAtIST: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    },
  });

  return NextResponse.json({
    success: true,
    message: `Record ${refCode} permanently deleted.`,
  });
}
