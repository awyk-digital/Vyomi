import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { db } from '@/lib/db';
import { verifyWebhookSignature } from '@/lib/razorpay';
import { sendWhatsAppPaymentReceiptOnce } from '@/lib/whatsapp';
import { receiptNumberFor } from '@/lib/pdfReceipt';

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get('x-razorpay-signature');

    if (signature) {
      const ok = verifyWebhookSignature(rawBody, signature);
      if (!ok) {
        return NextResponse.json(
          { error: { code: 'INVALID_SIGNATURE', message: 'Webhook signature verification failed' } },
          { status: 400 }
        );
      }
    }

    const payload = JSON.parse(rawBody);
    const event = payload.event;

    // Handle payment.captured / order.paid
    if (event === 'payment.captured' || event === 'order.paid') {
      const paymentEntity = payload.payload?.payment?.entity;
      const paymentId = paymentEntity?.id;
      const notes = paymentEntity?.notes || {};
      const registrationRef = notes.registrationId || notes.registrationRef || null;

      if (registrationRef) {
        // 1. Update & dispatch for Supabase registration if present
        let handledInSupabase = false;
        try {
          const { data: supReg } = await supabaseAdmin
            .from('registrations')
            .select(
              `
              id,
              reference,
              status,
              member_code,
              start_date,
              end_date,
              amount_inr,
              total_amount_inr,
              package_name,
              clients (id, full_name, phone, email, member_code),
              packages (name, duration_days)
            `
            )
            .eq('reference', registrationRef)
            .maybeSingle();

          if (supReg) {
            handledInSupabase = true;
            const clientData = Array.isArray(supReg.clients) ? supReg.clients[0] : supReg.clients;
            const packageData = Array.isArray(supReg.packages) ? supReg.packages[0] : supReg.packages;

            if (supReg.status !== 'CONFIRMED') {
              await supabaseAdmin
                .from('registrations')
                .update({ status: 'CONFIRMED', updated_at: new Date().toISOString() })
                .eq('id', supReg.id);
            }

            await supabaseAdmin
              .from('payments')
              .update({
                status: 'PAID',
                method: 'RAZORPAY',
                utr_number: paymentId || undefined,
                paid_at: new Date().toISOString(),
              })
              .eq('registration_id', supReg.id);

            const amountInr =
              Number(supReg.total_amount_inr ?? supReg.amount_inr ?? 0) ||
              (paymentEntity?.amount ? Number(paymentEntity.amount) / 100 : 0);

            if (clientData?.phone) {
              await sendWhatsAppPaymentReceiptOnce({
                registrationId: supReg.id,
                registrationRef: supReg.reference,
                receiptId: receiptNumberFor(supReg.reference),
                memberCode: supReg.member_code || clientData?.member_code,
                memberName: clientData?.full_name || 'Valued Member',
                phone: clientData.phone,
                email: clientData?.email,
                planName: packageData?.name || supReg.package_name || 'Vyomi Membership',
                durationDays: packageData?.duration_days || 365,
                amountInr,
                paymentMethod: 'RAZORPAY',
                startDate: supReg.start_date,
                endDate: supReg.end_date,
                utrNumber: paymentId || null,
              });
            }
          }
        } catch (supErr) {
          console.warn('Webhook Supabase lookup notice:', supErr);
        }

        // 2. Sync & dispatch for local DB (if not already sent idempotently)
        const reg = db.findRegistrationByRef(registrationRef);
        if (reg) {
          let memberCode = reg.client?.memberCode || null;
          let clientName = reg.client?.fullName || 'Valued Member';
          let clientPhone = reg.client?.phone || '';
          let clientEmail = reg.client?.email || '';
          let endDate = reg.endDate;

          if (reg.status !== 'CONFIRMED') {
            const confirmed = db.confirmPaymentAndRegistration({
              registrationRef: reg.reference,
              paymentId,
              signature: 'webhook_captured',
              method: 'RAZORPAY',
            });
            memberCode = confirmed.memberCode;
            clientName = confirmed.client.fullName;
            clientPhone = confirmed.client.phone;
            clientEmail = confirmed.client.email;
            endDate = confirmed.registration.endDate;
          }

          if (!handledInSupabase && clientPhone) {
            await sendWhatsAppPaymentReceiptOnce({
              registrationId: reg.id,
              registrationRef: reg.reference,
              receiptId: receiptNumberFor(reg.reference),
              memberCode,
              memberName: clientName,
              phone: clientPhone,
              email: clientEmail,
              planName: reg.package?.name || 'Vyomi Membership',
              durationDays: reg.package?.durationDays || 365,
              amountInr: reg.totalPaise / 100,
              paymentMethod: 'RAZORPAY',
              startDate: reg.startDate,
              endDate,
              utrNumber: paymentId || null,
            });
          }
        }
      }
    }

    return NextResponse.json({ received: true });
  } catch (err: unknown) {
    console.error('Webhook error:', err);
    return NextResponse.json({ error: { code: 'WEBHOOK_ERROR' } }, { status: 400 });
  }
}
