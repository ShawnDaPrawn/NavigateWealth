import { matchesTyped } from '../../../../shared/utils/matchesTyped';
import type { Client } from './types';

/** Digits only, without the 0 or 27 a South African number may start with. */
const localDigits = (phone: string) => phone.replace(/\D/g, '').replace(/^(0027|27|0)/, '');

/** Does a client match what was typed: a name (or both names), an email address or a number? */
export function matchesClientSearch(client: Client, search: string): boolean {
  const { firstName, surname, lastName, email } = client;
  if (matchesTyped(search, [firstName, surname || lastName, email])) return true;
  // Only something typed as a number is compared with one.
  const digits = /^[\d\s()+-]+$/.test(search) ? localDigits(search) : '';
  return digits.length >= 3 && localDigits(client.phone || '').includes(digits);
}
