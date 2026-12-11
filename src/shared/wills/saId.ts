/**
 * Reading a South African identity number.
 *
 * Thirteen digits: date of birth (YYMMDD), a sequence, a citizenship digit, a
 * legacy digit and a Luhn check digit. The will builder uses it to refuse a
 * mistyped number before it is printed in a will, and to tell whether an heir
 * is a minor when no date of birth was given.
 *
 * Pure: the caller passes today's date.
 */

export interface SaIdReading {
  /** Thirteen digits, a real calendar date and a correct check digit. */
  valid: boolean;
  /** The six birth-date digits, when the number is valid. */
  birthDigits: string | null;
}

function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

function realDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function readSaId(raw: string): SaIdReading {
  const digits = raw.replace(/\s+/g, '');
  const invalid: SaIdReading = { valid: false, birthDigits: null };
  if (!/^\d{13}$/.test(digits)) return invalid;

  const yy = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  // The century is not in the number, so a date is real if it is real in
  // either century (29 February exists in 2000 but not in 1900).
  if (!realDate(1900 + yy, month, day) && !realDate(2000 + yy, month, day)) return invalid;
  if (!luhnValid(digits)) return invalid;

  return { valid: true, birthDigits: digits.slice(0, 6) };
}

/** Whether a valid identity number carries this date of birth (YYYY-MM-DD). */
export function saIdMatchesBirthDate(raw: string, dateOfBirth: string): boolean {
  const reading = readSaId(raw);
  if (!reading.valid) return false;
  const [year, month, day] = dateOfBirth.split('-');
  return reading.birthDigits === `${year.slice(2)}${month}${day}`;
}

/**
 * The date of birth an identity number implies, as YYYY-MM-DD.
 *
 * The number holds two digits of the year. A year that would lie in the
 * future is read as the previous century; otherwise the later century is
 * taken, so "05" is 2005 and not 1905. Someone older than a hundred is
 * therefore read a century too young: where that matters, ask for the date.
 */
export function birthDateFromSaId(raw: string, today: string): string | null {
  const reading = readSaId(raw);
  if (!reading.valid || !reading.birthDigits) return null;
  const yy = reading.birthDigits.slice(0, 2);
  const rest = `${reading.birthDigits.slice(2, 4)}-${reading.birthDigits.slice(4, 6)}`;
  const thisCentury = `20${yy}-${rest}`;
  return thisCentury <= today ? thisCentury : `19${yy}-${rest}`;
}
