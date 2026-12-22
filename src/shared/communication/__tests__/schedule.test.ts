import { describe, expect, it } from 'vitest';
import {
  describeRepeat,
  formatSastMoment,
  nextOccurrence,
  sastEndOfDay,
  sastMoment,
  scheduleProblem,
  type CampaignSchedule,
} from '../schedule';

const repeat = (over: Partial<CampaignSchedule>): CampaignSchedule => ({
  type: 'scheduled',
  startDate: '2027-01-31T06:00:00.000Z',
  isRecurring: true,
  recurringFrequency: 'monthly',
  endCondition: 'never',
  ...over,
});

/** Due dates of a series, each message sent on time. */
function dates(schedule: CampaignSchedule, count: number): string[] {
  const out: string[] = [];
  let current: CampaignSchedule | null = schedule;
  while (current && out.length < count) {
    out.push(current.startDate!.slice(0, 10));
    current = nextOccurrence(current, new Date(current.startDate!));
  }
  return out;
}

describe('dates in South African time', () => {
  it('reads the picked day and time as SAST', () => {
    const day = new Date(2026, 11, 24);
    expect(sastMoment(day, '08:00')?.toISOString()).toBe('2026-12-24T06:00:00.000Z');
    expect(sastMoment(day, '00:30')?.toISOString()).toBe('2026-12-23T22:30:00.000Z');
    expect(sastEndOfDay(day)?.toISOString()).toBe('2026-12-24T21:59:59.999Z');
    expect(sastMoment(day, '')).toBeNull();
    expect(formatSastMoment('2026-12-23T22:30:00.000Z')).toBe('24 December 2026 at 00:30');
  });
});

describe('nextOccurrence', () => {
  it('keeps the 31st where the month has one', () => {
    expect(dates(repeat({}), 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('counts a month in South African time', () => {
    // 1 February 00:30 in South Africa is still 31 January in UTC.
    const early = repeat({ startDate: '2027-01-31T22:30:00.000Z' });
    expect(nextOccurrence(early, new Date(early.startDate!))?.startDate).toBe(
      '2027-02-28T22:30:00.000Z',
    );
  });

  it.each([
    ['daily', '2027-02-01'],
    ['weekly', '2027-02-07'],
    ['quarterly', '2027-04-30'],
    ['annually', '2028-01-31'],
  ] as const)('repeats %s', (recurringFrequency, second) => {
    expect(dates(repeat({ recurringFrequency }), 2)[1]).toBe(second);
  });

  it('stops after the number of sends, the first included', () => {
    const three = repeat({ endCondition: 'after_occurrences', endOccurrences: 3 });
    expect(dates(three, 10)).toHaveLength(3);
  });

  it('sends on the last day and not after it', () => {
    const until = repeat({ endCondition: 'on_date', endDate: '2027-03-31T21:59:59.999Z' });
    expect(dates(until, 10)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('skips dates missed while the job was down', () => {
    const daily = repeat({ recurringFrequency: 'daily' });
    expect(nextOccurrence(daily, new Date('2027-02-05T07:00:00Z'))).toMatchObject({
      startDate: '2027-02-06T06:00:00.000Z',
      seriesStep: 6,
      occurrence: 2,
    });
  });

  it('is null for a message sent once', () => {
    expect(nextOccurrence(repeat({ isRecurring: false }), new Date())).toBeNull();
  });
});

describe('scheduleProblem', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  it.each([
    [{ startDate: undefined }, 'Choose a date and time to send.'],
    [{ startDate: '2026-12-31T00:00:00Z' }, 'Choose a time that has not passed yet.'],
    [{ recurringFrequency: undefined }, 'Choose how often to repeat.'],
    [{ endCondition: 'after_occurrences' }, 'Enter how many times to send.'],
    [{ endCondition: 'on_date' }, 'Choose the date to stop repeating.'],
    [
      { endCondition: 'on_date', endDate: '2027-01-02T00:00:00Z' },
      'The end date is before the first send.',
    ],
    [{}, null],
  ] as Array<[Partial<CampaignSchedule>, string | null]>)('%j', (over, expected) => {
    expect(scheduleProblem(repeat(over), now)).toBe(expected);
  });
});

it('describes a repeat', () => {
  expect(describeRepeat(repeat({}))).toBe('Repeats monthly until cancelled');
  expect(describeRepeat(repeat({ isRecurring: false }))).toBeNull();
});
