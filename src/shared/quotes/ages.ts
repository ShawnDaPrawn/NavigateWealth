import { saToday } from '../compliance/calendar.ts';

// The forms keep text while the request carries numbers.
function positiveAge(value: unknown): number {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export const RETIREMENT_AGE_HINT =
  'Enter your current age and a planned retirement age at least as high as your current age.';

export function validRetirementAges(current: unknown, planned: unknown): boolean {
  const age = positiveAge(current);
  return age > 0 && positiveAge(planned) >= age;
}

export const BIRTH_DATE_HINT = 'Enter a valid date of birth no later than today.';

export function validBirthDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    value <= saToday()
  );
}
