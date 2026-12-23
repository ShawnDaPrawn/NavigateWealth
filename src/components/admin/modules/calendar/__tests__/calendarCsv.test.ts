import { describe, expect, it } from 'vitest';
import { calendarCsv } from '../calendarCsv';
import type { CalendarEvent } from '../types';

describe('calendar CSV', () => {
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
