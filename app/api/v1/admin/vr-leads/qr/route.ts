import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getAdminSession, MANAGEMENT_ROLES } from '@/lib/auth';
import { vrFormUrl } from '@/lib/vrLeads';

/** QR code (PNG) that opens the VR walkthrough form. `?download=1` saves it as a file. */
export async function GET(req: Request) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

  const png = await QRCode.toBuffer(vrFormUrl(), {
    type: 'png',
    width: 1200,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: '#0B1A3F', light: '#FFFFFF' },
  });

  const download = new URL(req.url).searchParams.get('download') === '1';
  return new NextResponse(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'private, max-age=300',
      ...(download && { 'Content-Disposition': 'attachment; filename="vyomi-vr-walkthrough-qr.png"' }),
    },
  });
}
