/**
 * When a scheduled Communication message goes out, and when it repeats.
 *
 * Shared by the admin screen and the Edge Function so both read a date the
 * same way. Every date and time an admin picks is South African time, whatever
 * the clock of the machine says. South Africa has no daylight saving, so the
 * offset is fixed.
 */

const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;

export const REPEAT_FREQUENCIES = ['daily', 'weekly', 'monthly', 'quarterly', 'annually'] as const;
export type RepeatFrequency = (typeof REPEAT_FREQUENCIES)[number];

export interface CampaignSchedule {
  type: 'immediate' | 'scheduled';
  /** The moment this message is due (ISO, UTC). */
  startDate?: string;
  isRecurring?: boolean;
  recurringFrequency?: RepeatFrequency;
  endCondition?: 'never' | 'after_occurrences' | 'on_date';
  /** How many messages the series sends in total, the first included. */
  endOccurrences?: number;
  /** Last moment a repeat may go out (ISO, UTC). */
  endDate?: string;
  /** Series bookkeeping, written by the server on every repeat. */
  seriesId?: string;
  /** The first message's due moment: monthly dates are counted from it. */
  seriesStart?: string;
  /** Periods between `seriesStart` and this message. */
  seriesStep?: number;
  /** 1 for the first message of a series, 2 for the first repeat, … */
  occurrence?: number;
}

/** The moment of `time` ("08:30") on a calendar day, in South African time. */
export function sastMoment(day: Date, time: string): Date | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match || Number.isNaN(day.getTime())) return null;
  return new Date(
    Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), Number(match[1]), Number(match[2])) -
      SAST_OFFSET_MS,
  );
}

/** What a `datetime-local` input holds ("2026-12-27T08:00"), read as South African time. */
export function sastInputToDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const at = new Date(`${value}:00+02:00`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** A moment as a `datetime-local` input wants it, in South African time. */
export function toSastInput(at: Date): string {
  return new Date(at.getTime() + SAST_OFFSET_MS).toISOString().slice(0, 16);
}

/** The last moment of a calendar day, in South African time. */
export function sastEndOfDay(day: Date): Date | null {
  const lastMinute = sastMoment(day, '23:59');
  return lastMinute && new Date(lastMinute.getTime() + 59_999);
}

/** "24 December 2026 at 08:00" in South African time. */
export function formatSastMoment(iso: string | Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Johannesburg',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')} ${get('month')} ${get('year')} at ${get('hour')}:${get('minute')}`;
}

/** `steps` periods after `start`; the 31st falls back to a shorter month's last day. */
function addPeriods(start: Date, frequency: RepeatFrequency, steps: number): Date {
  if (frequency === 'daily' || frequency === 'weekly') {
    const days = steps * (frequency === 'weekly' ? 7 : 1);
    return new Date(start.getTime() + days * 86_400_000);
  }
  const months = steps * { monthly: 1, quarterly: 3, annually: 12 }[frequency];
  const local = new Date(start.getTime() + SAST_OFFSET_MS);
  const day = local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0),
  ).getUTCDate();
  local.setUTCDate(Math.min(day, lastDay));
  return new Date(local.getTime() - SAST_OFFSET_MS);
}

/**
 * The schedule of the message after this one, or null when the series is over.
 * Dates that passed before `after` (the job was down) are skipped, not sent in
 * a burst. The same inputs always give the same answer, so a retry finds the
 * repeat it already made.
 */
export function nextOccurrence(schedule: CampaignSchedule, after: Date): CampaignSchedule | null {
  if (!schedule.isRecurring || !schedule.startDate || !schedule.recurringFrequency) return null;

  const occurrence = (schedule.occurrence ?? 1) + 1;
  if (
    schedule.endCondition === 'after_occurrences' &&
    occurrence > (schedule.endOccurrences ?? 1)
  ) {
    return null;
  }

  const seriesStart = schedule.seriesStart ?? schedule.startDate;
  const start = new Date(seriesStart);
  if (Number.isNaN(start.getTime())) return null;
  let step = (schedule.seriesStep ?? 0) + 1;
  let due = addPeriods(start, schedule.recurringFrequency, step);
  while (due <= after) due = addPeriods(start, schedule.recurringFrequency, ++step);

  if (
    schedule.endCondition === 'on_date' &&
    schedule.endDate &&
    due.getTime() > new Date(schedule.endDate).getTime()
  ) {
    return null;
  }
  return {
    ...schedule,
    startDate: due.toISOString(),
    seriesStart,
    seriesStep: step,
    occurrence,
  };
}

/** A minute's grace, for the time between pressing Schedule and arriving here. */
const PAST_GRACE_MS = 60_000;

/** Why a schedule cannot be used, in words for the admin; null when it can. */
export function scheduleProblem(schedule: CampaignSchedule, now: Date): string | null {
  if (schedule.type !== 'scheduled') return null;
  const start = schedule.startDate ? new Date(schedule.startDate).getTime() : NaN;
  if (Number.isNaN(start)) return 'Choose a date and time to send.';
  if (start < now.getTime() - PAST_GRACE_MS) return 'Choose a time that has not passed yet.';
  if (!schedule.isRecurring) return null;
  if (!schedule.recurringFrequency || !REPEAT_FREQUENCIES.includes(schedule.recurringFrequency)) {
    return 'Choose how often to repeat.';
  }
  if (schedule.endCondition === 'after_occurrences') {
    const count = schedule.endOccurrences;
    if (!count || !Number.isInteger(count) || count < 1) return 'Enter how many times to send.';
  }
  if (schedule.endCondition === 'on_date') {
    const end = schedule.endDate ? new Date(schedule.endDate).getTime() : NaN;
    if (Number.isNaN(end)) return 'Choose the date to stop repeating.';
    if (end < start) return 'The end date is before the first send.';
  }
  return null;
}

/** "Repeats monthly, 6 times in total", or null for a message sent once. */
export function describeRepeat(schedule: CampaignSchedule): string | null {
  if (!schedule.isRecurring || !schedule.recurringFrequency) return null;
  const base = `Repeats ${schedule.recurringFrequency}`;
  if (schedule.endCondition === 'after_occurrences' && schedule.endOccurrences) {
    return `${base}, ${schedule.endOccurrences} times in total`;
  }
  if (schedule.endCondition === 'on_date' && schedule.endDate) {
    return `${base} until ${formatSastMoment(schedule.endDate).split(' at ')[0]}`;
  }
  return `${base} until cancelled`;
}
