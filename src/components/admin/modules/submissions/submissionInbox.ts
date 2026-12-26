/** Which submissions are still open, and the figures over the inbox. */
import { format, isSameDay, isSameYear, isValid, parseISO, startOfWeek, subDays } from 'date-fns';
import { columnOf } from '../tasks/shell';
import type { InboxClients, Submission } from './types';

export const SHOWS = ['open', 'handled', 'all'] as const;
export type Show = (typeof SHOWS)[number];

/** A sign-up is handled in Applications, so it is in All and in no figure. */
export const isSignUp = ({ type }: Submission) => type === 'client_signup';
export const isOpen = (submission: Submission) =>
  !isSignUp(submission) && (submission.status === 'new' || submission.status === 'pending');

/** The rows of one view. Open starts with those that still need a task. */
export function rowsFor(newestFirst: Submission[], show: Show): Submission[] {
  if (show === 'all') return newestFirst;
  if (show === 'handled') return newestFirst.filter((s) => !isSignUp(s) && !isOpen(s));
  const open = newestFirst.filter(isOpen);
  return [...open.filter(({ task }) => !task), ...open.filter(({ task }) => task)];
}

export function inboxFigures(
  newestFirst: Submission[],
  clients: InboxClients | undefined,
  now = new Date(),
) {
  const open = newestFirst.filter(isOpen);
  const notStarted = open.filter(({ status }) => status === 'new');
  const waiting = open.filter(({ task }) => !task);
  const tasked = open.filter(({ task }) => task);
  const monday = startOfWeek(now, { weekStartsOn: 1 });
  const handled = newestFirst.filter(
    (s) =>
      !isSignUp(s) &&
      s.status === 'completed' &&
      parseISO((s.task ?? s).completedAt ?? '') >= monday,
  );
  return {
    notStarted: notStarted.length,
    oldest: notStarted.at(-1)?.submittedAt,
    waiting: waiting.length,
    unsure: waiting.filter(({ id }) => clients?.[id]?.possible).length,
    tasked: tasked.length,
    inReview: tasked.filter(({ task }) => columnOf(task!.status) === 'review').length,
    handled: handled.length,
    byHand: handled.filter(({ task }) => !task).length,
  };
}

/** "Today 07:52", "Yesterday 16:40", "18 Dec, 09:05". */
export function receivedAt(at: string, now = new Date()): string {
  const date = parseISO(at);
  if (!isValid(date)) return at;
  if (isSameDay(date, now)) return format(date, "'Today' HH:mm");
  if (isSameDay(date, subDays(now, 1))) return format(date, "'Yesterday' HH:mm");
  return format(date, isSameYear(date, now) ? 'd MMM, HH:mm' : 'd MMM yyyy');
}

/** The same in full, for its own page: "18 Dec 2026 at 09:05". */
export function receivedOn(at: string): string {
  const date = parseISO(at);
  return isValid(date) ? format(date, "d MMM yyyy 'at' HH:mm") : at;
}

/** How long the oldest has waited: "Since Friday". */
export function since(at: string, now = new Date()): string {
  const date = parseISO(at);
  if (!isValid(date)) return '';
  if (isSameDay(date, now)) return 'Since today';
  if (isSameDay(date, subDays(now, 1))) return 'Since yesterday';
  if (date > subDays(now, 6)) return format(date, "'Since' EEEE");
  return format(date, isSameYear(date, now) ? "'Since' d MMM" : "'Since' d MMM yyyy");
}
