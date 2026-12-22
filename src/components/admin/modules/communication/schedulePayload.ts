import {
  sastEndOfDay,
  sastMoment,
  type CampaignSchedule,
} from '../../../../shared/communication/schedule';
import type { SchedulingConfig } from './types';

/** What the "When to send" card holds, as the server stores it. */
export function toCampaignSchedule(config: SchedulingConfig): CampaignSchedule {
  if (config.type !== 'scheduled') return { type: 'immediate' };
  const start = config.startDate && sastMoment(config.startDate, config.time ?? '');
  const schedule: CampaignSchedule = { type: 'scheduled', startDate: start?.toISOString() };
  if (!config.isRecurring) return schedule;

  const endCondition = config.endCondition ?? 'never';
  return {
    ...schedule,
    isRecurring: true,
    recurringFrequency: config.recurringFrequency ?? 'monthly',
    endCondition,
    ...(endCondition === 'after_occurrences' ? { endOccurrences: config.endOccurrences } : {}),
    ...(endCondition === 'on_date' && config.endDate
      ? { endDate: sastEndOfDay(config.endDate)?.toISOString() }
      : {}),
  };
}
