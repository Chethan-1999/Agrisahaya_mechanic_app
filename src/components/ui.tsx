import { useState, type ReactNode } from 'react';

import { LANGUAGES, strings, type LanguageCode, type StringKey } from '../i18n/strings';
import { dataErrorKey } from '../services/dataErrors';
import type { FarmerSubscriptionStatus, JobStatus } from '../types';

export type Toast = { kind: 'success' | 'error'; text: string } | null;

export type ConfirmDialog = {
  title: string;
  message: string;
  confirmLabel: string;
  kind?: 'danger' | 'primary';
  /** When set, the modal shows a text box (e.g. a rejection reason) and hands its trimmed value to onConfirm. */
  inputLabel?: string;
  /** Defaults to "Cancel". */
  cancelLabel?: string;
  onConfirm: (value?: string) => void;
} | null;

export function LanguageSelector({ label, language, onChange }: { label: string; language: LanguageCode; onChange: (value: LanguageCode) => void }) {
  return (
    <label className="language-select">
      <span>{label}</span>
      <select onChange={(event) => onChange(event.target.value as LanguageCode)} value={language}>
        {LANGUAGES.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
      </select>
    </label>
  );
}

/**
 * Maps a job status to the existing .pill CSS classes so job pills reuse the
 * same palette as technician-status pills. Pass `t` (from useI18n) to get a
 * translated label — used on the technician's own screens; the admin Job
 * Board omits it and stays in English.
 */
export function jobStatusMeta(status: JobStatus, t?: (key: StringKey) => string): { pillClass: string; label: string } {
  const label = (key: StringKey, fallback: string) => (t ? t(key) : fallback);
  switch (status) {
    case 'completed':
      return { pillClass: 'active', label: label('statusCompleted', 'Completed') };
    case 'cancelled':
      return { pillClass: 'rejected', label: label('statusCancelled', 'Cancelled') };
    case 'declined':
      return { pillClass: 'rejected', label: label('statusDeclined', 'Declined') };
    case 'accepted':
      return { pillClass: 'pending', label: label('statusAccepted', 'Accepted') };
    case 'assigned':
      return { pillClass: 'pending', label: label('statusPending', 'Assigned') };
    case 'reassigned':
      return { pillClass: 'pending', label: label('statusPending', 'Reassigned') };
    default:
      return { pillClass: 'inactive', label: label('statusOpen', 'Open') };
  }
}

/** A farmer subscription request's status as a .pill — translated with `t` on the mechanic's screens, English in admin. */
export function farmerStatusMeta(status: FarmerSubscriptionStatus, t?: (key: StringKey) => string): { pillClass: string; label: string } {
  const label = (key: StringKey, fallback: string) => (t ? t(key) : fallback);
  switch (status) {
    case 'approved':
      return { pillClass: 'active', label: label('farmerStatusApproved', 'Subscribed') };
    case 'rejected':
      return { pillClass: 'rejected', label: label('farmerStatusRejected', 'Rejected') };
    default:
      return { pillClass: 'pending', label: label('farmerStatusPending', 'Pending review') };
  }
}

type TextInputMode = 'none' | 'text' | 'tel' | 'url' | 'email' | 'numeric' | 'decimal' | 'search';

export function Input({ autoComplete, disabled, error, inputMode, label, maxLength, name, onChange, pattern, type = 'text', value }: { autoComplete?: string; disabled?: boolean; error?: string; inputMode?: TextInputMode; label: string; maxLength?: number; name?: string; onChange: (value: string) => void; pattern?: string; type?: string; value: string }) {
  return <label className="field"><span>{label}</span><input autoComplete={autoComplete} className={error ? 'invalid' : ''} disabled={disabled} inputMode={inputMode} maxLength={maxLength} name={name} onChange={(event) => onChange(event.target.value)} pattern={pattern} type={type} value={value} />{error && <small>{error}</small>}</label>;
}

/**
 * 4-digit PIN entry: the same `.field` as Input, with the phone's number keypad and large, spaced digits so it's easy
 * to see how many have been typed. Non-digits are dropped as they're typed.
 */
export function PinInput({ autoComplete, error, label, onChange, value }: { autoComplete: 'current-password' | 'new-password'; error?: string; label: string; onChange: (value: string) => void; value: string }) {
  return <label className="field pin-field"><span>{label}</span><input autoComplete={autoComplete} className={error ? 'pin-input invalid' : 'pin-input'} inputMode="numeric" maxLength={4} onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 4))} pattern="[0-9]*" placeholder="••••" type="password" value={value} />{error && <small>{error}</small>}</label>;
}

export function Textarea({ error, label, onChange, value }: { error?: string; label: string; onChange: (value: string) => void; value: string }) {
  return <label className="field"><span>{label}</span><textarea className={error ? 'invalid' : ''} onChange={(event) => onChange(event.target.value)} rows={3} value={value} />{error && <small>{error}</small>}</label>;
}

export function Select({ label, onChange, options, value }: { label: string; onChange: (value: string) => void; options: Array<[string, string]>; value: string }) {
  return <label className="field"><span>{label}</span><select onChange={(event) => onChange(event.target.value)} value={value}>{options.map(([optionValue, text]) => <option key={optionValue} value={optionValue}>{text}</option>)}</select></label>;
}

export function Metric({ icon, label, value }: { icon?: ReactNode; label: string; value: number }) {
  return <article className="metric-card"><span className="metric-card-label">{icon && <span className="metric-card-icon">{icon}</span>}{label}</span><strong>{value}</strong></article>;
}

export function formatDate(value: string) {
  return value ? new Date(value).toLocaleDateString() : '-';
}

/** English message for a failed action — the admin app's, and the fallback for anything untranslated. */
export function getErrorMessage(error: unknown) {
  const key = dataErrorKey(error);
  if (key) return strings.en[key];

  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function ConfirmModal({ dialog, onCancel, onConfirm }: { dialog: NonNullable<ConfirmDialog>; onCancel: () => void; onConfirm: (value?: string) => void }) {
  const [value, setValue] = useState('');

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onCancel}>
      <section aria-modal="true" className="confirm-modal" role="dialog" onMouseDown={(event) => event.stopPropagation()}>
        <h2>{dialog.title}</h2>
        <p>{dialog.message}</p>
        {dialog.inputLabel && <Textarea label={dialog.inputLabel} onChange={setValue} value={value} />}
        <div className="modal-actions">
          <button className="secondary" onClick={onCancel} type="button">{dialog.cancelLabel ?? 'Cancel'}</button>
          <button className={dialog.kind === 'danger' ? 'danger' : 'primary'} onClick={() => onConfirm(value.trim() || undefined)} type="button">{dialog.confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}
