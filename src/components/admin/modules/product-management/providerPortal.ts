/**
 * What a provider's page says about its portal agent (design PM-Provider,
 * "Portal agent"): whether the agent can sign in, which products it reads and
 * how its runs start, and how the last run went.
 *
 * Sign-in comes from the Connections summary (`GET integrations/portal-connections`,
 * one entry per provider that has a portal), the last run from the latest job
 * per product (`GET integrations/portal-jobs/latest`). A run that only proved
 * the sign-in reads no policies, so it is not "the last run". No run is
 * scheduled yet (the worker is started by hand), so the card says so.
 */
import {
  describeConnection,
  connectionDetailLine,
} from './integrations/connections/connectionPresentation';
import { isActivePortalJob } from './integrations/portal-automation/portalHelpers';
import { arrivedText, type ProviderProductRow } from './providerPage';
import type { PortalProviderConnection, PortalSyncJob } from './types';

const PILL: Record<ReturnType<typeof describeConnection>['tone'], string> = {
  good: 'ok',
  bad: 'bad',
  warn: 'warn',
  busy: 'info',
  neutral: '',
};

export interface PortalAgentView {
  /** The sign-in's state, for the pill: label and its ds-pill tone. */
  status: { label: string; tone: string };
  /** One sentence on the sign-in. */
  signIn: string;
  /** How runs start and which products they read. */
  runs: string;
  /** The last run that read policies, or null when there has been none. */
  lastRun: { when: string; detail: string; failed: boolean } | null;
  /** "Change sign-in" once an address and details are stored, else "Set up sign-in". */
  signInAction: string;
  /** A run is in flight; the card offers to follow it rather than start another. */
  running: boolean;
  /** A run can be started: the sign-in works and no run is in flight. */
  canRun: boolean;
  /** The product the run button opens the agent on: the running one, else the first it reads. */
  runCategoryId: string;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "A", "A and B", "A, B and C". */
export function listText(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function jobTime(job: PortalSyncJob): number {
  const time = new Date(job.completedAt ?? job.updatedAt ?? job.createdAt).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/** The most recent job that read policies; sign-in tests are left out. */
export function latestRun(jobs: Array<PortalSyncJob | null | undefined>): PortalSyncJob | null {
  return jobs
    .filter((job): job is PortalSyncJob => !!job && !job.connectionTest)
    .reduce<PortalSyncJob | null>(
      (latest, job) => (!latest || jobTime(job) > jobTime(latest) ? job : latest),
      null,
    );
}

/** "38 policies read, 3 could not be read", "Running now" or why it failed. */
export function runDetail(job: PortalSyncJob): string {
  if (isActivePortalJob(job)) return 'Running now';
  if (job.status === 'failed') return job.error ? `Failed: ${job.error}` : 'Failed';
  if (job.status === 'cancelled') return 'Stopped before it finished';
  const parts: string[] = [];
  const summary = job.queueSummary;
  const read = job.extractedRows ?? summary?.completed;
  if (typeof read === 'number') parts.push(`${plural(read, 'policy', 'policies')} read`);
  if (summary?.failed) parts.push(`${summary.failed} could not be read`);
  return parts.length ? parts.join(', ') : 'Finished';
}

export function portalAgentView({
  connection,
  rows,
  jobs,
  now = new Date(),
}: {
  connection: PortalProviderConnection;
  rows: ProviderProductRow[];
  /** The latest job of each product, where known. */
  jobs: Array<PortalSyncJob | null | undefined>;
  now?: Date;
}): PortalAgentView {
  const presentation = describeConnection(connection.state);
  const portalRows = rows.filter((row) => row.source === 'portal');
  const products =
    portalRows.length === rows.length && rows.length > 1
      ? `all ${rows.length} products`
      : listText(portalRows.map((row) => row.label));
  const run = latestRun(jobs);
  const active = jobs.find((job): job is PortalSyncJob => !!job && isActivePortalJob(job));
  return {
    status: { label: presentation.label, tone: PILL[presentation.tone] },
    // Dated like the rest of the page, not in the browser's own date format.
    signIn:
      connection.state === 'connected' && connection.lastCheckedAt
        ? `Last signed in successfully: ${arrivedText(connection.lastCheckedAt, now)}.`
        : connectionDetailLine(connection),
    runs: portalRows.length
      ? `Started by hand, for ${products}. No schedule is set up yet.`
      : 'Started by hand. No product takes its data from the portal yet.',
    lastRun: run
      ? {
          when: arrivedText(run.completedAt ?? run.updatedAt ?? run.createdAt, now),
          detail: runDetail(run),
          failed: run.status === 'failed',
        }
      : null,
    signInAction:
      connection.state === 'no_login_url' || connection.state === 'no_credentials'
        ? 'Set up sign-in'
        : 'Change sign-in',
    running: !!active,
    canRun: connection.state === 'connected' && !active,
    runCategoryId: active?.categoryId ?? portalRows[0]?.categoryId ?? connection.categoryId,
  };
}
