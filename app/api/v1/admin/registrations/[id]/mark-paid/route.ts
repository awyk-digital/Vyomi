import { NextResponse } from 'next/server';
import { getAdminSession, MANAGEMENT_ROLES } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { db, PayMethod } from '@/lib/db';
import { sendMembershipReceiptEmail } from '@/lib/email';
import { receiptNumberFor } from '@/lib/pdfReceipt';
import { generateOfficialPdfWithCard } from '@/lib/serverPdfReceipt';
import { RECEIPT_LOGO_JPEG } from '@/lib/receiptLogo';
import { sendWhatsAppPaymentReceiptOnce } from '@/lib/whatsapp';
import { logActivity } from '@/lib/activity';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getAdminSession(MANAGEMENT_ROLES);
  if (!session || (session.role !== 'SUPER_ADMIN' && session.role !== 'MANAGER')) {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }

  const { id } = await params;

  try {
    const body = await req.json().catch(() => ({}));
    const method: PayMethod = body.method || 'CASH';

    // 1. Try updating in Supabase
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      let query = supabaseAdmin
        .from('registrations')
        .select('*, client:clients(*), package:packages(*)');

      if (isUuid) {
        query = query.eq('id', id);
      } else {
        query = query.eq('reference', id);
      }

      const { data: reg, error: regLookupErr } = await query.maybeSingle();
      if (regLookupErr) {
        console.warn('Supabase reg lookup notice:', regLookupErr);
      }

      if (reg) {
        if (reg.status === 'CONFIRMED') {
          return NextResponse.json(
            { error: { code: 'ALREADY_PAID', message: 'This membership is already marked as paid.' } },
            { status: 400 }
          );
        }
        if (reg.status === 'CANCELLED') {
          return NextResponse.json(
            { error: { code: 'CANCELLED', message: 'This membership was cancelled.' } },
            { status: 400 }
          );
        }

        // Update registration status
        const { error: regUpdErr } = await supabaseAdmin
          .from('registrations')
          .update({
            status: 'CONFIRMED',
            updated_at: new Date().toISOString(),
          })
          .eq('id', reg.id);
        if (regUpdErr) {
          return NextResponse.json(
            { error: { code: 'DB_ERROR', message: `Could not mark as paid: ${regUpdErr.message}` } },
            { status: 500 }
          );
        }

        await logActivity({
          adminId: session.id,
          adminName: session.name,
          adminRole: session.role,
          action: 'CASH_COLLECTED',
          entityType: 'REGISTRATION',
          entityId: reg.reference,
          details: { amountInr: Number(reg.amount_inr || 0), method: method || 'CASH' },
        });

        // Update payment status
        await supabaseAdmin
          .from('payments')
          .update({
            status: 'PAID',
            method: method || 'CASH',
            paid_at: new Date().toISOString(),
            notes: `Cash collected and verified by admin: ${session.name}`,
          })
          .eq('registration_id', reg.id);

        const client = Array.isArray(reg.client) ? reg.client[0] : reg.client;
        const pkg = Array.isArray(reg.package) ? reg.package[0] : reg.package;
        const clientEmail = client?.email;
        const clientPhone = client?.phone || '';
        const clientName = client?.full_name || 'Valued Member';
        const memberCode = client?.member_code || reg.member_code || `VYO-2026-${reg.reference.slice(-5)}`;
        const packageName = pkg?.name || reg.package_name || 'VIP Membership';
        const receiptNumber = receiptNumberFor(reg.reference);
        const startDate = reg.start_date || new Date().toISOString().split('T')[0];
        const endDate = reg.end_date || new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0];
        const amountInr = Number(reg.amount_inr || 0);
        const normalizedMethod = String(method || 'CASH').toUpperCase() === 'CASH' ? 'CASH' : 'UPI';

        let pdfBuffer: Buffer | undefined;
        let cardPngBuffer: Buffer | null = null;
        if (clientEmail || clientPhone) {
          try {
            const generated = await generateOfficialPdfWithCard({
              logoDataUrl: RECEIPT_LOGO_JPEG,
              planPriceInr: Number(pkg?.price_inr || 0) || undefined,
              receiptNumber,
              reference: reg.reference,
              memberCode,
              clientName,
              phone: clientPhone,
              email: clientEmail || '',
              packageName,
              durationDays: pkg?.duration_days || 365,
              timeSlot: '',
              startDate,
              endDate,
              amountInr,
              paymentMethod: normalizedMethod,
              paymentStatus: 'PAID',
              paymentDate: new Date().toISOString().split('T')[0],
            });
            pdfBuffer = generated.pdfBuffer;
            cardPngBuffer = generated.cardPng;
          } catch (pdfErr) {
            console.warn('PDF generation notice on mark-paid:', pdfErr);
          }
        }

        // Dispatch Digital VIP Card & PDF Receipt to user's Gmail
        if (clientEmail && pdfBuffer) {
          try {
            const pdfBase64 = pdfBuffer.toString('base64');

            sendMembershipReceiptEmail({
              toEmail: clientEmail,
              planPriceInr: Number(pkg?.price_inr || 0) || undefined,
              clientName,
              memberCode,
              receiptNumber,
              reference: reg.reference,
              packageName,
              amountInr,
              timeSlot: '',
              startDate: reg.start_date,
              endDate: reg.end_date,
              paymentMethod: normalizedMethod,
              paymentStatus: 'PAID',
              pdfBase64,
            }).then((res) => {
              if (res.sent) {
                supabaseAdmin
                  .from('receipts')
                  .upsert({
                    registration_reference: reg.reference,
                    client_email: clientEmail,
                    receipt_number: receiptNumber,
                    is_emailed: true,
                    emailed_at: new Date().toISOString(),
                  }, { onConflict: 'receipt_number' })
                  .then();
              }
            }).catch(console.warn);
          } catch (pdfErr) {
            console.warn('PDF dispatch notice on mark-paid:', pdfErr);
          }
        }

        // Dispatch PDF Receipt to member's WhatsApp (idempotent, non-blocking on error)
        let whatsappResult = null;
        if (clientPhone) {
          whatsappResult = await sendWhatsAppPaymentReceiptOnce({
            registrationId: reg.id,
            registrationRef: reg.reference,
            receiptId: receiptNumber,
            memberCode,
            memberName: clientName,
            phone: clientPhone,
            email: clientEmail,
            planName: packageName,
            durationDays: pkg?.duration_days || 365,
            planPriceInr: Number(pkg?.price_inr || 0) || undefined,
            amountInr,
            paymentMethod: method || 'CASH',
            startDate,
            endDate,
            pdfBuffer,
            cardPngBuffer,
          });
        }

        return NextResponse.json({
          success: true,
          memberCode,
          status: 'CONFIRMED',
          emailedTo: clientEmail,
          whatsappSent: Boolean(whatsappResult?.sent),
        });
      }
    } catch (supErr) {
      console.warn('Supabase mark-paid error:', supErr);
    }

    // 2. Fallback to in-memory db
    const reg = db.findRegistrationByRef(id);
    if (!reg) {
      return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
    }

    const result = db.confirmPaymentAndRegistration({
      registrationRef: reg.reference,
      paymentId: `offline_${Date.now()}`,
      method,
    });

    db.logAudit({
      adminId: session.id,
      adminName: session.name,
      action: 'OFFLINE_PAYMENT_RECORDED',
      entityType: 'REGISTRATION',
      entityId: reg.id,
      details: { method, memberCode: result.memberCode, amount: reg.totalPaise / 100 },
    });

    let whatsappResult = null;
    if (result.client?.phone) {
      whatsappResult = await sendWhatsAppPaymentReceiptOnce({
        registrationId: reg.id,
        registrationRef: reg.reference,
        receiptId: receiptNumberFor(reg.reference),
        memberCode: result.memberCode,
        memberName: result.client.fullName,
        phone: result.client.phone,
        email: result.client.email,
        planName: reg.package?.name || 'Vyomi Membership',
        durationDays: reg.package?.durationDays || 365,
        amountInr: reg.totalPaise / 100,
        paymentMethod: method,
        startDate: result.registration.startDate,
        endDate: result.registration.endDate,
      });
    }

    return NextResponse.json({
      success: true,
      memberCode: result.memberCode,
      status: 'CONFIRMED',
      whatsappSent: Boolean(whatsappResult?.sent),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Mark paid failed';
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message } }, { status: 500 });
  }
}
