import { format, isValid, parseISO } from 'date-fns';
import { FREQUENCY_UNIT, parseRecurrenceRule, savedClients } from './components/eventFormHelpers';
import { toCsv } from '../../../../shared/formatting/csv';
import type { CalendarEvent } from './types';

/** The time on the reader's own clock. A birthday, renewal or due date is a day. */
function when({ id, start_at }: CalendarEvent): string {
  const start = parseISO(start_at);
  if (!isValid(start)) return start_at;
  const wholeDay = start_at.length === 10 || /^(birthday|renewal|task)-/.test(id);
  return format(start, wholeDay ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm');
}

function clients(event: CalendarEvent): string {
  const names = Object.values(savedClients(event)).flatMap((client) => client?.name || []);
  return names.length > 0 ? names.join(', ') : (event.client?.full_name ?? '');
}

/** A series is one row, so the file says how it repeats. */
function repeats(event: CalendarEvent): string {
  const { frequency, interval, endDate } = parseRecurrenceRule(event.recurrence_rule);
  if (frequency === 'none') return '';
  const [one, many] = FREQUENCY_UNIT[frequency];
  const every = interval > 1 ? `Every ${interval} ${many}` : `Every ${one}`;
  return endDate ? `${every} until ${endDate}` : every;
}

/** The events on the calendar as a CSV file, one row each. */
export function calendarCsv(events: CalendarEvent[]): string {
  const rows = events.map((event) => [
    'Event',
    event.title,
    when(event),
    event.status,
    clients(event),
    event.description ?? '',
    repeats(event),
  ]);
  return toCsv([
    ['Type', 'Title', 'Date/Time', 'Status', 'Client', 'Description', 'Repeats'],
    ...rows,
  ]);
}
