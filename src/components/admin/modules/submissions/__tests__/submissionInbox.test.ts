import { describe, expect, it } from 'vitest';
import { inboxFigures, receivedAt, rowsFor, since } from '../submissionInbox';
import type { Submission, SubmissionTask } from '../types';

/** A Friday afternoon. The week began on Monday the 21st. */
const now = new Date(2026, 11, 25, 15, 0);
const at = (day: number, hour = 9, month = 11, year = 2026) =>
  new Date(year, month, day, hour, 5).toISOString();
const task = (status: SubmissionTask['status'], completedAt?: string): SubmissionTask => ({
  id: 't',
  status,
  completedAt,
});
const sub = (id: string, more: Partial<Submission> = {}): Submission => ({
  id,
  type: 'contact',
  status: 'new',
  sourceChannel: 'website_form',
  payload: {},
  submittedAt: at(20),
  updatedAt: at(20),
  ...more,
});
const ids = (rows: Submission[]) => rows.map(({ id }) => id);

const list = [
  sub('started', { status: 'pending', task: task('in_progress'), submittedAt: at(25) }),
  sub('waiting', { submittedAt: at(24) }),
  sub('review', { status: 'pending', task: task('awaiting_approval'), submittedAt: at(23) }),
  sub('signup', { type: 'client_signup', submittedAt: at(22) }),
  sub('untouched', { task: task('new'), submittedAt: at(21) }),
  sub('looked-at', { status: 'pending', submittedAt: at(18) }),
  sub('done', { status: 'completed', task: task('completed', at(21, 8)), submittedAt: at(17) }),
  sub('by-hand', { status: 'completed', completedAt: at(22), submittedAt: at(16) }),
  sub('noted-later', { status: 'completed', completedAt: at(18), updatedAt: at(25) }),
  sub('last-week', { status: 'completed', task: task('completed', at(20, 23)), updatedAt: at(25) }),
  sub('archived', { status: 'archived', updatedAt: at(25) }),
  sub('signed-up', { type: 'client_signup', status: 'completed', updatedAt: at(25) }),
];

describe('the views', () => {
  it('starts Open with those that need a task, newest first', () => {
    expect(ids(rowsFor(list, 'open'))).toEqual([
      'waiting',
      'looked-at',
      'started',
      'review',
      'untouched',
    ]);
  });
  it('leaves sign-ups to All', () => {
    expect(ids(rowsFor(list, 'handled'))).toEqual([
      'done',
      'by-hand',
      'noted-later',
      'last-week',
      'archived',
    ]);
    expect(rowsFor(list, 'all')).toEqual(list);
  });
});

describe('the figures', () => {
  const unsure = { client: null, unavailable: false, possible: 2 };
  it('count what nobody has started, what needs a task, what is open and what was handled', () => {
    const clients = { waiting: unsure, started: unsure, 'by-hand': unsure };
    expect(inboxFigures(list, clients, now)).toEqual({
      notStarted: 2,
      oldest: at(21),
      waiting: 2,
      unsure: 1,
      tasked: 3,
      inReview: 1,
      handled: 2,
      byHand: 1,
    });
  });
  it('go by the day it was completed, not the last change', () => {
    const only = (id: string) =>
      inboxFigures(
        list.filter((s) => s.id === id),
        {},
        now,
      ).handled;
    expect(only('last-week')).toBe(0);
    expect(only('noted-later')).toBe(0);
    expect(only('done')).toBe(1);
    expect(only('by-hand')).toBe(1);
  });
  it('do without the clients', () => {
    expect(inboxFigures(list, undefined, now).unsure).toBe(0);
    expect(inboxFigures([], undefined, now)).toMatchObject({ notStarted: 0, oldest: undefined });
  });
});

it.each([
  [at(25, 7), 'Today 07:05', 'Since today'],
  [at(24, 16), 'Yesterday 16:05', 'Since yesterday'],
  [at(21), '21 Dec, 09:05', 'Since Monday'],
  [at(18), '18 Dec, 09:05', 'Since 18 Dec'],
  [at(18, 9, 11, 2025), '18 Dec 2025', 'Since 18 Dec 2025'],
  ['unknown', 'unknown', ''],
])('says when %s was', (date, received, oldest) => {
  expect(receivedAt(date, now)).toBe(received);
  expect(since(date, now)).toBe(oldest);
});
