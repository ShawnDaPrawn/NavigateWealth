import type { CalendarEvent } from './types';

/** Always quoted. A text that a spreadsheet would run as a formula gets an apostrophe. */
function cell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${text.replace(/"/g, '""')}"`;
}

/** The events on the calendar as a CSV file, one row each. */
export function calendarCsv(events: CalendarEvent[]): string {
  const rows = events.map((event) => [
    'Event',
    event.title,
    event.start_at,
    event.status,
    event.client?.full_name ?? '',
    event.description ?? '',
  ]);
  return [['Type', 'Title', 'Date/Time', 'Status', 'Client', 'Description'], ...rows]
    .map((row) => row.map(cell).join(','))
    .join('\n');
}
