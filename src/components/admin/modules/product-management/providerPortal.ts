/**
 * What a provider's page says about its portal agent (design PM-Provider,
 * "Portal agent"): whether the agent can sign in, which products it reads and
 * how its runs start, and how the last run went.
 *
 * Sign-in comes from the Connections summary (`GET integrations/portal-connections`,
 * one entry per provider that has a portal). The last run comes from each
 * product's job history (`GET integrations/portal-jobs/history`), because a
 * run that only proved the sign-in reads no policies and is not "the last
 * run", yet it moves the latest-job pointer (`GET integrations/portal-jobs/latest`)
 * off the run before it. The latest job is still read, to follow a run in
 * flight. No run is scheduled yet (the worker is started by hand), so the
 * card says so.
 */
import {
  describeConnection,
  connectionDetailLine,
} from './integrations/connections/connectionPresentation';
import { isActivePortalJob } from './integrations/portal-automation/portalHelpers';
import { arrivedText, type ProviderProductRow } from './providerPage';
import type { PortalJobHistoryEntry, PortalProviderConnection, PortalSyncJob } from './types';

/** What the card reads of a job: a history entry or the latest job. */
export type RunRecord = Pick<
  PortalJobHistoryEntry,
  | 'status'
  | 'createdAt'
  | 'updatedAt'
  | 'completedAt'
  | 'error'
  | 'queueSummary'
  | 'extractedRows'
  | 'connectionTest'
>;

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

/** The provider's sign-in is being tested: the card reads the connection again until it ends. */
export function signInBeingTested(
  connections: PortalProviderConnection[] | undefined,
  providerId: string,
): boolean {
  return !!connections?.some(
    (entry) => entry.providerId === providerId && entry.state === 'testing',
  );
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "A", "A and B", "A, B and C". */
export function listText(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function jobTime(job: RunRecord): number {
  const time = new Date(job.completedAt ?? job.updatedAt ?? job.createdAt).getTime();
  return Number.isNaN(time) ? 0 : time;
}

/** The most recent job that read policies; sign-in tests are left out. */
export function latestRun<T extends RunRecord>(jobs: Array<T | null | undefined>): T | null {
  return jobs
    .filter((job): job is T => !!job && !job.connectionTest)
    .reduce<T | null>(
      (latest, job) => (!latest || jobTime(job) > jobTime(latest) ? job : latest),
      null,
    );
}

/** "38 policies read, 3 could not be read", "Running now" or why it failed. */
export function runDetail(job: RunRecord): string {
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
  history = [],
  now = new Date(),
}: {
  connection: PortalProviderConnection;
  rows: ProviderProductRow[];
  /** The latest job of each product, where known: what is running now. */
  jobs: Array<PortalSyncJob | null | undefined>;
  /** Each product's recent jobs, where known: where the last run is found. */
  history?: Array<RunRecord[] | null | undefined>;
  now?: Date;
}): PortalAgentView {
  const presentation = describeConnection(connection.state);
  const portalRows = rows.filter((row) => row.source === 'portal');
  const products =
    portalRows.length === rows.length && rows.length > 1
      ? `all ${rows.length} products`
      : listText(portalRows.map((row) => row.label));
  const run = latestRun([...history.flatMap((entries) => entries ?? []), ...jobs]);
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
