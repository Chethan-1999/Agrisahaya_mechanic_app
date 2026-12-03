import { signOut } from 'firebase/auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { Input, PinInput, type Toast } from '../../components/ui';
import { auth } from '../../firebase';
import { needsSignup } from '../../../functions/src/shared/technicianStatus';
import { OtpLimitError, usePhoneOtp } from '../../hooks/usePhoneOtp';
import { useI18n } from '../../i18n/I18nContext';
import type { StringKey } from '../../i18n/strings';
import { checkPinStatus, completeSignup, loginWithPin, setPin } from '../../services/auth';
import { getMechanic, revokeOtherSessions } from '../../services/mechanics';
import { otpErrorKey } from '../../services/otp/otpErrors';
import { MechanicFields } from '../../shared/MechanicFields';
import type { Mechanic, MechanicForm } from '../../types';
import { emptyMechanicForm } from '../../types';
import { lockTimeLeft, pinEntryProblem, viewForPinStatus } from '../../utils/pinRouting';
import { clearSignupDraft, loadSignupDraft, saveSignupDraft } from '../../utils/signupDraft';
import { hasErrors, isValidPhone, toE164, validateProfileForm, type ValidationErrors } from '../../utils/validation';
import { withTimeout } from '../../utils/withTimeout';

const toPhoneDigits = (value: string) => value.replace(/\D/g, '').slice(0, 10);

const formatCountdown = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Milliseconds left to reuse the current code, ticking every second; null when no code was sent. */
function useOtpTimeLeft(expiresAt: number | null): number | null {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (expiresAt === null) return;
    setNow(Date.now());
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [expiresAt]);

  return expiresAt === null ? null : Math.max(0, expiresAt - now);
}

// Sending an OTP can put a reCAPTCHA image puzzle in front of the technician, so the
// normal network timeout would fire while they're still solving it.
const OTP_SEND_TIMEOUT_MS = 3 * 60 * 1000;

/** Login (phone + PIN), Forgot PIN (phone + OTP + new PIN), or the profile form that finishes a sign-up. */
type View = 'pin' | 'forgot' | 'profile';

/**
 * Phone + 4-digit PIN sign-in (see functions/src/pinFunctions.ts).
 *  - Login: phone + PIN. Once the number is typed, an account from before PINs existed opens Forgot PIN by itself and
 *    an unknown number moves to Sign Up.
 *  - Sign Up: phone + PIN twice, no OTP, then the profile form.
 *  - Forgot PIN: phone, OTP, then the new PIN twice. The only place an OTP is used.
 * Every path ends signed in to Firebase with the server's custom token. revokeOtherSessions then enforces "only one
 * phone at a time" (technicianFunctions.ts), and the getIdToken(true) refresh confirms this device's session survived.
 */
