import { expect, it } from 'vitest';
import { INTERVAL_HOURS, formatIntervalHours } from '../pipelineSchedule';

it('says every choice of the schedule in words', () => {
  expect(INTERVAL_HOURS.filter(Boolean).map(formatIntervalHours)).toEqual([
    '6 hours',
    '12 hours',
    'day',
    '2 days',
    '3 days',
    'week',
    '2 weeks',
  ]);
  // An interval that no choice offers can still be stored.
  expect([1, 720, 96].map(formatIntervalHours)).toEqual(['hour', 'month', '4 days']);
});
