import { describe, expect, it } from 'vitest';
import { calendarCsv } from '../calendarCsv';
import type { CalendarEvent } from '../types';

describe('calendar CSV', () => {
  it('describes finite and open-ended repeats alongside one-off events', () => {
    const event = { title: 'Review', start_at: '2027-01-04', status: 'scheduled' } as CalendarEvent;
    const rows = calendarCsv([
      event,
      {
        ...event,
        recurrence_rule: JSON.stringify({
          frequency: 'weekly',
          interval: 1,
          endDate: '2027-01-25',
        }),
      },
      {
        ...event,
        recurrence_rule: JSON.stringify({ frequency: 'monthly', interval: 2, endDate: null }),
      },
    ]).split('\r\n');
    expect(rows.map((row) => row.split(',').slice(6))).toEqual([
      ['Repeat frequency', 'Repeat interval', 'Repeat until'],
      ['', '', ''],
      ['weekly', '1', '2027-01-25'],
      ['monthly', '2', ''],
    ]);
  });

  it('escapes quotes, commas and multiline descriptions in their original columns', () => {
    const event = {
      title: 'Review "A,B"',
      start_at: '2026-05-10',
      status: 'scheduled',
      client: { full_name: 'Smith, Lee' },
      description: 'one\ntwo',
    } as CalendarEvent;
    expect(calendarCsv([event])).toBe(
      'Type,Title,Date/Time,Status,Client,Description\r\nEvent,"Review ""A,B""",2026-05-10,scheduled,"Smith, Lee","one\ntwo"',
    );
  });
});