export function MechanicAuth({ mode, onExisting, onModeChange, onNew, setToast, withLoading }: {
  mode: 'login' | 'signup';
  onExisting: (mechanicId: string, technician: Mechanic) => void;
  onModeChange: (mode: 'login' | 'signup') => void;
  onNew: (mechanicId: string) => void;
  setToast: (toast: Toast) => void;
  withLoading: (action: () => Promise<void>) => Promise<void>;
}) {
  const { t } = useI18n();
  const { clearOtpSession, confirmOtp, expiresAt, otp, phoneNumber, sendOtp, session, setOtp, setPhoneNumber } = usePhoneOtp();
  const otpTimeLeft = useOtpTimeLeft(expiresAt);
  const [view, setView] = useState<View>('pin');
  const [form, setForm] = useState<MechanicForm>(emptyMechanicForm);
  const [pin, setPinValue] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinErrors, setPinErrors] = useState<{ pin?: string; confirmPin?: string; phone?: string }>({});
  const [sentOtp, setSentOtp] = useState<string | null>(null);
  const [otpVerified, setOtpVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<ValidationErrors>({});
  // The number the last automatic PIN-status check was for, so retyping the same digits doesn't check it again.
  const checkedPhone = useRef('');

  useEffect(() => {
    setView('pin');
    setPinValue('');
    setConfirmPin('');
    setPinErrors({});
    setSentOtp(null);
    setOtpVerified(false);
    setBusy(false);
    setErrors({});
  }, [mode]);

  function resetPins() {
    setPinValue('');
    setConfirmPin('');
    setPinErrors({});
  }

  function updateField(key: keyof MechanicForm, value: string) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      const { phoneNumber: _phoneNumber, ...draft } = next;
      saveSignupDraft(draft);
      return next;
    });
  }

  function updatePhoneNumber(value: string) {
    const digits = toPhoneDigits(value);
    setPhoneNumber(digits);
    setSentOtp(null);
    setOtpVerified(false);
    clearOtpSession();
    setPinErrors((current) => ({ ...current, phone: undefined }));

    if (mode === 'login' && view === 'pin' && isValidPhone(digits) && checkedPhone.current !== digits) {
      checkedPhone.current = digits;
      void routeByPinStatus(digits);
    }
  }

  // Quiet check while the technician moves on to the PIN: a failure here just leaves them on Login, where verifyPin
  // gives the same answer.
  async function routeByPinStatus(digits: string) {
    try {
      const next = viewForPinStatus(await withTimeout(checkPinStatus(toE164(digits)), t('slowConnectionError')));
      if (next === 'forgot') openForgot('setPinFirst');
      if (next === 'signup') {
        setToast({ kind: 'success', text: t('noAccountSignUpNow') });
        onModeChange('signup');
      }
    } catch (err) {
      console.warn('checkPinStatus failed:', err);
    }
  }

  function openForgot(message?: StringKey) {
    resetPins();
    setOtp('');
    setOtpVerified(false);
    setView('forgot');
    if (message) setToast({ kind: 'success', text: t(message) });
  }

  function backToLogin() {
    // Forgot PIN's OTP signs the phone in; leaving before a new PIN is saved shouldn't leave that session behind.
    if (otpVerified) void signOut(auth);
    resetPins();
    setOtpVerified(false);
    setView('pin');
  }

  // Turns a raw OTP failure ("Firebase: ... (auth/operation-not-allowed).") into a plain translated message —
  // no error codes on screen. The original stays in the console for debugging.
  function toOtpError(err: unknown): unknown {
    if (err instanceof Error && err.message === 'INVALID_PHONE') return new Error(t('enterValidPhone'));
    if (err instanceof OtpLimitError) {
      if (err.limit === 'wrong-codes') return new Error(t('otpTooManyWrongCodes'));
      const minutes = Math.max(1, Math.ceil(((err.retryAt ?? Date.now()) - Date.now()) / 60000));
      return new Error(t('otpSendLimit').replace('{minutes}', String(minutes)));
    }

    const key = otpErrorKey(err);
    if (!key) return err;

    console.warn('OTP error:', err);
    return new Error(t(key));
  }

  async function send() {
    await withLoading(async () => {
      let result: Awaited<ReturnType<typeof sendOtp>>;
      try {
        result = await withTimeout(sendOtp(), t('networkError'), OTP_SEND_TIMEOUT_MS);
      } catch (err) {
        throw toOtpError(err);
      }
      setSentOtp(result.devHint ?? 'sent');
      setToast({
        kind: 'success',
        text: result.reused ? t('otpAlreadySent') : result.devHint ? `Dev code: ${result.devHint}` : t('codeSentBySms'),
      });
    });
  }

  /** Runs once Firebase holds a session: opens the account, or the profile form when it has none yet. */
  async function afterSignIn() {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error(t('signInFailed'));

    const technician = await withTimeout(getMechanic(uid), t('slowConnectionError'));
    if (technician && !needsSignup(technician.status)) {
      await withTimeout(revokeOtherSessions(), t('slowConnectionError'));
      await withTimeout(auth.currentUser?.getIdToken(true) ?? Promise.resolve(''), t('slowConnectionError'));
      onExisting(uid, technician);
      return;
    }

    setForm({ ...emptyMechanicForm, ...loadSignupDraft(), phoneNumber: phoneNumber.trim() });
    setErrors({});
    setView('profile');
  }

  function requireValidPhone(): boolean {
    if (isValidPhone(phoneNumber)) return true;
    setPinErrors((current) => ({ ...current, phone: t('enterValidPhone') }));
    return false;
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await withLoading(action);
    } finally {
      setBusy(false);
    }
  }

  async function login(event: FormEvent) {
    event.preventDefault();
    setPinErrors({});
    if (!requireValidPhone()) return;
    if (pin.length !== 4) {
      setPinErrors({ pin: t('pinInvalid') });
      return;
    }

    await run(async () => {
      const result = await withTimeout(loginWithPin(toE164(phoneNumber), pin), t('slowConnectionError'));

      switch (result.status) {
        case 'OK':
          await afterSignIn();
          return;
        case 'WRONG_PIN':
          setPinValue('');
          setPinErrors({ pin: t('pinWrong').replace('{count}', String(result.attemptsLeft)) });
          return;
        case 'LOCKED': {
          const left = lockTimeLeft(result.lockedUntil, Date.now());
          const time = t(left.unit === 'minutes' ? 'durationMinutes' : 'durationHours').replace('{n}', String(left.n));
          setPinValue('');
          setPinErrors({ pin: t('pinLocked').replace('{time}', time) });
          return;
        }
        default: {
          const next = viewForPinStatus(result.status);
          if (next === 'forgot') openForgot('setPinFirst');
          if (next === 'signup') {
            setToast({ kind: 'success', text: t('noAccountSignUpNow') });
            onModeChange('signup');
          }
        }
      }
    });
  }

  /** Checks the two PIN entries; shows what's wrong and returns false when they can't be used. */
  function checkPinEntries(): boolean {
    const problem = pinEntryProblem(pin, confirmPin);
    if (problem === 'pinInvalid') setPinErrors({ pin: t('pinInvalid') });
    if (problem === 'pinMismatch') {
      setConfirmPin('');
      setPinErrors({ confirmPin: t('pinMismatch') });
    }
    return problem === null;
  }

  async function signUp(event: FormEvent) {
    event.preventDefault();
    setPinErrors({});
    if (!requireValidPhone() || !checkPinEntries()) return;

    await run(async () => {
      const result = await withTimeout(setPin('new', pin, toE164(phoneNumber)), t('slowConnectionError'));

      if (result === 'ACCOUNT_EXISTS') {
        setToast({ kind: 'success', text: t('alreadyRegisteredLogin') });
        onModeChange('login');
        return;
      }
      await afterSignIn();
    });
  }

  async function verifyForgotOtp() {
    if (!session) {
      setToast({ kind: 'error', text: t('sendCodeFirst') });
      return;
    }

    await run(async () => {
      try {
        await withTimeout(confirmOtp(), t('networkError'));
      } catch (err) {
        throw toOtpError(err);
      }
      setOtpVerified(true);
      setToast({ kind: 'success', text: t('otpVerifiedSetPin') });
    });
  }

  async function saveNewPin(event: FormEvent) {
    event.preventDefault();
    setPinErrors({});
    if (!otpVerified) {
      setToast({ kind: 'error', text: t('sendCodeFirst') });
      return;
    }
    if (!checkPinEntries()) return;

    await run(async () => {
      await withTimeout(setPin('reset', pin), t('slowConnectionError'));
      setToast({ kind: 'success', text: t('pinSaved') });
      await afterSignIn();
    });
  }

  async function submitProfile(event: FormEvent) {
    event.preventDefault();

    const { phoneNumber: _phoneNumber, ...profile } = form;
    const nextErrors = validateProfileForm(profile);
    setErrors(nextErrors);
    if (hasErrors(nextErrors)) return;

    await run(async () => {
      await withTimeout(completeSignup(profile), t('slowConnectionError'));
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error(t('signInFailed'));
      clearSignupDraft();
      void revokeOtherSessions();
      onNew(uid);
    });
  }

  function clearProfileForm() {
    clearSignupDraft();
    setForm({ ...emptyMechanicForm, phoneNumber: phoneNumber.trim() });
    setErrors({});
  }

  const phoneInput = (
    <Input error={pinErrors.phone} inputMode="numeric" label={t('mobileNumber')} maxLength={10} onChange={updatePhoneNumber} pattern="[0-9]*" value={phoneNumber} />
  );

  const otpTimer = otpTimeLeft === null ? null : (
    <p className={otpTimeLeft > 0 ? 'muted otp-timer' : 'error-text otp-timer'}>
      {otpTimeLeft > 0 ? t('otpReuseTimer').replace('{time}', formatCountdown(otpTimeLeft)) : t('otpTimerExpired')}
    </p>
  );

  if (view === 'profile') {
    return (
      <form className="form-grid" onSubmit={(event) => void submitProfile(event)}>
        <p className="success-text">{t('completeProfileToFinish')}</p>
        <MechanicFields errors={errors} form={form} onChange={updateField} translated />
        <button className="secondary" onClick={clearProfileForm} type="button">{t('clear')}</button>
        <button className="primary" disabled={busy} type="submit">{t('submitButton')}</button>
      </form>
    );
  }

  if (mode === 'signup') {
    return (
      <form className="form-grid" onSubmit={(event) => void signUp(event)}>
        {phoneInput}
        <PinInput autoComplete="new-password" error={pinErrors.pin} label={t('pinLabel')} onChange={setPinValue} value={pin} />
        <PinInput autoComplete="new-password" error={pinErrors.confirmPin} label={t('confirmPinLabel')} onChange={setConfirmPin} value={confirmPin} />
        <button className="primary" disabled={busy} type="submit">{t('continueButton')}</button>
      </form>
    );
  }

  if (view === 'forgot') {
    return (
      <form className="form-grid" onSubmit={(event) => void saveNewPin(event)}>
        <p className="muted">{t('forgotPinHelp')}</p>
        <div className="otp-row">
          <Input disabled={otpVerified} error={pinErrors.phone} inputMode="numeric" label={t('mobileNumber')} maxLength={10} onChange={updatePhoneNumber} pattern="[0-9]*" value={phoneNumber} />
          <button className="secondary" disabled={otpVerified} onClick={() => void send()} type="button">{t('sendOtp')}</button>
        </div>
        {!otpVerified && otpTimer}
        <div className="otp-row">
          <Input disabled={otpVerified} inputMode="numeric" label={t('otpVerification')} onChange={setOtp} value={otp} />
          <button className="secondary" disabled={otpVerified || busy} onClick={() => void verifyForgotOtp()} type="button">{t('verifyButton')}</button>
        </div>
        {sentOtp && sentOtp !== 'sent' && !otpVerified && <p className="success-text">Dev code: {sentOtp}</p>}
        {otpVerified && (
          <>
            <p className="success-text">{t('otpVerifiedSetPin')}</p>
            <PinInput autoComplete="new-password" error={pinErrors.pin} label={t('newPinLabel')} onChange={setPinValue} value={pin} />
            <PinInput autoComplete="new-password" error={pinErrors.confirmPin} label={t('confirmPinLabel')} onChange={setConfirmPin} value={confirmPin} />
            <button className="primary" disabled={busy} type="submit">{t('savePin')}</button>
          </>
        )}
        <button className="text-button forgot-pin-link" onClick={backToLogin} type="button">{t('backToLogin')}</button>
      </form>
    );
  }

  return (
    <form className="form-grid" onSubmit={(event) => void login(event)}>
      {phoneInput}
      <PinInput autoComplete="current-password" error={pinErrors.pin} label={t('pinLabel')} onChange={setPinValue} value={pin} />
      <button className="text-button forgot-pin-link" onClick={() => openForgot()} type="button">{t('forgotPin')}</button>
      <button className="primary" disabled={busy} type="submit">{busy ? t('loggingIn') : t('login')}</button>
    </form>
  );
}
