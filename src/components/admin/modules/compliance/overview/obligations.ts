/** Pure helpers for the obligations calendar. */
import { addMonths, type Obligation } from '../../../../../shared/compliance';

export const REGULATORS: ReadonlyArray<Obligation['regulator']> = [
  'FIC',
  'FSCA',
  'Information Regulator',
  'Other',
];

export const REGULATOR_NAMES: Record<Obligation['regulator'], string> = {
  FIC: 'Financial Intelligence Centre',
  FSCA: 'Financial Sector Conduct Authority',
  'Information Regulator': 'Information Regulator',
  Other: 'Other duties',
};

export const FREQUENCY_SUGGESTIONS = [
  'Once',
  'Every month',
  'Every 3 months',
  'Every 6 months',
  'Every 12 months',
  'When something changes',
] as const;

export const OWNER_SUGGESTIONS = [
  'Key individual',
  'Compliance officer',
  'Information officer',
  'Each representative',
] as const;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * The next due date a frequency implies, counted from the day it was done.
 * Empty when the wording has no interval ("When details change", "On invoice").
 *
 *   "Every 12 months" → a year on      "Every month" → a month on
 *   "Every quarter"   → 3 months on    "By 31 May each year" → the next 31 May
 */
export function suggestNextDue(frequency: string, from: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return '';
  const f = frequency.trim().toLowerCase();

  const every = /every\s+(\d+)\s+(day|week|month|year)s?/.exec(f);
  if (every) {
    const n = Number(every[1]);
    if (!(n > 0)) return '';
    if (every[2] === 'month') return addMonths(from, n);
    if (every[2] === 'year') return addMonths(from, n * 12);
    const d = new Date(from + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n * (every[2] === 'week' ? 7 : 1));
    return d.toISOString().slice(0, 10);
  }
  if (/every\s+(month|monthly)|^monthly/.test(f)) return addMonths(from, 1);
  if (/quarter/.test(f)) return addMonths(from, 3);
  if (/twice a year|half.?year/.test(f)) return addMonths(from, 6);
  if (/every\s+year|annual|yearly/.test(f)) return addMonths(from, 12);

  // "By 31 May each year"
  const fixed = /(\d{1,2})\s+([a-z]{3})[a-z]*\s+(each|every)\s+year/.exec(f);
  if (fixed) {
    const month = MONTHS.indexOf(fixed[2]);
    const day = Number(fixed[1]);
    if (month < 0 || day < 1 || day > 31) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    const year = Number(from.slice(0, 4));
    const thisYear = `${year}-${pad(month + 1)}-${pad(day)}`;
    return thisYear > from ? thisYear : `${year + 1}-${pad(month + 1)}-${pad(day)}`;
  }
  return '';
}

export function isOverdue(o: Obligation, today: string): boolean {
  return Boolean(o.nextDue) && o.nextDue < today;
}

/** Obligations by regulator, in the fixed regulator order, soonest first. */
export function groupObligations(
  obligations: readonly Obligation[],
): Array<{ regulator: Obligation['regulator']; rows: Obligation[] }> {
  return REGULATORS.map((regulator) => ({
    regulator,
    rows: obligations
      .filter((o) => o.regulator === regulator)
      .sort(
        (a, b) =>
          (a.nextDue || '9999').localeCompare(b.nextDue || '9999') || a.name.localeCompare(b.name),
      ),
  })).filter((g) => g.rows.length > 0);
}
