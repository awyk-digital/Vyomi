import { supabaseAdmin } from '@/lib/supabase';
import { db } from '@/lib/db';

export const DUPLICATE_PHONE_MESSAGE =
  'This mobile number is already registered with another member. Please use a different mobile number.';

export const DUPLICATE_EMAIL_MESSAGE =
  'This email address is already registered with another member. Please use a different email address, or leave it empty.';

/** Trims and lower-cases an email address so comparisons are case-insensitive. */
export function normalizeEmailAddress(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

/** Normalizes an Indian mobile number to its 10-digit form. */
export function normalizeIndianMobile(raw: unknown): string {
  let phone = String(raw || '').replace(/\D/g, '');
  if (phone.length > 10 && phone.startsWith('91')) {
    phone = phone.slice(2);
  } else if (phone.length === 11 && phone.startsWith('0')) {
    phone = phone.slice(1);
  }
  return phone;
}

export interface PhoneCheckResult {
  exists: boolean;
  existingClientId: string | null;
  hasRegistrations: boolean;
  memberCode: string | null;
  source: 'supabase' | 'local';
}

/**
 * Checks whether a 10-digit mobile number already belongs to a registered member.
 * Uses Supabase as the primary source of truth, falling back to local DB only if Supabase fails.
 */
export async function checkPhoneAlreadyRegistered(rawPhone: unknown): Promise<PhoneCheckResult> {
  const cleanPhone = normalizeIndianMobile(rawPhone);
  if (!cleanPhone) {
    return { exists: false, existingClientId: null, hasRegistrations: false, memberCode: null, source: 'supabase' };
  }

  try {
    const phoneVariants = Array.from(
      new Set([cleanPhone, `91${cleanPhone}`, `+91${cleanPhone}`, `0${cleanPhone}`])
    );

    const { data: existingClients, error: clientErr } = await supabaseAdmin
      .from('clients')
      .select('id, member_code')
      .in('phone', phoneVariants);

    if (!clientErr) {
      if (!existingClients || existingClients.length === 0) {
        return { exists: false, existingClientId: null, hasRegistrations: false, memberCode: null, source: 'supabase' };
      }

      const clientIds = existingClients.map((c) => c.id);
      const firstClient = existingClients[0];

      const { data: activeRegs, error: regErr } = await supabaseAdmin
        .from('registrations')
        .select('id, status')
        .in('client_id', clientIds)
        .neq('status', 'CANCELLED')
        .limit(1);

      if (!regErr) {
        const hasActive = Boolean(activeRegs && activeRegs.length > 0);
        return {
          exists: hasActive,
          existingClientId: firstClient.id,
          hasRegistrations: hasActive,
          memberCode: firstClient.member_code || null,
          source: 'supabase',
        };
      }

      // If registration sub-check failed while client row exists, block conservatively
      return {
        exists: true,
        existingClientId: firstClient.id,
        hasRegistrations: true,
        memberCode: firstClient.member_code || null,
        source: 'supabase',
      };
    }
  } catch {
    // Fall back to local JSON store if Supabase is unreachable
  }

  const localClient = db.findClientByPhone(cleanPhone);
  if (!localClient) {
    return { exists: false, existingClientId: null, hasRegistrations: false, memberCode: null, source: 'local' };
  }

  const hasLocalReg = db.hasActiveRegistrationForPhone(cleanPhone);
  return {
    exists: hasLocalReg,
    existingClientId: localClient.id,
    hasRegistrations: hasLocalReg,
    memberCode: localClient.memberCode || null,
    source: 'local',
  };
}

export interface EmailCheckResult {
  exists: boolean;
  existingClientId: string | null;
  source: 'supabase' | 'local';
}

/**
 * Checks whether an email address already belongs to a member with an active (non-cancelled) registration.
 * `excludeClientId` skips the member being edited, so they can keep their own email.
 * Uses Supabase as the primary source of truth, falling back to local DB only if Supabase fails.
 */
export async function checkEmailAlreadyRegistered(
  rawEmail: unknown,
  excludeClientId?: string | null
): Promise<EmailCheckResult> {
  const cleanEmail = normalizeEmailAddress(rawEmail);
  if (!cleanEmail) {
    return { exists: false, existingClientId: null, source: 'supabase' };
  }

  try {
    // ilike without wildcards = case-insensitive exact match; escape LIKE metacharacters.
    const pattern = cleanEmail.replace(/[\\%_]/g, (m) => `\\${m}`);
    const { data: clients, error: clientErr } = await supabaseAdmin
      .from('clients')
      .select('id')
      .ilike('email', pattern);

    if (!clientErr) {
      const ids = (clients || []).map((c) => c.id).filter((id) => id !== excludeClientId);
      if (ids.length === 0) {
        return { exists: false, existingClientId: null, source: 'supabase' };
      }

      const { data: activeRegs, error: regErr } = await supabaseAdmin
        .from('registrations')
        .select('client_id')
        .in('client_id', ids)
        .neq('status', 'CANCELLED')
        .limit(1);

      if (!regErr) {
        const hit = activeRegs && activeRegs.length > 0 ? activeRegs[0].client_id : null;
        return { exists: Boolean(hit), existingClientId: hit, source: 'supabase' };
      }

      // Registration sub-check failed while a matching client exists: block conservatively
      return { exists: true, existingClientId: ids[0], source: 'supabase' };
    }
  } catch {
    // Fall back to local JSON store if Supabase is unreachable
  }

  const localClient = db.findClientByEmail(cleanEmail);
  if (!localClient || localClient.id === excludeClientId) {
    return { exists: false, existingClientId: null, source: 'local' };
  }
  return {
    exists: db.hasActiveRegistrationForEmail(cleanEmail),
    existingClientId: localClient.id,
    source: 'local',
  };
}
