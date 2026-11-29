/**
 * Wording for the nightly job and the screening history: what the last run did
 * and when everyone was last screened against each list.
 */
import type {
  NightlyHeartbeat,
  RescreenRun,
  StoredList,
} from '../../../../../../shared/compliance';
import { plural } from '../../format';
import { count } from './listHelpers';

/** 23:30 UTC, the time the schedule runs, as South Africa reads it. */
export const NIGHTLY_TIME = '01:30 South African time';

/** One plain line per thing the last nightly run did. */
export function nightlyLines(heartbeat: NightlyHeartbeat): string[] {
  const { reviewDrafts, rescreen, staleLists, digest } = heartbeat.summary;
  const lines: string[] = [];
  lines.push(
    reviewDrafts.created
      ? `${plural(reviewDrafts.created, 'review draft')} started: ${reviewDrafts.numbers.join(', ')}.`
      : reviewDrafts.note || 'No reviews were due.',
  );
  if (rescreen.note) lines.push(rescreen.note);
  else if (rescreen.screened || rescreen.completed.length) {
    lines.push(
      `${plural(rescreen.screened, 'person', 'people')} screened again, ${plural(rescreen.alerts, 'possible match', 'possible matches')} raised.`,
    );
  } else if (!rescreen.remaining.length) {
    lines.push('No list had changed, so nobody was screened again.');
  }
  for (const part of rescreen.remaining) {
    lines.push(
      `Screening against ${part.listName} is part-way: ${count(part.screened)} of ${count(part.total)} people. It carries on by itself.`,
    );
  }
  for (const list of staleLists) {
    lines.push(
      list.state === 'empty'
        ? `${list.name} has never been uploaded.`
        : `${list.name} is ${list.days} days old.`,
    );
  }
  lines.push(
    digest.sent
      ? `Digest emailed to ${plural(digest.recipients, 'person', 'people')}.`
      : digest.note || 'No digest was sent.',
  );
  return lines;
}

export interface ListScreening {
  /** The last pass that reached everyone, against the list's current version. */
  current: RescreenRun | null;
  /** A pass against the current version that is still going. */
  running: RescreenRun | null;
  /** The last complete pass against an earlier version. */
  earlier: RescreenRun | null;
}

/** Where one list stands. `runs` is newest first, as the server returns it. */
export function listScreening(list: StoredList, runs: RescreenRun[]): ListScreening {
  const mine = runs.filter((r) => r.listId === list.id);
  const sameVersion = mine.filter((r) => r.versionKey === list.versionKey);
  const current = sameVersion.find((r) => r.status === 'completed') ?? null;
  return {
    current,
    running: current ? null : (sameVersion.find((r) => r.status === 'running') ?? null),
    earlier: current
      ? null
      : (mine.find((r) => r.status === 'completed' && r.versionKey !== list.versionKey) ?? null),
  };
}

/** "Scheduled", or the staff member who started the run. */
export function startedBy(run: RescreenRun): string {
  return run.trigger === 'scheduled' ? 'Scheduled' : run.startedBy || 'A staff member';
}
