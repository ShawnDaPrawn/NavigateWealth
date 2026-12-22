/**
 * The rules a signer's text field is held to, as pure functions: whether it is
 * typed in place on the page, and whether a value passes the format the studio
 * set (SA ID, number, email, phone, SA mobile, postal code, a custom pattern,
 * a minimum or maximum length).
 *
 * Moved out of useSigningWorkflow's text dialog and useFieldHighlight so the
 * dialog, the in-place editor and the step-by-step flow all apply the same
 * rules.
 */
import { isValidSaId, maskSaId } from './signingIdentity';

interface FieldLike {
  type: string;
  metadata?: Record<string, unknown> | null;
}

export interface TextRules {
  format: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

export function textRules(field: FieldLike): TextRules {
  const meta = (field.metadata ?? {}) as Record<string, unknown>;
  return {
    format: typeof meta.format === 'string' ? meta.format : 'free_text',
    minLength: typeof meta.minLength === 'number' ? meta.minLength : undefined,
    maxLength: typeof meta.maxLength === 'number' ? meta.maxLength : undefined,
    pattern: typeof meta.pattern === 'string' ? meta.pattern : undefined,
  };
}

/**
 * Typed in place on the page: dates (the native picker), and free text with
 * no rule to check. Anything with a format, a minimum length or a pattern
 * uses the dialog, whose feedback a box the size of the field cannot show.
 * The studio writes 'free_text'; older envelopes say 'plain' or nothing.
 */
export function typesInPlace(field: FieldLike): boolean {
  if (field.type === 'date') return true;
  if (field.type !== 'text') return false;
  const { format, minLength, pattern } = textRules(field);
  const isFreeText = format === 'plain' || format === 'free_text';
  return isFreeText && !minLength && !pattern;
}

export type TextCheck = { ok: true; value: string } | { ok: false; message: string };

/** Whether `raw` passes the field's rules, and the value to keep if it does. */
export function checkFieldText(field: FieldLike, raw: string): TextCheck {
  const { format, minLength, maxLength, pattern } = textRules(field);
  const trimmed = raw.trim();
  const fail = (message: string): TextCheck => ({ ok: false, message });

  // Length first, so the signer gets the most relevant message.
  if (typeof minLength === 'number' && trimmed.length < minLength) {
    return fail(`Please enter at least ${minLength} characters.`);
  }
  if (typeof maxLength === 'number' && trimmed.length > maxLength) {
    return fail(`Please enter at most ${maxLength} characters.`);
  }

  if (format === 'sa_id') {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length !== 13 || !isValidSaId(digits)) {
      return fail('Please enter a valid 13-digit South African ID number.');
    }
    return { ok: true, value: maskSaId(raw) };
  }
  if (format === 'number' && !/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return fail('Please enter a valid number.');
  }
  if (format === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return fail('Please enter a valid email address.');
  }
  if (format === 'phone') {
    // Permissive: +, digits, spaces, dashes and brackets, with at least 7 digits.
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 7 || !/^[+\d][\d\s\-()]+$/.test(trimmed)) {
      return fail('Please enter a valid phone number.');
    }
  }
  if (format === 'sa_mobile') {
    // 0XXXXXXXXX, or +27XXXXXXXXX / 27XXXXXXXXX, once spaces, dashes and
    // brackets are taken out.
    const compact = trimmed.replace(/[\s\-()]/g, '');
    if (!/^0\d{9}$/.test(compact) && !/^(?:\+?27)\d{9}$/.test(compact)) {
      return fail('Please enter a valid SA mobile number, e.g. 082 123 4567 or +27 82 123 4567.');
    }
  }
  if (format === 'sa_postal_code' && !/^\d{4}$/.test(trimmed)) {
    return fail('Please enter a valid 4-digit South African postal code.');
  }
  if (format === 'custom_regex' && pattern) {
    try {
      if (!new RegExp(pattern).test(trimmed)) {
        return fail('The value does not match the required format.');
      }
    } catch {
      // An invalid pattern from the sender fails open, so the signer can
      // still finish.
    }
  }
  return { ok: true, value: trimmed };
}

/**
 * A saved date as a date input takes it (yyyy-mm-dd). A date is kept as the
 * signer reads it ("21 Dec 2026"), which a date input cannot show, so a date
 * opened again showed an empty picker. Empty when it is not a date.
 */
export function isoDateOf(saved: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(saved)) return saved;
  const date = new Date(saved);
  if (!saved || Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
