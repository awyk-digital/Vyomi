import { NextResponse } from 'next/server';
import { getAdminSession } from '@/lib/auth';
import {
  checkPhoneAlreadyRegistered,
  DUPLICATE_PHONE_MESSAGE,
  normalizeIndianMobile,
} from '@/lib/registrationPhone';

/**
 * Checks if a mobile number is still available for a new member registration.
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
  const phone = normalizeIndianMobile(searchParams.get('phone'));
  if (!/^[6-9]\d{9}$/.test(phone)) {
    return NextResponse.json(
      { error: { code: 'INVALID_PHONE', message: 'Enter a valid 10-digit Indian mobile number.' } },
      { status: 400 }
    );
  }

  const check = await checkPhoneAlreadyRegistered(phone);
  return NextResponse.json({
    available: !check.exists,
    reason: check.exists ? 'DUPLICATE_PHONE' : null,
    message: check.exists ? DUPLICATE_PHONE_MESSAGE : null,
  });
}
