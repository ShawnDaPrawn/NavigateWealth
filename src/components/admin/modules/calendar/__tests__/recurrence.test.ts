import { describe, expect, it } from 'vitest';
import { format } from 'date-fns';
import type { CalendarEvent } from '../types';
import {
  buildRecurrenceRule,
  eventsInRange,
  findConflict,
  recurrenceError,
  type RecurrenceState,
} from '../recurrence';

const weekly: RecurrenceState = { frequency: 'weekly', interval: 1, endDate: '2027-01-25' };
const day = (date: number, hour = 0) => new Date(2027, 0, date, hour);
function appointment(first: Date, rule: RecurrenceState = weekly, minutes = 60): CalendarEvent {
  return {
    id: 'evt',
    user_id: 'user',
    title: 'Review',
    description: null,
    event_type: 'review',
    start_at: first.toISOString(),
    end_at: new Date(first.getTime() + minutes * 60000).toISOString(),
    location_type: 'phone',
    location: null,
    video_link: null,
    status: 'scheduled',
    client_id: null,
    created_by: 'user',
    created_at: first.toISOString(),
    updated_at: first.toISOString(),
    recurrence_rule: buildRecurrenceRule(rule),
  };
}
function starts(event: CalendarEvent, start: Date, end: Date) {
  return eventsInRange([event], start, end).map((row) =>
    format(new Date(row.start_at), 'yyyy-MM-dd HH:mm'),
  );
}

describe('Recurring appointments', () => {
  it('includes the last day, excludes the next week and leaves the stored appointment untouched', () => {
    const event = appointment(day(4, 10));
    expect(starts(event, day(1), day(34))).toEqual([
      '2027-01-04 10:00',
      '2027-01-11 10:00',
      '2027-01-18 10:00',
      '2027-01-25 10:00',
    ]);
    expect(event.start_at).toBe(day(4, 10).toISOString());
    expect(eventsInRange([event], day(11), day(12))[0]).toMatchObject({
      id: event.id,
      start_at: day(11, 10).toISOString(),
      end_at: day(11, 11).toISOString(),
    });
  });
  it('retains fortnightly alignment when the visible window starts between appointments', () => {
    const event = appointment(day(4, 10), { ...weekly, interval: 2 });
    expect(starts(event, day(5), day(33))).toEqual(['2027-01-18 10:00']);
  });
  it('uses the original day for each month, including after a short February', () => {
    const event = appointment(day(31, 9), {
      frequency: 'monthly',
      interval: 1,
      endDate: '2027-03-31',
    });
    expect(starts(event, day(1), new Date(2027, 3, 1))).toEqual([
      '2027-01-31 09:00',
      '2027-02-28 09:00',
      '2027-03-31 09:00',
    ]);
  });
  it('supports old open-ended yearly rules and restores leap day', () => {
    const event = appointment(new Date(2000, 1, 29, 14), {
      frequency: 'yearly',
      interval: 1,
      endDate: '',
    });
    expect(starts(event, day(1), new Date(2028, 2, 1))).toEqual([
      '2027-02-28 14:00',
      '2028-02-29 14:00',
    ]);
  });
  it('keeps the daily interval and an overnight duration when crossing years', () => {
    const event = appointment(
      new Date(2026, 11, 30, 23),
      { frequency: 'daily', interval: 2, endDate: '' },
      120,
    );
    const rows = eventsInRange([event], day(1), day(4));
    expect(rows.map((row) => new Date(row.end_at))).toEqual([day(2, 1), day(4, 1)]);
  });
  it('keeps generated birthdays and unreadable rules as single entries', () => {
    for (const rule of ['FREQ=YEARLY', 'bad JSON', '{"frequency":"hourly"}']) {
      expect(
        eventsInRange(
          [{ ...appointment(day(4, 9)), recurrence_rule: rule }],
          day(1),
          new Date(2030, 0, 1),
        ),
      ).toHaveLength(1);
    }
  });
  it('accepts an inclusive end day exactly two years after the first date', () => {
    const rule = { ...weekly, endDate: '2029-01-04' };
    expect(recurrenceError(rule, day(4, 10))).toBeNull();
    expect(recurrenceError({ ...rule, endDate: '2029-01-05' }, day(4, 10))).toMatch(/2 years/);
  });
});
describe('Clashes between occurrences', () => {
  it('warns if only a future occurrence of the proposed series overlaps', () => {
    const event = appointment(day(18, 10));
    expect(findConflict([event], day(4, 10), day(4, 11))).toBeNull();
    expect(findConflict([event], day(4, 10), day(4, 11), null, weekly)?.id).toBe('evt');
  });
  it('ignores the original series, back-to-back times, cancellations and completed events', () => {
    const event = appointment(day(4, 10));
    expect(findConflict([event], day(11, 10), day(11, 11), 'evt')).toBeNull();
    expect(findConflict([event], day(11, 11), day(11, 12))).toBeNull();
    expect(findConflict([event], day(11, 9), day(11, 10))).toBeNull();
    for (const status of ['cancelled', 'completed'] as const) {
      expect(findConflict([{ ...event, status }], day(11, 10), day(11, 11))).toBeNull();
    }
  });
  it('includes the previous day when a repeat runs past midnight', () => {
    const event = appointment(day(4, 23), weekly, 120);
    expect(findConflict([event], day(12, 0), day(12, 1))?.start_at).toBe(day(11, 23).toISOString());
  });
});
