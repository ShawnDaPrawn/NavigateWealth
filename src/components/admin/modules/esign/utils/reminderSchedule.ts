/**
 * The envelope's reminder settings as the panel edits them, and the plain
 * sentence that says what they will do. Pure, so the panel only lays out.
 *
 * What the words promise is what the server does (esign-reminder-service.ts):
 * the escalating schedule sends once on each day after the signer's
 * invitation, the fixed one every N days; a last reminder fires once when the
 * envelope is within N days of expiring (0 turns it off); and no signer gets
 * more than `max_reminders`, counting reminders sent by hand.
 */
import { format } from 'date-fns';
import type { ReminderConfig } from '../types';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The server's default escalating schedule. */
export const DEFAULT_REMINDER_DAYS = [3, 7, 10, 13];

export interface ReminderDraft {
  autoRemind: boolean;
  schedule: 'escalating' | 'fixed';
  /** The escalating days as typed: "3, 7, 10, 13". */
  days: string;
  intervalDays: number | undefined;
  maxReminders: number | undefined;
  lastChance: boolean;
  daysBeforeExpiry: number | undefined;
}

export type ReminderDraftErrors = Partial<
  Record<'days' | 'intervalDays' | 'maxReminders' | 'daysBeforeExpiry', string>
>;

export function reminderDraft(config: ReminderConfig): ReminderDraft {
  const beforeExpiry = config.remind_before_expiry_days;
  return {
    autoRemind: config.auto_remind,
    schedule: config.schedule ?? 'escalating',
    days: (config.escalation_offsets_days ?? DEFAULT_REMINDER_DAYS).join(', '),
    intervalDays: config.remind_interval_days,
    maxReminders: config.max_reminders,
    lastChance: beforeExpiry > 0,
    // What the box offers when the last reminder is switched back on.
    daysBeforeExpiry: beforeExpiry > 0 ? beforeExpiry : 2,
  };
}

/** "3, 7 10" → [3, 7, 10]; null unless every entry is a whole day from 1 up. */
export function parseReminderDays(text: string): number[] | null {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const days = parts.map(Number);
  if (days.some((d) => d < 1)) return null;
  return [...new Set(days)].sort((a, b) => a - b);
}

const atLeastOne = (n: number | undefined) => n !== undefined && Number.isInteger(n) && n >= 1;

/**
 * The changes to save, or what is wrong with the draft. Only what is on
 * screen is checked and sent: turning reminders off leaves the schedule as
 * it was, ready for when they are turned back on.
 */
export function readReminderDraft(
  draft: ReminderDraft,
): { updates: Partial<ReminderConfig> } | { errors: ReminderDraftErrors } {
  if (!draft.autoRemind) return { updates: { auto_remind: false } };

  const errors: ReminderDraftErrors = {};
  const days = draft.schedule === 'escalating' ? parseReminderDays(draft.days) : null;
  if (draft.schedule === 'escalating' && !days) {
    errors.days = 'Enter whole days, such as 3, 7, 10';
  }
  if (draft.schedule === 'fixed' && !atLeastOne(draft.intervalDays)) {
    errors.intervalDays = 'Enter at least 1 day';
  }
  if (!atLeastOne(draft.maxReminders)) errors.maxReminders = 'Enter at least 1';
  if (draft.lastChance && !atLeastOne(draft.daysBeforeExpiry)) {
    errors.daysBeforeExpiry = 'Enter at least 1 day';
  }
  if (Object.keys(errors).length > 0) return { errors };

  return {
    updates: {
      auto_remind: true,
      schedule: draft.schedule,
      ...(draft.schedule === 'escalating'
        ? { escalation_offsets_days: days! }
        : { remind_interval_days: draft.intervalDays! }),
      max_reminders: draft.maxReminders!,
      remind_before_expiry_days: draft.lastChance ? draft.daysBeforeExpiry! : 0,
    },
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** [3, 7, 10] → "3, 7 and 10 days". */
function listDays(days: number[]): string {
  if (days.length === 1) return plural(days[0]!, 'day');
  return `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]} days`;
}

/** One sentence: who is reminded, when, and how often at most. */
export function describeReminders(config: ReminderConfig, expiresAt?: string | null): string {
  if (!config.auto_remind) {
    return 'Automatic reminders are off. Signers are reminded only when you send one.';
  }
  const when =
    (config.schedule ?? 'escalating') === 'fixed'
      ? config.remind_interval_days === 1
        ? 'every day'
        : `every ${plural(config.remind_interval_days, 'day')}`
      : listDays(config.escalation_offsets_days ?? DEFAULT_REMINDER_DAYS);

  let sentence = `Signers who have not signed get a reminder ${when} after their invitation`;
  const before = config.remind_before_expiry_days;
  const expiry = expiresAt ? new Date(expiresAt).getTime() : NaN;
  if (before > 0 && Number.isFinite(expiry)) {
    const lastOn = format(new Date(expiry - before * DAY_MS), 'dd MMM yyyy');
    sentence += `, and a last one on ${lastOn}, ${plural(before, 'day')} before the envelope expires`;
  }
  return `${sentence}. No more than ${plural(config.max_reminders, 'reminder')} each, counting any you send yourself.`;
}
