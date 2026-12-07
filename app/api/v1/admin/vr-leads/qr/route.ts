import { NextResponse } from 'next/server';
import { getAdminSession, MANAGEMENT_ROLES } from '@/lib/auth';
import { vrFormUrl } from '@/lib/vrLeads';
import { vrQrPng } from '@/lib/vrQr';

export const runtime = 'nodejs';

/** QR code (PNG, Vyomi logo in the centre) that opens the VR walkthrough form. `?download=1` saves it. */
export async function GET(req: Request) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

  const png = await vrQrPng(vrFormUrl());

  const download = new URL(req.url).searchParams.get('download') === '1';
  return new NextResponse(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'private, max-age=300',
      ...(download && { 'Content-Disposition': 'attachment; filename="vyomi-vr-walkthrough-qr.png"' }),
    },
  });
}
