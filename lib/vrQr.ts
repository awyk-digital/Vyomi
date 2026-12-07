import path from 'path';
import QRCode from 'qrcode';

const SIZE = 1200;
const DARK = '#0B1A3F';

/**
 * QR code for the VR walkthrough form with the Vyomi logo in the centre.
 * Uses the highest error-correction level (H, ~30% recoverable) and keeps the
 * logo badge to ~24% of the width, so phones still read it reliably.
 * Falls back to a plain QR if image processing is unavailable.
 */
export async function vrQrPng(url: string): Promise<Buffer> {
  const qr = await QRCode.toBuffer(url, {
    type: 'png',
    width: SIZE,
    margin: 2,
    errorCorrectionLevel: 'H',
    color: { dark: DARK, light: '#FFFFFF' },
  });

  try {
    const sharp = (await import('sharp')).default;
    const badge = Math.round(SIZE * 0.24);
    const pad = Math.round(badge * 0.1);
    const logoBox = badge - pad * 2;

    const logo = await sharp(path.join(process.cwd(), 'public', 'img', 'vyomi-brand-logo.png'))
      .resize(logoBox, logoBox, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
      .png()
      .toBuffer();

    // White rounded badge with a thin navy ring, so the logo reads as separate from the code
    const badgeSvg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${badge}" height="${badge}">
        <rect x="3" y="3" width="${badge - 6}" height="${badge - 6}" rx="${Math.round(badge * 0.18)}"
              fill="#FFFFFF" stroke="${DARK}" stroke-width="6"/>
      </svg>`
    );

    const offset = Math.round((SIZE - badge) / 2);
    return await sharp(qr)
      .composite([
        { input: badgeSvg, left: offset, top: offset },
        { input: logo, left: offset + pad, top: offset + pad },
      ])
      .png()
      .toBuffer();
  } catch (err) {
    console.warn('[VR QR] Logo overlay skipped:', err instanceof Error ? err.message : err);
    return qr;
  }
}
