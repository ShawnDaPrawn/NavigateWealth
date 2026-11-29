/**
 * Staff identity details (ID number, passport number, date of birth,
 * nationality). They are personal information, kept for FIC Directive 8 staff
 * screening: never log them and never show a whole ID number read-only.
 */

/** Words for an ID number that is not well formed. */
export const INVALID_SA_ID_MESSAGE =
  'This is not a valid South African ID number. Check the 13 digits.';

/** An ISO date (YYYY-MM-DD) that exists and is not in the future. */
export function isPastIsoDate(value: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  return date.getTime() <= now.getTime();
}

/** An ID number for read-only display: the first six digits (the date of birth) only. */
export function maskIdNumber(value: string | undefined | null): string {
  const digits = (value ?? '').replace(/\s+/g, '');
  if (!digits) return '';
  return digits.length <= 6 ? digits : `${digits.slice(0, 6)} •••• •• •`;
}

/** A passport number for read-only display: the last three characters only. */
export function maskPassportNumber(value: string | undefined | null): string {
  const text = (value ?? '').trim();
  if (!text) return '';
  return text.length <= 3 ? '•••' : `••••• ${text.slice(-3)}`;
}
