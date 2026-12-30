/**
 * The release register: which builds exist, and in what order.
 *
 * Every browser report names the build it came from (the commit Vercel built,
 * `VITE_NW_BUILD_ID`). Knowing the order of builds is what lets a resolved
 * issue stay resolved when a tab still running the old build hits the bug
 * again: only a sighting in the release the fix is in, or a later one, reopens
 * it. See `hasQualityIssueRecurredAfterResolution`.
 *
 * WHO MAY REGISTER A RELEASE. A release is registered the first time a TRUSTED
 * source names it: the CI feed (its commit on main) or a signed-in user's
 * report. A signed-out report never registers one, because anyone can post to
 * that route, and a made-up "newest release" would pin every later resolution
 * to a build that does not exist. A release nobody trusted has named yet is
 * simply unknown: its sightings are counted, and they start to matter the
 * moment it is registered, because the rule is evaluated on read.
 *
 * THE ORDER IS THE ORDER OF THE COMMITS, not of the reports. Each release is
 * stored with the time its commit was made, which the build and the CI feed
 * both read from git for the same commit. Ordering by when a release was
 * first REPORTED would be wrong in the case this exists for: a tab left open
 * on an old build can be the first to report after a quiet week, and would
 * then look like the newest release. A claimed time in the future is not
 * believed; the release is filed at the time it was named instead.
 *
 * Only the newest 60 releases are kept. An older one that reports again is
 * older than all of them, so it is not let back in, and its sightings stay
 * what they were: sightings in a build nobody can place, which cannot reopen
 * an issue whose fix release is known.
 *
 * One small row (`quality_issues:releases`), read with the rest of the Issues
 * state. Writes are rare (once per deploy), so the read-modify-write here is
 * not the hot path the per-issue rows were.
 */

import { createKvRepository } from './repositories/kv-repository.ts';
import type {
  QualityIssue,
  QualityIssueWorkflowState,
} from '../../../shared/quality/qualityIssues.ts';

/** release → when its commit was made (ISO). */
export type ReleaseRegister = Record<string, string>;

const REGISTER_ID = 'releases';
const MAX_REGISTERED_RELEASES = 60;

const registerRepo = createKvRepository<ReleaseRegister>('quality_issues:');

/** A commit id, short or full. `local` and anything else is not a release. */
const RELEASE_PATTERN = /^[0-9a-f]{7,40}$/;

export function normalizeRelease(value: unknown): string {
  const release = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return RELEASE_PATTERN.test(release) ? release : '';
}

function cleanRegister(raw: unknown): ReleaseRegister {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const register: ReleaseRegister = {};
  for (const [release, registeredAt] of Object.entries(raw as Record<string, unknown>)) {
    if (
      RELEASE_PATTERN.test(release) &&
      typeof registeredAt === 'string' &&
      Number.isFinite(new Date(registeredAt).getTime())
    ) {
      register[release] = registeredAt;
    }
  }
  return register;
}

/** A read that fails throws: `registerRelease` writes the register back whole. */
export async function loadReleaseRegister(): Promise<ReleaseRegister> {
  return cleanRegister(await registerRepo.get(REGISTER_ID));
}

/** Releases this isolate already knows are registered, to skip the read. */
const knownReleases = new Set<string>();

/** A claimed commit time is believed unless it is missing, malformed or ahead of the clock. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

function releaseTime(claimed: unknown, now: number): string {
  const time = typeof claimed === 'string' ? Date.parse(claimed) : Number.NaN;
  return new Date(
    Number.isFinite(time) && time <= now + FUTURE_TOLERANCE_MS ? time : now,
  ).toISOString();
}

/**
 * Register a release named by a trusted source, at the time its commit was
 * made. Never throws: a report must not fail because the register could not
 * be written.
 */
export async function registerRelease(
  value: unknown,
  committedAt?: unknown,
  now = Date.now(),
): Promise<void> {
  const release = normalizeRelease(value);
  if (!release || knownReleases.has(release)) return;
  try {
    const register = await loadReleaseRegister();
    if (!register[release]) {
      const kept = Object.entries({ ...register, [release]: releaseTime(committedAt, now) })
        .sort((a, b) => b[1].localeCompare(a[1]))
        .slice(0, MAX_REGISTERED_RELEASES);
      // Older than everything kept: not a release this register can place.
      if (kept.some(([name]) => name === release)) {
        await registerRepo.put(REGISTER_ID, Object.fromEntries(kept));
      }
    }
    knownReleases.add(release);
  } catch {
    // The next trusted report tries again.
  }
}

/** Test seam: forget what this isolate has registered. */
export function __resetReleaseRegisterForTests(): void {
  knownReleases.clear();
}

/** The newest release by commit time, or undefined when there is none. */
export function newestRelease(
  register: ReleaseRegister,
): { release: string; registeredAt: string } | undefined {
  let newest: { release: string; registeredAt: string } | undefined;
  for (const [release, registeredAt] of Object.entries(register)) {
    if (!newest || registeredAt > newest.registeredAt) newest = { release, registeredAt };
  }
  return newest;
}

/** Say when each release an issue was seen in was registered. */
export function withRegisteredReleases(
  issue: QualityIssue,
  register: ReleaseRegister,
): QualityIssue {
  if (!issue.releases || issue.releases.length === 0) return issue;
  return {
    ...issue,
    releases: issue.releases.map((sighting) => ({
      ...sighting,
      registeredAt: register[sighting.release],
    })),
  };
}

/**
 * Work out, for a resolved issue, which release its fix is in.
 *
 *   - "fixed in the next release": the first release registered after it was
 *     resolved. Until there is one, the issue is waiting and cannot reopen.
 *   - resolved on the screen: the route stored the newest release at the time.
 *   - resolved some other way (the nightly routine writes the workflow row
 *     itself): the newest release registered by then.
 *
 * A resolution older than the register gets no answer, and the caller falls
 * back to "seen after resolved".
 */
export function withFixRelease(
  workflow: QualityIssueWorkflowState,
  register: ReleaseRegister,
): QualityIssueWorkflowState {
  if (workflow.status !== 'resolved' || !workflow.resolvedAt) return workflow;
  const registered = Object.values(register);

  if (workflow.resolvedInNextRelease) {
    const next = registered.filter((at) => at > workflow.resolvedAt!).sort()[0];
    return next
      ? { ...workflow, fixRegisteredAt: next, awaitingNextRelease: undefined }
      : { ...workflow, fixRegisteredAt: undefined, awaitingNextRelease: true };
  }

  if (workflow.fixRegisteredAt) return workflow;
  const current = registered
    .filter((at) => at <= workflow.resolvedAt!)
    .sort()
    .pop();
  return current ? { ...workflow, fixRegisteredAt: current } : workflow;
}

export function withFixReleases(
  workflowState: Record<string, QualityIssueWorkflowState>,
  register: ReleaseRegister,
): Record<string, QualityIssueWorkflowState> {
  if (Object.keys(register).length === 0) return workflowState;
  const next: Record<string, QualityIssueWorkflowState> = {};
  for (const [fingerprint, workflow] of Object.entries(workflowState)) {
    next[fingerprint] = withFixRelease(workflow, register);
  }
  return next;
}
