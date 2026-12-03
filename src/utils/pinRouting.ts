// No imports, so the unit tests (functions/test/pinRouting.test.ts) can load this file directly.

export type PinStatus = 'PIN_SET' | 'PIN_NOT_SET' | 'NO_ACCOUNT';

/** Where the auth screen goes once it knows a number's PIN status. */
export type AuthView = 'login' | 'forgot' | 'signup';

/**
 * From the Login tab: a number with a PIN stays on Login; an account from before PINs existed (PIN_NOT_SET, e.g.
 * after logout or a reinstall) opens Forgot PIN, since an OTP is the only way to prove it's theirs; an unknown
 * number goes to Sign Up.
 */
export function viewForPinStatus(status: PinStatus | string): AuthView {
  if (status === 'PIN_NOT_SET') return 'forgot';
  if (status === 'NO_ACCOUNT') return 'signup';
  return 'login';
}

export const isFourDigitPin = (pin: string) => /^\d{4}$/.test(pin);

/** null when the two entries are a valid matching PIN, else what's wrong with them. */
export function pinEntryProblem(pin: string, confirmPin: string): 'pinInvalid' | 'pinMismatch' | null {
  if (!isFourDigitPin(pin)) return 'pinInvalid';
  if (pin !== confirmPin) return 'pinMismatch';
  return null;
}

/** Lock length shown to the technician, rounded up: whole minutes under two hours, whole hours above. */
export function lockTimeLeft(lockedUntil: number, now: number): { unit: 'minutes' | 'hours'; n: number } {
  const minutes = Math.max(1, Math.ceil((lockedUntil - now) / 60_000));
  return minutes < 120 ? { unit: 'minutes', n: minutes } : { unit: 'hours', n: Math.ceil(minutes / 60) };
}
