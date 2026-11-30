import { NextResponse } from 'next/server';
import { getAdminSession, MANAGEMENT_ROLES } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { logActivity } from '@/lib/activity';

function calculateDiffDays(endDateStr: string | null | undefined): number {
  if (!endDateStr) return 9999;
  const end = new Date(endDateStr);
  if (Number.isNaN(end.getTime())) return 9999;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(end);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export async function GET(req: Request) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const filter = searchParams.get('filter') || 'ALL';

  const { data, error } = await supabaseAdmin
    .from('registrations')
    .select(
      'reference, status, amount_inr, start_date, end_date, created_at, notes, ' +
        'clients(full_name, phone, email, member_code), packages(name), payments(method, status)'
    );

  if (error) {
    return NextResponse.json({ error: { code: 'DB_ERROR', message: error.message } }, { status: 500 });
  }

  const one = <T,>(v: T | T[] | null | undefined): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

  let rows = (data || []).map((r: any) => {
    const c = one(r.clients);
    const p = one(r.packages);
    const diffDays = calculateDiffDays(r.end_date);
    const expiryStatus = diffDays < 0 ? 'Ended' : diffDays === 0 ? 'Ends today' : diffDays === 1 ? 'Ends in 1 day' : 'Ends in 7 days';
    return { r, c, p, diffDays, expiryStatus };
  });

  // Strictly filter only <= 7 days or ended
  rows = rows.filter((item) => item.diffDays <= 7);

  if (filter === 'ENDED') rows = rows.filter((item) => item.diffDays < 0);
  else if (filter === 'ONE_WEEK') rows = rows.filter((item) => item.diffDays >= 0 && item.diffDays <= 7);

  if (q) {
    rows = rows.filter(({ r, c }) =>
      [r.reference, c?.full_name, c?.phone, c?.email, c?.member_code].some((v) => (v || '').toLowerCase().includes(q))
    );
  }

  // Sort: Ended first, then ending in 7 days
  rows.sort((a, b) => {
    const aEnded = a.diffDays < 0;
    const bEnded = b.diffDays < 0;
    if (aEnded !== bEnded) return aEnded ? -1 : 1;
    if (aEnded) return b.diffDays - a.diffDays;
    return a.diffDays - b.diffDays;
  });

  const esc = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const header = [
    'Reference',
    'Member ID',
    'Name',
    'Phone',
    'Email',
    'Plan',
    'Plan Ends Date',
    'Expiry Status',
    'Days Remaining/Overdue',
  ];

  const lines = rows.map(({ r, c, p, diffDays, expiryStatus }) =>
    [
      r.reference,
      c?.member_code,
      c?.full_name,
      c?.phone,
      c?.email,
      p?.name,
      r.end_date,
      expiryStatus,
      diffDays < 0 ? `${Math.abs(diffDays)} days overdue` : `${diffDays} days remaining`,
    ]
      .map(esc)
      .join(',')
  );

  const csv = '\uFEFF' + [header.map(esc).join(','), ...lines].join('\r\n');
  const filename = `vyomi-plan-expiries-${new Date().toISOString().slice(0, 10)}.csv`;

  await logActivity({
    adminId: session.id,
    adminName: session.name,
    adminRole: session.role,
    action: 'EXPIRIES_EXPORTED',
    entityType: 'REPORTS',
    entityId: filename,
    details: { count: rows.length, filter, search: q || null },
  });

  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
