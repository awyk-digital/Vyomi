import { generatePdfReceipt, ReceiptData } from '@/lib/pdfReceipt';
import { renderMemberCardPng } from '@/lib/memberCardImage';
import { RECEIPT_LOGO_JPEG } from '@/lib/receiptLogo';

export type ServerPdfReceiptInput = Omit<ReceiptData, 'cardImageDataUrl'>;

/**
 * Generates the official A4 PDF receipt (Page 1) together with the personalized
 * Digital Membership Card (Page 2) and returns both the PDF buffer and raw card PNG.
 */
export async function generateOfficialPdfWithCard(
  data: ServerPdfReceiptInput
): Promise<{ pdfBuffer: Buffer; cardPng: Buffer | null }> {
  let cardPng: Buffer | null = null;
  try {
    cardPng = await renderMemberCardPng({
      name: data.clientName,
      memberCode: data.memberCode,
      endDate: data.endDate,
      packageName: data.packageName,
    });
  } catch (err) {
    console.warn('[PDF] Digital membership card render skipped:', err);
  }

  const cardImageDataUrl = cardPng
    ? `data:image/png;base64,${cardPng.toString('base64')}`
    : undefined;

  const doc = generatePdfReceipt({
    ...data,
    logoDataUrl: data.logoDataUrl || RECEIPT_LOGO_JPEG,
    cardImageDataUrl,
  });

  return {
    pdfBuffer: Buffer.from(doc.output('arraybuffer')),
    cardPng,
  };
}
