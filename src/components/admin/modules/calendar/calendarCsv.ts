import { parseRecurrenceRule } from './recurrence';
import type { CalendarEvent } from './types';

function csvCell(value: string) {
  return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
}

export function calendarCsv(events: CalendarEvent[]) {
  // Keep the original six columns for one-off exports. For series, include
  // the rule so an open-ended repeat can be represented without truncating it.
  const rules = events.map((event) => parseRecurrenceRule(event.recurrence_rule));
  const hasSeries = rules.some((rule) => rule.frequency !== 'none');
  const header = 'Type,Title,Date/Time,Status,Client,Description';
  return [
    hasSeries ? header + ',Repeat frequency,Repeat interval,Repeat until' : header,
    ...events.map((event, i) => {
      const cells = [
        'Event',
        event.title,
        event.start_at,
        event.status,
        event.client?.full_name ?? '',
        event.description ?? '',
      ];
      if (hasSeries) {
        const rule = rules[i];
        if (rule.frequency === 'none') cells.push('', '', '');
        else cells.push(rule.frequency, String(rule.interval), rule.endDate);
      }
      return cells.map(csvCell).join(',');
    }),
  ].join('\r\n');
}
