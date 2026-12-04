import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/auth';
import {
  checkEmailAlreadyRegistered,
  DUPLICATE_EMAIL_MESSAGE,
  normalizeEmailAddress,
} from '@/lib/registrationPhone';

/**
 * Checks if an email address is still available for a new member registration.
 */
export async function GET(req: Request) {
  const staff = await getAdminSession();
  if (!staff) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Front desk sign-in required.' } },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(req.url);
  const email = normalizeEmailAddress(searchParams.get('email'));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { error: { code: 'INVALID_EMAIL', message: 'Enter a valid email address.' } },
      { status: 400 }
    );
  }

  const check = await checkEmailAlreadyRegistered(email);
  return NextResponse.json({
    available: !check.exists,
    reason: check.exists ? 'DUPLICATE_EMAIL' : null,
    message: check.exists ? DUPLICATE_EMAIL_MESSAGE : null,
  });
}
