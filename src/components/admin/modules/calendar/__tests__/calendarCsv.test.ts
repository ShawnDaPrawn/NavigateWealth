import { expect, it } from 'vitest';
import { calendarCsv } from '../calendarCsv';
import type { CalendarEvent } from '../types';

it('keeps each value in its own column, whatever was typed in it', () => {
  const event = {
    id: 'task-1',
    title: 'Discuss "Plan B", again',
    start_at: '2026-05-10',
    status: 'scheduled',
    client: { full_name: 'Dube, Lindiwe' },
    description: '=1+1\nBring the statements',
  } as CalendarEvent;
  expect(calendarCsv([event, { ...event, client: undefined, description: null }])).toBe(
    [
      '"Type","Title","Date/Time","Status","Client","Description","Repeats"',
      `"Event","Discuss ""Plan B"", again","2026-05-10","scheduled","Dube, Lindiwe","'=1+1\nBring the statements",""`,
      '"Event","Discuss ""Plan B"", again","2026-05-10","scheduled","","",""',
    ].join('\n'),
  );
});

it('gives the time, the clients and the repeats that the calendar shows', () => {
  const rule = (frequency: string, interval: number, endDate: string | null) =>
    JSON.stringify({ frequency, interval, endDate });
  const event = {
    id: 'e1',
    title: 'Review',
    // Nine o'clock on the clock of the person who exports it.
    start_at: new Date(2026, 4, 10, 9, 0).toISOString(),
    status: 'scheduled',
    attendees: { c1: { name: 'Lindiwe Dube' }, c2: { name: 'Thabo Mokoena' } } as unknown,
    recurrence_rule: rule('weekly', 1, '2026-08-30'),
  } as CalendarEvent;
  const birthday = {
    ...event,
    id: 'birthday-c1-2026',
    attendees: undefined,
    recurrence_rule: null,
  };
  const rows = calendarCsv([
    event,
    { ...event, recurrence_rule: rule('monthly', 2, null) },
    birthday,
  ]);
  expect(rows.split('\n').slice(1)).toEqual([
    '"Event","Review","2026-05-10 09:00","scheduled","Lindiwe Dube, Thabo Mokoena","","Every week until 2026-08-30"',
    '"Event","Review","2026-05-10 09:00","scheduled","Lindiwe Dube, Thabo Mokoena","","Every 2 months"',
    '"Event","Review","2026-05-10","scheduled","","",""',
  ]);
});
