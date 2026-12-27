import { expect, it } from 'vitest';
import { calendarCsv } from '../calendarCsv';
import type { CalendarEvent } from '../types';

it('keeps each value in its own column, whatever was typed in it', () => {
  const event = {
    title: 'Discuss "Plan B", again',
    start_at: '2026-05-10T08:00:00.000Z',
    status: 'scheduled',
    client: { full_name: 'Dube, Lindiwe' },
    description: '=1+1\nBring the statements',
  } as CalendarEvent;
  expect(calendarCsv([event, { ...event, client: undefined, description: null }])).toBe(
    [
      '"Type","Title","Date/Time","Status","Client","Description"',
      `"Event","Discuss ""Plan B"", again","2026-05-10T08:00:00.000Z","scheduled","Dube, Lindiwe","'=1+1\nBring the statements"`,
      '"Event","Discuss ""Plan B"", again","2026-05-10T08:00:00.000Z","scheduled","",""',
    ].join('\n'),
  );
});
