import { expect, it } from 'vitest';
import { meetingsBetween } from '../recurrence';

const event = (
  start_at: string,
  rule?: { frequency: string; interval?: number; endDate?: string },
) => ({
  id: 'e1',
  start_at,
  end_at: new Date(Date.parse(start_at) + 45 * 60_000).toISOString(),
  recurrence_rule: rule ? JSON.stringify({ interval: 1, endDate: null, ...rule }) : null,
});
const starts = (row: ReturnType<typeof event>, from: string, to: string) =>
  meetingsBetween(row, new Date(from), new Date(to)).map((meeting) => meeting.start_at);

it('shows an event that does not repeat once, only when it falls in the period', () => {
  const once = event('2027-01-11T07:00:00.000Z');
  expect(starts(once, '2027-01-10T22:00:00Z', '2027-01-11T22:00:00Z')).toEqual([once.start_at]);
  expect(starts(once, '2027-01-11T22:00:00Z', '2027-02-11T22:00:00Z')).toEqual([]);
  // Birthdays and renewals carry a rule of another kind and a row for each year.
  const yearly = { ...once, recurrence_rule: 'FREQ=YEARLY' };
  expect(starts(yearly, '2027-01-01T00:00:00Z', '2029-01-01T00:00:00Z')).toHaveLength(1);
  expect(
    starts({ ...once, start_at: 'no date' }, '2027-01-01T00:00:00Z', '2028-01-01T00:00:00Z'),
  ).toEqual([]);
});

it('repeats every second week at the same time and length, through its last day', () => {
  const fortnightly = event('2027-01-04T07:00:00.000Z', {
    frequency: 'weekly',
    interval: 2,
    endDate: '2027-02-15',
  });
  const found = meetingsBetween(fortnightly, new Date('2027-01-05'), new Date('2027-12-31'));
  expect(found.map(({ id, start_at, end_at }) => [id, start_at, end_at])).toEqual([
    ['e1', '2027-01-18T07:00:00.000Z', '2027-01-18T07:45:00.000Z'],
    ['e1', '2027-02-01T07:00:00.000Z', '2027-02-01T07:45:00.000Z'],
    ['e1', '2027-02-15T07:00:00.000Z', '2027-02-15T07:45:00.000Z'],
  ]);
});

it('counts days in South Africa: half past midnight on the 1st is not the 31st', () => {
  const early = event('2026-12-31T22:30:00.000Z', { frequency: 'monthly', endDate: '2027-03-01' });
  expect(starts(early, '2027-01-02T00:00:00Z', '2027-06-01T00:00:00Z')).toEqual([
    '2027-01-31T22:30:00.000Z',
    '2027-02-28T22:30:00.000Z',
  ]);
});

it('holds a meeting on the 31st on the last day of a shorter month', () => {
  const monthly = event('2027-01-31T08:00:00.000Z', { frequency: 'monthly' });
  expect(starts(monthly, '2027-02-01T00:00:00Z', '2027-05-01T00:00:00Z')).toEqual([
    '2027-02-28T08:00:00.000Z',
    '2027-03-31T08:00:00.000Z',
    '2027-04-30T08:00:00.000Z',
  ]);
  const leapDay = event('2028-02-29T08:00:00.000Z', { frequency: 'yearly' });
  expect(starts(leapDay, '2029-01-01T00:00:00Z', '2033-01-01T00:00:00Z')).toEqual([
    '2029-02-28T08:00:00.000Z',
    '2030-02-28T08:00:00.000Z',
    '2031-02-28T08:00:00.000Z',
    '2032-02-29T08:00:00.000Z',
  ]);
});

it('still finds today in a series that began years ago and has no end', () => {
  const daily = event('2024-01-08T07:00:00.000Z', { frequency: 'daily' });
  expect(starts(daily, '2027-01-10T22:00:00Z', '2027-01-11T22:00:00Z')).toEqual([
    '2027-01-11T07:00:00.000Z',
  ]);
});
