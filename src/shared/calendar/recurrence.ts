/** Appointment rules saved by the calendar and read by the daily digest. */
export type RecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurrenceState {
  frequency: RecurrenceFrequency;
  interval: number;
  /** `yyyy-MM-dd` or empty. */
  endDate: string;
}

export const DEFAULT_RECURRENCE: RecurrenceState = { frequency: 'none', interval: 1, endDate: '' };

/** Longest a recurring series may run from its start date, in years. */
export const MAX_RECURRENCE_YEARS = 2;

/** Parse the JSON rule the backend stores. Unreadable rules become "none". */
export function parseRecurrenceRule(rule: string | null | undefined): RecurrenceState {
  // Birthdays and renewals are already individual yearly rows.
  if (!rule || !rule.trimStart().startsWith('{')) return DEFAULT_RECURRENCE;
  try {
    const parsed = JSON.parse(rule) as Partial<{
      frequency: string;
      interval: number;
      endDate: string | null;
    }>;
    const frequency = parsed.frequency;
    if (
      frequency !== 'daily' &&
      frequency !== 'weekly' &&
      frequency !== 'monthly' &&
      frequency !== 'yearly'
    ) {
      return DEFAULT_RECURRENCE;
    }
    const interval = Number(parsed.interval);
    return {
      frequency,
      interval: Number.isFinite(interval) && interval >= 1 ? Math.floor(interval) : 1,
      endDate: typeof parsed.endDate === 'string' ? parsed.endDate : '',
    };
  } catch {
    return DEFAULT_RECURRENCE;
  }
}
