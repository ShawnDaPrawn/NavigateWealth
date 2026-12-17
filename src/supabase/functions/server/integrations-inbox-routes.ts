/**
 * The product-management Inbox (design PM-Inbox): what arrived from portal
 * runs, spreadsheets, statements read by AI and policy-book uploads, read from the stored sync runs
 * (`sync-run:{id}`), and the decision on one.
 *
 *   GET  /inbox?view=waiting|accepted|rejected — arrivals, newest first, without their rows
 *   POST /inbox/:runId/reject          — set a waiting run aside without changing a policy
 *
 * Accepting uses the existing `POST /sync-runs/:runId/publish`, which refuses
 * a rejected run.
 */
import { Hono } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { requireAdmin } from './auth-mw.ts';
import { isPublishing } from './integrations-run-claim.ts';
import { syncRuns } from './repositories/integration-book-repository.ts';
import type { IntegrationSyncRow, IntegrationSyncRun } from './integrations-core-types.ts';

const app = new Hono();
const log = createModuleLogger('integrations-inbox');

/** Most arrivals one view returns; the response says when it held some back. */
const LIMIT = 50;

export type InboxState = 'waiting' | 'accepted' | 'rejected' | 'no_changes';

export interface InboxItem {
  id: string;
  providerId: string;
  providerName: string;
  categoryId: string;
  fileName: string;
  source: IntegrationSyncRun['source'];
  state: InboxState;
  createdAt: string;
  updatedAt: string;
  totalRows: number;
  /** Changes to matched policies that can still be accepted. */
  ready: number;
  /** Rows no policy could be matched to, or that failed: someone has to look. */
  toCheck: number;
  /** Changes already written to policies. */
  accepted: number;
  rejectedAt?: string;
  /** A statement's policy number as read, and the date it is at. */
  policyNumber?: string;
  statementDate?: string | null;
}

/** The rule the Review panel publishes by: a matched policy with changes, not yet decided. */
export const isReady = (row: IntegrationSyncRow) =>
  row.matchStatus === 'matched' &&
  row.diffs.length > 0 &&
  row.publishStatus !== 'published' &&
  row.publishStatus !== 'failed' &&
  row.publishStatus !== 'skipped';

const needsCheck = (row: IntegrationSyncRow) =>
  row.matchStatus !== 'matched' || row.publishStatus === 'failed';

export function inboxItem(run: IntegrationSyncRun): InboxItem {
  const rows = run.rows ?? [];
  const ready = rows.filter(isReady).length;
  const accepted = rows.filter((row) => row.publishStatus === 'published').length;
  const toCheck = rows.filter(needsCheck).length;
  // A statement nobody has decided on waits even when nothing in it is ready:
  // its policy was not found, or readings were held back for checking.
  const heldBack = run.source === 'statement' && (run.statement?.held?.length ?? 0) > 0;
  const undecidedStatement =
    run.source === 'statement' && accepted === 0 && (toCheck > 0 || heldBack);
  const state: InboxState =
    run.status === 'rejected'
      ? 'rejected'
      : (ready > 0 || undecidedStatement) && run.source !== 'portfolio_table'
        ? 'waiting'
        : accepted > 0
          ? 'accepted'
          : 'no_changes';
  return {
    id: run.id,
    providerId: run.providerId,
    providerName: run.providerName,
    categoryId: run.categoryId,
    fileName: run.fileName,
    source: run.source,
    state,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    totalRows: rows.length,
    ready,
    toCheck,
    accepted,
    ...(run.rejectedAt ? { rejectedAt: run.rejectedAt } : {}),
    ...(run.source === 'statement'
      ? {
          policyNumber: rows[0]?.policyNumber || undefined,
          statementDate: run.statement?.statementDate ?? null,
        }
      : {}),
  };
}

const isRun = (value: unknown): value is IntegrationSyncRun =>
  !!value &&
  typeof (value as IntegrationSyncRun).id === 'string' &&
  Array.isArray((value as IntegrationSyncRun).rows);

app.get('/inbox', requireAdmin, async (c) => {
  try {
    const view = c.req.query('view');
    // Every stored run is summed: the waiting count covers them all. Runs are
    // few (a portal run per product per week), so this reads the namespace.
    const items = ((await syncRuns.listAll('inbox: what arrived and waits')) as unknown[])
      .filter(isRun)
      .map(inboxItem)
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));
    const waiting = items.filter((item) => item.state === 'waiting');
    // Accepted holds every run that has had its say, a run that changed nothing included.
    const shown =
      view === 'rejected'
        ? items.filter((item) => item.state === 'rejected')
        : view === 'accepted'
          ? items.filter((item) => item.state === 'accepted' || item.state === 'no_changes')
          : waiting;
    return c.json({
      success: true,
      items: shown.slice(0, LIMIT),
      truncated: shown.length > LIMIT,
      waitingCount: waiting.length,
      // The Providers list's Inbox column.
      waitingByProvider: waiting.reduce<Record<string, number>>((counts, item) => {
        counts[item.providerId] = (counts[item.providerId] ?? 0) + 1;
        return counts;
      }, {}),
    });
  } catch (e) {
    log.error('Inbox fetch error:', e);
    return c.json({ error: 'Failed to load the inbox' }, 500);
  }
});

app.post('/inbox/:runId/reject', requireAdmin, async (c) => {
  try {
    const runId = c.req.param('runId')!;
    const run = await syncRuns.get(runId);
    if (!run) return c.json({ error: 'Sync run not found' }, 404);
    if (inboxItem(run).state !== 'waiting') {
      return c.json({ error: 'Only an arrival waiting for a decision can be rejected' }, 409);
    }
    if (isPublishing(run)) {
      return c.json({ error: 'Its changes are being accepted right now. Open it again.' }, 409);
    }
    const now = new Date().toISOString();
    const rejected: IntegrationSyncRun = {
      ...run,
      status: 'rejected',
      rejectedAt: now,
      rejectedBy: (c.get('userId') as string | undefined) ?? 'admin',
      updatedAt: now,
    };
    // Only the version read here is rejected: a publish that landed meanwhile wins.
    if (!(await syncRuns.putIf(runId, rejected, 'updatedAt', run.updatedAt))) {
      return c.json({ error: 'It changed while you were deciding. Open it again.' }, 409);
    }
    return c.json({ success: true, item: inboxItem(rejected) });
  } catch (e) {
    log.error('Inbox reject error:', e);
    return c.json({ error: `Failed to reject: ${getErrMsg(e)}` }, 500);
  }
});

export default app;
