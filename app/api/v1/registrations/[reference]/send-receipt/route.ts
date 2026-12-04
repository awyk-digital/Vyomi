import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase';
import { receiptNumberFor } from '@/lib/pdfReceipt';
import { generateOfficialPdfWithCard } from '@/lib/serverPdfReceipt';
import { RECEIPT_LOGO_JPEG } from '@/lib/receiptLogo';
import { sendMembershipReceiptEmail } from '@/lib/email';
import { sendWhatsAppPaymentReceiptOnce } from '@/lib/whatsapp';
import { db } from '@/lib/db';

export async function POST(
  req: Request,
  { params }: { params: Promise<{ reference: string }> }
) {

  const staff = await getAdminSession();
  if (!staff) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Front desk sign-in required.' } },
      { status: 401 }
    );
  }
  try {
    const { reference } = await params;

    if (!reference) {
      return NextResponse.json(
        { error: { code: 'MISSING_REF', message: 'Registration reference is required.' } },
        { status: 400 }
      );
    }

    // 1. Fetch registration from Supabase
    let reg: any = null;
    try {
      const { data } = await supabaseAdmin
        .from('registrations')
        .select('*, client:clients(*), package:packages(*), payment:payments(*)')
        .eq('reference', reference)
        .single();
      reg = data;
    } catch {
      reg = null;
    }

    // Fallback: local registration mirror (same reference) when Supabase has no row
    if (!reg) {
      const local = db.findRegistrationByRef(reference);
      if (local) {
        const end = new Date(local.startDate);
        end.setDate(end.getDate() + (local.package?.durationDays || 365));
        reg = {
          reference: local.reference,
          status: local.status,
          amount_inr: Math.round((local.package?.pricePaise ?? local.pricePaise) / 100),
          preferred_slot: local.preferredSlot,
          start_date: local.startDate,
          end_date: local.endDate || end.toISOString().split('T')[0],
          created_at: local.createdAt,
          notes: local.notes,
          client: local.client && {
            email: local.client.email,
            full_name: local.client.fullName,
            member_code: local.client.memberCode,
            phone: local.client.phone,
            fitness_goal: local.client.fitnessGoal,
          },
          package: local.package && { name: local.package.name, duration_days: local.package.durationDays, price_inr: Math.round(local.package.pricePaise / 100) },
          payment: local.payment && { method: local.payment.method, status: local.payment.status },
        };
      }
    }

    if (!reg) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Registration record not found.' } },
        { status: 404 }
      );
    }

    const client = Array.isArray(reg.client) ? reg.client[0] : reg.client;
    const pkg = Array.isArray(reg.package) ? reg.package[0] : reg.package;
    const payment = Array.isArray(reg.payment) ? reg.payment[0] : reg.payment;
    const clientEmail = String(client?.email || '').trim();
    const clientPhone = String(client?.phone || '').trim();
    if (!clientEmail && !clientPhone) {
      return NextResponse.json(
        { error: { code: 'NO_CONTACT', message: 'No email or phone number on file for this member. Add it with Edit details first.' } },
        { status: 400 }
      );
    }
    const clientName = client?.full_name || 'Valued Member';
    const memberCode = client?.member_code || 'VYO-2026-MEMBER';
    const packageName = pkg?.name || reg.package_name || 'Vyomi Membership';
    const receiptNum = receiptNumberFor(reference);
    const amountInr = Number(reg.amount_inr || 0);
    const startDate = reg.start_date || new Date().toISOString().split('T')[0];
    const endDate = reg.end_date || new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0];
    const normalizedMethod = payment?.method === 'CASH' ? 'CASH' : 'UPI';

    // 2. Generate PDF Buffer (Receipt + Membership Card) & Base64 Attachment
    let pdfBuffer: Buffer | undefined = undefined;
    let pdfBase64: string | undefined = undefined;
    let cardPngBuffer: Buffer | null = null;
    try {
      const generated = await generateOfficialPdfWithCard({
        logoDataUrl: RECEIPT_LOGO_JPEG,
        planPriceInr: Number(pkg?.price_inr || 0) || undefined,
        receiptNumber: receiptNum,
        reference: reg.reference,
        memberCode,
        clientName,
        phone: clientPhone,
        email: clientEmail,
        packageName,
        durationDays: pkg?.duration_days || 365,
        timeSlot: '',
        fitnessGoal: client?.fitness_goal || (reg.notes?.startsWith('Goal:') ? reg.notes.replace('Goal:', '').trim() : 'General Fitness'),
        startDate,
        endDate,
        amountInr,
        paymentMethod: normalizedMethod,
        paymentStatus: reg.status === 'CONFIRMED' ? 'PAID' : 'PENDING_CASH_COLLECTION',
        utrNumber: payment?.utr_number || undefined,
        paymentDate: reg.created_at ? new Date(reg.created_at).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      });
      pdfBuffer = generated.pdfBuffer;
      pdfBase64 = pdfBuffer.toString('base64');
      cardPngBuffer = generated.cardPng;
    } catch (pdfErr) {
      console.warn('PDF generation notice:', pdfErr);
    }

    // 3. Dispatch Email when email is present
    const emailResult = clientEmail
      ? await sendMembershipReceiptEmail({
          toEmail: clientEmail,
          planPriceInr: Number(pkg?.price_inr || 0) || undefined,
          clientName,
          memberCode,
          receiptNumber: receiptNum,
          reference: reg.reference,
          packageName,
          amountInr,
          timeSlot: '',
          fitnessGoal: client?.fitness_goal || undefined,
          startDate,
          endDate,
          paymentMethod: payment?.method || 'UPI',
          paymentStatus: reg.status === 'CONFIRMED' ? 'PAID' : 'PENDING_CASH_COLLECTION',
          utrNumber: payment?.utr_number || undefined,
          pdfBase64,
        })
      : { sent: false, provider: 'NONE' };

    // 4. Dispatch WhatsApp PDF receipt when confirmed & phone is present (idempotent, non-fatal)
    const whatsappResult =
      reg.status === 'CONFIRMED' && clientPhone
        ? await sendWhatsAppPaymentReceiptOnce({
            registrationId: reg.id || null,
            registrationRef: reg.reference,
            receiptId: receiptNum,
            memberCode,
            memberName: clientName,
            phone: clientPhone,
            email: clientEmail || null,
            planName: packageName,
            durationDays: pkg?.duration_days || 365,
            planPriceInr: Number(pkg?.price_inr || 0) || undefined,
            amountInr,
            paymentMethod: normalizedMethod,
            startDate,
            endDate,
            utrNumber: payment?.utr_number || undefined,
            paymentDate: reg.created_at ? new Date(reg.created_at).toISOString().split('T')[0] : undefined,
            pdfBuffer,
            cardPngBuffer,
          })
        : { sent: false, skipped: true };

    // 5. Record / Update receipts audit in Supabase
    if (clientEmail) {
      await Promise.resolve(
        supabaseAdmin
          .from('receipts')
          .upsert(
            {
              registration_reference: reference,
              client_email: clientEmail,
              receipt_number: receiptNum,
              payload: {
                memberCode,
                clientName,
                amountInr: reg.amount_inr,
                status: reg.status,
                preferredSlot: reg.preferred_slot,
                emailedTo: clientEmail,
                provider: emailResult.provider,
                dispatched: emailResult.sent,
              },
              is_emailed: emailResult.sent,
              emailed_at: emailResult.sent ? new Date().toISOString() : null,
            },
            { onConflict: 'receipt_number' }
          )
      ).catch(() => null);
    }

    const targets = [
      ...(emailResult.sent ? [clientEmail] : []),
      ...(whatsappResult.sent ? [`WhatsApp +91 ${clientPhone}`] : []),
    ];

    return NextResponse.json({
      success: true,
      message: targets.length
        ? `Official PDF receipt dispatched to ${targets.join(' & ')}`
        : whatsappResult.skipped && whatsappResult.reason === 'ALREADY_SENT' && !clientEmail
        ? `WhatsApp PDF receipt was already delivered to +91 ${clientPhone}.`
        : `Receipt recorded for ${clientEmail || clientPhone}.`,
      receiptNumber: receiptNum,
      emailedTo: clientEmail || null,
      dispatched: emailResult.sent || Boolean(whatsappResult.sent),
      whatsappSent: Boolean(whatsappResult.sent),
      provider: emailResult.provider,
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Receipt dispatch failed';
    return NextResponse.json({ error: { code: 'DISPATCH_ERROR', message } }, { status: 500 });
  }
}
