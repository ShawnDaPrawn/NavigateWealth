/** Dates, tones and wording shared by the Compliance screens. */
import type { DsTone } from '../../layout/page';
import type { ReportStatus, RiskBand } from '../../../../shared/compliance';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Today as YYYY-MM-DD in the person's own time zone. */
export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "12 Mar 2026" from a date or timestamp; a dash when there is none. */
export function formatDate(value: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
  if (!m) return '–';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`;
}

/** "12 Mar 2026, 14:05" in the person's own time zone. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '–';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return formatDate(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Whole days from today to a date. Negative when it has passed. */
export function daysUntil(date: string, from = today()): number {
  const a = Date.parse(from.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(date.slice(0, 10) + 'T00:00:00Z');
  return Math.round((b - a) / 86_400_000);
}

/** "in 12 days", "today", "3 days overdue". */
export function dueText(date: string): string {
  if (!date) return 'No date set';
  const days = daysUntil(date);
  if (days === 0) return 'Due today';
  if (days > 0) return `Due in ${days} ${days === 1 ? 'day' : 'days'}`;
  return `${-days} ${days === -1 ? 'day' : 'days'} overdue`;
}

export function dueTone(date: string, soonDays = 30): DsTone {
  if (!date) return 'neutral';
  const days = daysUntil(date);
  return days < 0 ? 'bad' : days <= soonDays ? 'warn' : 'neutral';
}

export const BAND_TONE: Record<RiskBand, DsTone> = { low: 'ok', medium: 'warn', high: 'bad' };

export const STATUS_TONE: Record<ReportStatus, DsTone> = {
  draft: 'neutral',
  awaiting_approval: 'warn',
  finalised: 'ok',
  stopped: 'bad',
};

/** "1 report", "3 reports". */
export function plural(count: number, one: string, many = one + 's'): string {
  return `${count} ${count === 1 ? one : many}`;
}
