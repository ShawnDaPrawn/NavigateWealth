/**
 * Portal automation: does a job still have a worker, and starting one.
 *
 * A worker writes to its job every few seconds while its browser is open, also
 * while it waits for a one-time PIN (the live view). When it is killed (GitHub
 * ends a run after 30 minutes) nothing writes the end, so the stored status
 * says "running" for good. The stored job is left as it is, because a worker
 * that was only slow carries on from it; the screens are told the truth.
 */
import { getErrMsg } from './shared-logger-utils.ts';
import { dispatchPortalGitHubAction } from './integrations-portal-runtime.ts';
import { portalJobs } from './repositories/portal-automation-repository.ts';
import type { PortalSyncJob } from './integrations-portal-types.ts';

const MINUTE = 60 * 1000;
/** Longer than a worker is ever silent: it waits 10 minutes for a sign-in approval. */
const SILENT_MS = 15 * MINUTE;
/** A queued job has no worker yet. GitHub starts one within minutes. */
const NOT_STARTED_MS = 60 * MINUTE;

const ENDED: PortalSyncJob['status'][] = [
  'discovery_ready',
  'dry_run_ready',
  'staged',
  'failed',
  'cancelled',
];

/** True while a worker is on the job, or one is on its way. */
export function portalJobIsUnderWay(job: PortalSyncJob): boolean {
  if (ENDED.includes(job.status)) return false;
  const silence = Date.now() - Date.parse(job.updatedAt || job.createdAt);
  return silence < (job.status === 'queued' ? NOT_STARTED_MS : SILENT_MS);
}

/** The job as the screens should show it: one that lost its worker has failed. */
export function portalJobToShow(job: PortalSyncJob): PortalSyncJob {
  if (ENDED.includes(job.status) || portalJobIsUnderWay(job)) return job;
  return job.status === 'queued'
    ? {
        ...job,
        status: 'failed',
        message: 'This run never started.',
        error: 'No worker picked it up. Start a new run.',
      }
    : {
        ...job,
        status: 'failed',
        message: 'This run stopped before it finished.',
        error: 'Its worker stopped responding. Start a new run.',
      };
}

/** Starts a worker for a job that is stored and queued, and stores how that went. */
export async function startPortalWorker(job: PortalSyncJob): Promise<PortalSyncJob> {
  const outcome = await dispatchPortalGitHubAction(job).catch((error): Partial<PortalSyncJob> => ({
    automationHost: 'manual',
    actionsDispatchError: getErrMsg(error).slice(0, 500),
    message: `Portal job queued, but GitHub Actions did not start: ${getErrMsg(error)}`.slice(
      0,
      500,
    ),
  }));
  const started = { ...job, ...outcome, updatedAt: new Date().toISOString() };
  await portalJobs.put(job.id, started);
  return started;
}
