import type { CalendarEvent } from './types';

function csvCell(value: string) {
  return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

export function calendarCsv(events: CalendarEvent[]) {
  return [
    'Type,Title,Date/Time,Status,Client,Description',
    ...events.map((event) =>
      [
        'Event',
        event.title,
        event.start_at,
        event.status,
        event.client?.full_name ?? '',
        event.description ?? '',
      ]
        .map(csvCell)
        .join(','),
    ),
  ].join('\r\n');
}
