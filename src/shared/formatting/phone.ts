/**
 * A phone number that can be dialled from anywhere: "+27821234567".
 *
 * A form that asks for the country code beside the number gets the number the
 * way people say it, "082 123 4567". The 0 in front belongs to a call within
 * the country; behind the country code it makes a number nobody can reach.
 */

/** Where the 0 is part of the number itself: a landline in Italy. */
const KEEPS_THE_ZERO = new Set(['+39']);

/** The number behind its country code, or '' when what was typed cannot be one. */
export function internationalNumber(countryCode: string, typed: string): string {
  const number = typed.replace(/[^\d+]/g, '');
  const code = `+${countryCode.replace(/\D/g, '') || '27'}`;

  let full: string;
  if (number.startsWith('+')) full = number;
  else if (number.startsWith('00')) full = `+${number.slice(2)}`;
  // The country code typed once more: a South African number has nine digits.
  else if (code === '+27' && /^27\d{9}$/.test(number)) full = `+${number}`;
  else full = `${code}${KEEPS_THE_ZERO.has(code) ? number : number.replace(/^0/, '')}`;

  full = withoutTrunkZero(full);
  if (full.startsWith('+27')) return /^\+27[1-9]\d{8}$/.test(full) ? full : '';
  return /^\+[1-9]\d{6,14}$/.test(full) ? full : '';
}

/** "+27 082 123 4567", as sign-ups were stored until December 2026, without that 0. */
export function withoutTrunkZero(number: string): string {
  return number.replace(/^\+270(?=\d{9}$)/, '+27');
}
