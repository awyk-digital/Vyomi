import { NextResponse } from 'next/server';
import { getAdminSession, MANAGEMENT_ROLES } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { db } from '@/lib/db';
import { signedPhotoUrls } from '@/lib/memberPhoto';

export interface ExpiryMemberItem {
  id: string;
  reference: string;
  totalPaise: number;
  status: string;
  startDate: string;
  endDate: string | null;
  createdAt: string;
  photoUrl?: string | null;
  diffDays: number;
  expiryStatus: 'ENDED' | 'TODAY' | 'ENDING_SOON' | 'ACTIVE';
  client?: {
    fullName: string;
    phone: string;
    email: string;
    memberCode: string | null;
  };
  package?: {
    name: string;
    durationDays: number;
  };
  payment?: {
    method: string;
    status: string;
  };
}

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

function getExpiryCategory(diffDays: number): 'ENDED' | 'TODAY' | 'ENDING_SOON' | 'ACTIVE' {
  if (diffDays < 0) return 'ENDED';
  if (diffDays === 0) return 'TODAY';
  if (diffDays <= 7) return 'ENDING_SOON';
  return 'ACTIVE';
}

export async function GET(req: Request) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q') || undefined;
  const filter = searchParams.get('filter') || 'ALL';
  const page = parseInt(searchParams.get('page') || '1', 10);
  const pageSize = parseInt(searchParams.get('pageSize') || '15', 10);

  let rawList: any[] = [];

  // 1. Fetch from Supabase
  try {
    const selectCols = [
      'id',
      'reference',
      'status',
      'start_date',
      'end_date',
      'amount_inr',
      'created_at',
      'photo_path',
      'clients(id, full_name, phone, email, member_code, photo_path)',
      'packages(name, duration_days)',
      'payments(id, method, status)'
    ].join(', ');

    const { data: supaRows, error } = await supabaseAdmin
      .from('registrations')
      .select(selectCols);

    if (!error && supaRows) {
      rawList = supaRows.map((row: any) => {
        const clientData = Array.isArray(row.clients) ? row.clients[0] : row.clients;
        const packageData = Array.isArray(row.packages) ? row.packages[0] : row.packages;
        const paymentList = Array.isArray(row.payments) ? row.payments : row.payments ? [row.payments] : [];
        const paymentData = paymentList[0];
        const amountNum = Number(row.amount_inr || 0);

        return {
          id: row.id,
          reference: row.reference,
          totalPaise: Math.round(amountNum * 100),
          status: row.status,
          startDate: row.start_date,
          endDate: row.end_date,
          createdAt: row.created_at,
          photoPath: row.photo_path || clientData?.photo_path || null,
          client: {
            fullName: clientData?.full_name || 'Valued Member',
            phone: clientData?.phone || '',
            email: clientData?.email || '',
            memberCode: clientData?.member_code || null,
          },
          package: {
            name: packageData?.name || 'VIP Membership',
            durationDays: packageData?.duration_days || 365,
          },
          payment: {
            method: paymentData?.method || (row.status === 'PENDING_CASH_COLLECTION' ? 'CASH' : 'UPI'),
            status: paymentData?.status || (row.status === 'CONFIRMED' ? 'PAID' : 'PENDING_COLLECTION'),
          },
        };
      });
    }
  } catch (err) {
    console.warn('Supabase fetch for expiries failed, falling back to local DB:', err);
  }

  // 2. Fallback to local DB if Supabase returned nothing
  if (rawList.length === 0) {
    const localRegs = db.queryRegistrations({ page: 1, pageSize: 500 }).items || [];
    rawList = localRegs.map((r: any) => ({
      id: r.id,
      reference: r.reference,
      totalPaise: r.totalPaise,
      status: r.status,
      startDate: r.startDate,
      endDate: r.endDate,
      createdAt: r.createdAt,
      photoPath: null,
      client: {
        fullName: r.client?.fullName || 'Valued Member',
        phone: r.client?.phone || '',
        email: r.client?.email || '',
        memberCode: r.client?.memberCode || null,
      },
      package: {
        name: r.package?.name || 'VIP Membership',
        durationDays: r.package?.durationDays || 365,
      },
      payment: {
        method: r.payment?.method || 'CASH',
        status: r.payment?.status || 'PAID',
      },
    }));
  }

  // 3. Compute diffDays and category for each item
  const mappedList: ExpiryMemberItem[] = rawList.map((item) => {
    const diffDays = calculateDiffDays(item.endDate);
    return {
      ...item,
      diffDays,
      expiryStatus: getExpiryCategory(diffDays),
    };
  });

  // CRITICAL REQUIREMENT:
  // "the records of users only visible in this page when their plans are ending in 7days,1day,pland ended"
  // Filter OUT any members whose plans end in more than 7 days
  const expiriesOnly = mappedList.filter((m) => m.diffDays <= 7);

  // Calculate summaries across eligible expiry records
  const endedCount = expiriesOnly.filter((m) => m.diffDays < 0).length;
  const endingWeekCount = expiriesOnly.filter((m) => m.diffDays >= 0 && m.diffDays <= 7).length;

  // 4. Filter by tab
  let filtered = expiriesOnly;
  if (filter === 'ENDED') {
    filtered = filtered.filter((m) => m.diffDays < 0);
  } else if (filter === 'ONE_WEEK') {
    filtered = filtered.filter((m) => m.diffDays >= 0 && m.diffDays <= 7);
  }

  // 5. Filter by search query `q`
  if (q && q.trim()) {
    const queryTerm = q.trim().toLowerCase();
    filtered = filtered.filter((m) => {
      return (
        m.reference.toLowerCase().includes(queryTerm) ||
        (m.client?.memberCode && m.client.memberCode.toLowerCase().includes(queryTerm)) ||
        (m.client?.fullName && m.client.fullName.toLowerCase().includes(queryTerm)) ||
        (m.client?.phone && m.client.phone.includes(queryTerm)) ||
        (m.client?.email && m.client.email.toLowerCase().includes(queryTerm))
      );
    });
  }

  // 6. Strict Ordering Rule:
  // First records: plans ended (most recently ended first)
  // Next records: ending in 7 days / 1 day / today (soonest expiring first)
  filtered.sort((a, b) => {
    const aEnded = a.diffDays < 0;
    const bEnded = b.diffDays < 0;

    if (aEnded !== bEnded) {
      return aEnded ? -1 : 1;
    }

    if (aEnded) {
      // Both ended: most recently ended first (-1 before -10)
      return b.diffDays - a.diffDays;
    }

    // Both ending soon: soonest expiring first (0, 1, 2... 7)
    return a.diffDays - b.diffDays;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const fromIdx = (page - 1) * pageSize;
  const pageItems = filtered.slice(fromIdx, fromIdx + pageSize);

  // Sign photo URLs for this page
  const photoPaths = pageItems.map((item: any) => item.photoPath).filter(Boolean);
  const urls = await signedPhotoUrls(photoPaths);
  const itemsWithPhotos = pageItems.map((item: any) => ({
    ...item,
    photoUrl: item.photoPath ? urls[item.photoPath] || null : null,
  }));

  return NextResponse.json({
    items: itemsWithPhotos,
    total,
    totalPages,
    page,
    pageSize,
    summary: {
      endedCount,
      endingWeekCount,
      totalCount: expiriesOnly.length,
    },
  });
}
