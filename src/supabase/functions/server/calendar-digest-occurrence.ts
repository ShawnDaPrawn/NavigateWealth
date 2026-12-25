import { parseRecurrenceRule } from '../../../shared/calendar/recurrence.ts';
import { saToday } from '../../../shared/compliance/calendar.ts';

const DAY = 86_400_000;
interface Times {
  start_at: string;
  end_at: string;
  recurrence_rule?: string | null;
}

/** Materialise at most one appointment for a South African calendar day.
 * Use the original day of the month for every occurrence, including after
 * February. SAST has no DST, so advancing by whole days preserves local time. */
export function eventOnDay<T extends Times>(event: T, midnight: Date): T[] {
  const start = Date.parse(event.start_at);
  const end = Date.parse(event.end_at);
  const days = Math.ceil((midnight.getTime() - start) / DAY);
  if (days === 0) return [event];
  if (days < 0 || !Number.isFinite(start) || !Number.isFinite(end)) return [];
  const rule = parseRecurrenceRule(event.recurrence_rule);
  if (rule.frequency === 'none') return [];
  const target = saToday(midnight);
  if (rule.endDate && (!Number.isFinite(Date.parse(rule.endDate)) || target > rule.endDate))
    return [];
  if (rule.frequency === 'daily' || rule.frequency === 'weekly') {
    if (days % (rule.interval * (rule.frequency === 'daily' ? 1 : 7))) return [];
  } else {
    const [year, month, date] = target.split('-').map(Number);
    const [y, m, d] = saToday(new Date(start)).split('-').map(Number);
    const months = (year - y) * 12 + month - m;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (
      months % (rule.interval * (rule.frequency === 'monthly' ? 1 : 12)) ||
      date !== Math.min(d, lastDay)
    )
      return [];
  }
  return [
    {
      ...event,
      start_at: new Date(start + days * DAY).toISOString(),
      end_at: new Date(end + days * DAY).toISOString(),
    },
  ];
}
