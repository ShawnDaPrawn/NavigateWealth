import { format, isValid, parseISO } from 'date-fns';
import { repeatInWords, savedClients } from './components/eventFormHelpers';
import { isSystemEvent } from './eventWords';
import { toCsv } from '../../../../shared/formatting/csv';
import type { CalendarEvent } from './types';

/** The time on the reader's own clock. A birthday, renewal or due date is a day. */
function when(event: CalendarEvent): string {
  const { start_at } = event;
  const start = parseISO(start_at);
  if (!isValid(start)) return start_at;
  const wholeDay = start_at.length === 10 || isSystemEvent(event);
  return format(start, wholeDay ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm');
}

function clients(event: CalendarEvent): string {
  const names = Object.values(savedClients(event)).flatMap((client) => client?.name || []);
  return names.length > 0 ? names.join(', ') : (event.client?.full_name ?? '');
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
    // A series is one row, so the file says how it repeats.
    repeatInWords(event.recurrence_rule, (day) => day),
  ]);
  return toCsv([
    ['Type', 'Title', 'Date/Time', 'Status', 'Client', 'Description', 'Repeats'],
    ...rows,
  ]);
}
