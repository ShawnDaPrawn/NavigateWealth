/**
 * Rand amounts for the Book insights view. Whole rands: a book total to the
 * cent is noise.
 */

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/** "R 1 250 000" */
export function formatRand(amount: number): string {
  if (!Number.isFinite(amount)) return 'R 0';
  const rounded = Math.round(amount);
  return `${rounded < 0 ? '-' : ''}R ${group(String(Math.abs(rounded)))}`;
}

function trim(value: number): string {
  // Three significant figures, without a trailing ".0".
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return String(Number(value.toFixed(digits)));
}

/** "R 1.25 bn", "R 12.4 m", "R 950 k" — for a headline or an axis. */
export function formatRandCompact(amount: number): string {
  if (!Number.isFinite(amount)) return 'R 0';
  const size = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (size >= 1e9) return `${sign}R ${trim(size / 1e9)} bn`;
  if (size >= 1e6) return `${sign}R ${trim(size / 1e6)} m`;
  if (size >= 1e3) return `${sign}R ${trim(size / 1e3)} k`;
  return `${sign}R ${Math.round(size)}`;
}

/** A part as a share of a whole: "34%", or "—" when there is no whole. */
export function shareOf(part: number, whole: number): string {
  if (!(whole > 0)) return '—';
  const share = (part / whole) * 100;
  if (share > 0 && share < 1) return '<1%';
  return `${Math.round(share)}%`;
}

/** "5 Dec" from a `YYYY-MM-DD` date, without a time zone moving the day. */
export function formatDay(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day) return date;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
