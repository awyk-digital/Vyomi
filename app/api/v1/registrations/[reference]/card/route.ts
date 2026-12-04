import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { db } from '@/lib/db';
import { renderMemberCardPng } from '@/lib/memberCardImage';

/**
 * Serves the rendered Digital Membership Card PNG for a given registration reference.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ reference: string }> }
) {
  const staff = await getAdminSession();
  if (!staff) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Front desk sign-in required.' } },
      { status: 401 }
    );
  }

  const { reference } = await params;
  if (!reference) {
    return NextResponse.json({ error: { code: 'MISSING_REF' } }, { status: 400 });
  }

  let clientName = '';
  let memberCode = reference;
  let endDate = '';
  let packageName = 'VIP Membership';

  try {
    const { data: reg } = await supabaseAdmin
      .from('registrations')
      .select('reference, end_date, package_name, client:clients(full_name, member_code), package:packages(name)')
      .eq('reference', reference)
      .maybeSingle();

    if (reg) {
      const client = Array.isArray(reg.client) ? reg.client[0] : reg.client;
      const pkg = Array.isArray(reg.package) ? reg.package[0] : reg.package;
      clientName = client?.full_name || '';
      memberCode = client?.member_code || reference;
      endDate = reg.end_date || '';
      packageName = pkg?.name || reg.package_name || packageName;
    }
  } catch {
    // Fall back to local DB below
  }

  if (!clientName) {
    const local = db.findRegistrationByRef(reference);
    if (!local) {
      return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    }
    clientName = local.client?.fullName || '';
    memberCode = local.client?.memberCode || reference;
    endDate = local.endDate || '';
    packageName = local.package?.name || packageName;
  }

  const png = await renderMemberCardPng({
    name: clientName,
    memberCode,
    endDate,
    packageName,
  });

  return new NextResponse(new Uint8Array(png), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Content-Disposition': `inline; filename="Vyomi-Card-${memberCode.replace(/[^A-Za-z0-9_-]/g, '-')}.png"`,
      'Cache-Control': 'private, max-age=300',
    },
  });
}
