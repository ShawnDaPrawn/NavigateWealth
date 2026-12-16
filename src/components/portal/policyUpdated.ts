/**
 * "Updated 05 Dec 2026": when the practice last changed a policy record.
 *
 * The record's `updatedAt` moves on every change the practice makes to it,
 * a new document included. Empty when the date is missing or unreadable, so a
 * caller shows nothing rather than a wrong date.
 */
import { format } from 'date-fns';

/** `05 Dec 2026`, or '' when the value is not a readable date. */
export function policyUpdatedDate(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : format(date, 'dd MMM yyyy');
}

/** `Updated 05 Dec 2026`, or '' when there is no readable date. */
export function policyUpdatedLabel(value: unknown): string {
  const date = policyUpdatedDate(value);
  return date ? `Updated ${date}` : '';
}
