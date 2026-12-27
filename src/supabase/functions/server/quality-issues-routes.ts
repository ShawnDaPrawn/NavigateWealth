import { Hono } from 'npm:hono';
import type { Context } from 'npm:hono';
import * as kv from './kv_store.tsx';
import { requireAdmin, requireAuth } from './auth-mw.ts';
import { asyncHandler } from './error.middleware.ts';
import { createModuleLogger } from './stderr-logger.ts';
import {
  type QualityIssueAutomationRun,
  type QualityIssue,
} from '../../../shared/quality/qualityIssues.ts';
import { createKvRepository } from './repositories/kv-repository.ts';
import {
  RUNTIME_CLIENT_PUBLIC_IP_LIMIT_PER_HOUR,
  checkIpOnlyRateLimit,
} from './public-form-rate-limit.ts';
import { buildRuntimeClientIssue, trimRuntimeIssues } from './quality-issues-runtime-client.ts';
import {
  isAutomatedUserAgent,
  isLocalOriginHref,
} from '../../../shared/quality/automatedUserAgent.ts';
import { runtimeReportNoise } from '../../../shared/quality/runtimeNoise.ts';

import {
  ISSUE_WORKFLOW_KEY,
  LATEST_SNAPSHOT_KEY,
  MAX_PUBLIC_RUNTIME_ISSUES,
  MAX_RUNTIME_ISSUES,
  MAX_SECURITY_FEED_ISSUES,
  RUNTIME_CLIENT_ISSUES_KEY,
  RUNTIME_CLIENT_PUBLIC_KEY_PREFIX,
  RUNTIME_CLIENT_USER_KEY_PREFIX,
  SECURITY_FEED_ISSUES_KEY,
  normalizeSecurityFeed,
  normalizeSnapshot,
  normalizeWorkflowMap,
  normalizeWorkflowUpdate,
} from './quality-issues-normalize.ts';
import { mergeWorkflowState, settleLinkedIssueTask } from './quality-issues-automation.ts';
import { buildCurrentSnapshot, runAutomationOnCurrentState } from './quality-issues-state.ts';
import { scheduleQualityIssueEvent } from './quality-issue-events.ts';
import {
  addInboundFilter,
  dropIfFiltered,
  listInboundFilters,
  removeInboundFilter,
} from './quality-issue-filters.ts';
import { cleanInboundFilterInput } from '../../../shared/quality/inboundFilters.ts';
import { eventSearchTerms } from '../../../shared/quality/issueEventSearch.ts';
import { canMergeIssue } from '../../../shared/quality/issueMerges.ts';
import { loadIssueMerges, mergeIssue, unmergeIssue } from './quality-issue-merges.ts';
import { UUID_REGEX } from './shared-validation-utils.ts';
import { verifySourceMapGrant } from './quality-issue-sourcemaps.ts';
import {
  cleanEventCursor,
  cleanFingerprint,
  listIssueEvents,
  searchIssueEvents,
  loadIssueInsights,
  loadIssueOverview,
} from './quality-issue-insights.ts';
import { loadReleaseRegister, newestRelease, registerRelease } from './quality-issues-releases.ts';
import { constantTimeEqual } from './crypto-utils.ts';
import { stripBearerPrefix } from './bearer-token.ts';

const app = new Hono();
const log = createModuleLogger('quality-issues');

/** Signed-out browser reports: one row per fingerprint, see the route below. */
const publicRuntimeRepo = createKvRepository<QualityIssue>(RUNTIME_CLIENT_PUBLIC_KEY_PREFIX);
/** Signed-in browser reports: one row per fingerprint too (A17). */
const userRuntimeRepo = createKvRepository<QualityIssue>(RUNTIME_CLIENT_USER_KEY_PREFIX);

function hasValidIngestToken(c: Context): boolean {
  const expectedToken = Deno.env.get('QUALITY_ISSUES_INGEST_TOKEN');
  if (!expectedToken) {
    return false;
  }

  const bearerToken = stripBearerPrefix(c.req.header('Authorization'))?.trim();
  const headerToken = c.req.header('X-Quality-Ingest-Token')?.trim();
  // Constant-time, like every other shared-secret check here (M-1).
  return (
    (!!bearerToken && constantTimeEqual(bearerToken, expectedToken)) ||
    (!!headerToken && constantTimeEqual(headerToken, expectedToken))
  );
}

app.get(
  '/',
  requireAdmin,
  asyncHandler(async (c) => {
    const current = await buildCurrentSnapshot();

    return c.json({
      success: true,
      snapshot: current.snapshot,
    });
  }),
);

/**
 * Recent activity per issue, for the list: events in the last day and
 * fortnight, a 14-day series and the line of code the newest event points at.
 * Separate from the snapshot so a slow or failed count never holds the list.
 */
app.get(
  '/overview',
  requireAdmin,
  asyncHandler(async (c) => {
    return c.json({ success: true, overview: await loadIssueOverview() });
  }),
);

/** Totals, series and breakdowns for one issue, for its page. */
app.get(
  '/insights',
  requireAdmin,
  asyncHandler(async (c) => {
    const fingerprint = cleanFingerprint(c.req.query('fingerprint'));
    if (!fingerprint) {
      return c.json({ success: false, error: 'A valid issue fingerprint is required' }, 400);
    }
    return c.json({ success: true, insights: await loadIssueInsights(fingerprint) });
  }),
);

/**
 * Which issues have an event that contains every word of the search. A POST,
 * so what was typed (it can be a user id) stays out of the address and the
 * request log. `terms` says what was searched for after the short words were
 * left out; `truncated` says more issues matched than are named.
 */
app.post(
  '/events/search',
  requireAdmin,
  asyncHandler(async (c) => {
    const body = (await c.req.json().catch(() => null)) as { query?: unknown } | null;
    const terms = eventSearchTerms(body?.query);
    return c.json({ success: true, terms, ...(await searchIssueEvents(terms)) });
  }),
);

/**
 * One page of an issue's events, newest first. `before` is the `nextBefore`
 * of the page already shown.
 */
app.get(
  '/events',
  requireAdmin,
  asyncHandler(async (c) => {
    const fingerprint = cleanFingerprint(c.req.query('fingerprint'));
    if (!fingerprint) {
      return c.json({ success: false, error: 'A valid issue fingerprint is required' }, 400);
    }
    const page = await listIssueEvents(fingerprint, cleanEventCursor(c.req.query('before')));
    return c.json({ success: true, ...page });
  }),
);

app.post(
  '/automation/run',
  requireAdmin,
  asyncHandler(async (c) => {
    const user = c.get('user') as { id?: string; email?: string } | undefined;
    const actorLabel = user?.email || user?.id || 'admin';
    const result = await runAutomationOnCurrentState(actorLabel);

    log.info('Quality issue automation completed', {
      activeAlerts: result.automation.activeAlerts,
      criticalAlerts: result.automation.criticalAlerts,
      tasksCreated: result.automation.tasksCreated,
      actor: actorLabel,
    });

    return c.json({
      success: true,
      automation: result.automation,
      snapshot: result.snapshot,
    });
  }),
);

app.post(
  '/ingest-ci-report',
  asyncHandler(async (c) => {
    if (!hasValidIngestToken(c)) {
      return c.json({ success: false, error: 'Unauthorized quality issue ingest request' }, 401);
    }

    const body = await c.req.json();
    const snapshot = normalizeSnapshot(body);
    await kv.set(LATEST_SNAPSHOT_KEY, snapshot);
    // The feed is trusted and names the commit it checked. On main that is the
    // commit Vercel is building, so it joins the release register.
    if (snapshot.branch === 'main') {
      await registerRelease(snapshot.commitSha, snapshot.committedAt);
    }
    let automation: QualityIssueAutomationRun | undefined;

    try {
      automation = (await runAutomationOnCurrentState('quality-feed')).automation;
    } catch (error) {
      log.error('Quality issue automation failed after CI ingest', error as Error);
    }

    log.info('Quality issue snapshot ingested', {
      total: snapshot.summary.total,
      errors: snapshot.summary.errors,
      warnings: snapshot.summary.warnings,
      runId: snapshot.runId,
      automationAlerts: automation?.activeAlerts,
    });

    return c.json({ success: true, snapshot, automation });
  }),
);

app.post(
  '/ingest-security-report',
  asyncHandler(async (c) => {
    if (!hasValidIngestToken(c)) {
      return c.json({ success: false, error: 'Unauthorized security issue ingest request' }, 401);
    }

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const issues = normalizeSecurityFeed(body)
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
      .slice(0, MAX_SECURITY_FEED_ISSUES);

    await kv.set(SECURITY_FEED_ISSUES_KEY, issues);
    let automation: QualityIssueAutomationRun | undefined;

    try {
      automation = (await runAutomationOnCurrentState('quality-feed')).automation;
    } catch (error) {
      log.error('Quality issue automation failed after security ingest', error as Error);
    }

    log.info('Security issue feed ingested', {
      total: issues.length,
      detectedBy: typeof body.detectedBy === 'string' ? body.detectedBy : body.tool,
      automationAlerts: automation?.activeAlerts,
    });

    return c.json({ success: true, issues, automation });
  }),
);

app.patch(
  '/workflow',
  requireAdmin,
  asyncHandler(async (c) => {
    const update = normalizeWorkflowUpdate(await c.req.json().catch(() => null));
    if (!update) {
      return c.json({ success: false, error: 'A valid issue fingerprint is required' }, 400);
    }

    const currentWorkflowState = normalizeWorkflowMap(await kv.get(ISSUE_WORKFLOW_KEY));
    const user = c.get('user') as { id?: string; email?: string } | undefined;
    const actorLabel = user?.email || user?.id || 'admin';
    // Resolving pins the newest release as the one the fix is in.
    const currentRelease =
      update.status === 'resolved' ? newestRelease(await loadReleaseRegister()) : undefined;
    const workflow = mergeWorkflowState(
      currentWorkflowState[update.fingerprint],
      update,
      actorLabel,
      currentRelease,
    );

    currentWorkflowState[update.fingerprint] = workflow;
    await kv.set(ISSUE_WORKFLOW_KEY, currentWorkflowState);

    // A resolved issue no longer needs its to-do. Best effort: the next
    // automation run settles anything this misses.
    if (workflow.status === 'resolved' && workflow.linkedTaskId) {
      try {
        await settleLinkedIssueTask(workflow.linkedTaskId);
      } catch (error) {
        log.error('Could not archive the to-do of a resolved issue', error as Error);
      }
    }

    log.info('Quality issue workflow updated', {
      fingerprint: update.fingerprint,
      status: workflow.status,
      ownerName: workflow.ownerName,
      linkedTaskId: workflow.linkedTaskId,
      actor: actorLabel,
    });

    return c.json({ success: true, workflow });
  }),
);

/**
 * Merge one issue into another: the same fault, filed twice because it was
 * worded two ways. Both must be errors caught while the app runs and both
 * must be on the list now, so a merge cannot point at something the admin
 * cannot see. Nothing is rewritten (quality-issue-merges.ts); the list folds
 * the two when it is read.
 */
app.post(
  '/merges',
  requireAdmin,
  asyncHandler(async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      from?: unknown;
      into?: unknown;
    } | null;
    const from = cleanFingerprint(body?.from);
    const into = cleanFingerprint(body?.into);
    if (!from || !into || from === into) {
      return c.json({ success: false, error: 'Choose two different issues to merge.' }, 400);
    }

    const { snapshot, workflowState } = await buildCurrentSnapshot();
    const listed = new Map(snapshot.issues.map((issue) => [issue.fingerprint, issue]));
    const source = listed.get(from);
    const target = listed.get(into);
    if (!source || !target) {
      return c.json(
        { success: false, error: 'One of those issues is no longer on the list.' },
        404,
      );
    }
    if (!canMergeIssue(source) || !canMergeIssue(target)) {
      return c.json(
        { success: false, error: 'Only errors caught while the app runs can be merged.' },
        400,
      );
    }

    const user = c.get('user') as { id?: string } | undefined;
    const result = await mergeIssue(from, into, user?.id);
    if (!result.ok) {
      return c.json(
        {
          success: false,
          error:
            result.reason === 'full'
              ? 'That issue already has as many issues merged into it as it can hold.'
              : 'Those two are already one issue.',
        },
        result.reason === 'full' ? 409 : 400,
      );
    }

    // The merged issue is now tracked under the other one, so its own to-do
    // has nothing left to track. Best effort, as when an issue is resolved.
    const linkedTaskId = workflowState[from]?.linkedTaskId;
    if (linkedTaskId) {
      try {
        await settleLinkedIssueTask(linkedTaskId);
      } catch (error) {
        log.error('Could not archive the to-do of a merged issue', error as Error);
      }
    }

    log.info('Quality issues merged', { from, into: result.primary, moved: result.merged.length });
    return c.json({ success: true, primary: result.primary, merged: result.merged });
  }),
);

/** Undo a merge: the issue stands as itself again, with everything reported since. */
app.post(
  '/merges/remove',
  requireAdmin,
  asyncHandler(async (c) => {
    const body = (await c.req.json().catch(() => null)) as { fingerprint?: unknown } | null;
    const fingerprint = cleanFingerprint(body?.fingerprint);
    if (!fingerprint) {
      return c.json({ success: false, error: 'A valid issue fingerprint is required' }, 400);
    }
    const merges = await loadIssueMerges();
    if (!merges[fingerprint]) {
      return c.json({ success: false, error: 'That issue is not merged into another.' }, 404);
    }
    await unmergeIssue(fingerprint);
    log.info('Quality issue unmerged', { fingerprint, from: merges[fingerprint] });
    return c.json({ success: true });
  }),
);

/**
 * Inbound filters: rules that drop matching browser reports before they are
 * stored (quality-issue-filters.ts). Admins only.
 */
app.get(
  '/filters',
  requireAdmin,
  asyncHandler(async (c) => {
    return c.json({ success: true, filters: await listInboundFilters() });
  }),
);

app.post(
  '/filters',
  requireAdmin,
  asyncHandler(async (c) => {
    const input = cleanInboundFilterInput(await c.req.json().catch(() => null));
    if (!input) {
      return c.json(
        { success: false, error: 'A filter needs a field and 4 to 200 characters to look for.' },
        400,
      );
    }
    const user = c.get('user') as { id?: string } | undefined;
    const result = await addInboundFilter(input, user?.id);
    if (!result.ok) {
      return c.json(
        {
          success: false,
          error:
            result.reason === 'duplicate'
              ? 'That filter already exists.'
              : 'There are already as many filters as the list holds. Remove one first.',
        },
        409,
      );
    }
    return c.json({ success: true, filter: result.filter });
  }),
);

app.delete(
  '/filters/:id',
  requireAdmin,
  asyncHandler(async (c) => {
    const id = c.req.param('id') ?? '';
    if (!UUID_REGEX.test(id)) return c.json({ success: false, error: 'Unknown filter.' }, 400);
    await removeInboundFilter(id);
    return c.json({ success: true });
  }),
);

app.post(
  '/runtime-client',
  requireAuth,
  asyncHandler(async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const user = c.get('user') as { id?: string; email?: string } | undefined;

    // Stale chunks, injected scripts and network failures nobody confirmed:
    // the reporter no longer sends these, and a bundle cached before it
    // learned not to must not reopen what was closed. See runtimeNoise.ts.
    const noise = runtimeReportNoise(body);
    if (noise) return c.json({ success: true, dropped: noise });
    // What this practice has chosen not to hear about (the Filters page).
    if (await dropIfFiltered(body)) return c.json({ success: true, dropped: 'filter' });

    const reporter = { userId: user?.id, userEmail: user?.email, anonymous: false };
    // Look the fingerprint up first, then build against that one row. A
    // fingerprint with no row yet may still have a count in the shared array
    // these issues used to live in; carry it over.
    const probe = buildRuntimeClientIssue(body, reporter, () => undefined);
    const stored = (await userRuntimeRepo.get(probe.fingerprint)) ?? undefined;
    const existing = stored ?? (await findLegacyRuntimeIssue(probe.fingerprint));
    const {
      issue: nextIssue,
      event,
      release,
    } = buildRuntimeClientIssue(body, reporter, () => existing);
    await userRuntimeRepo.put(probe.fingerprint, nextIssue);
    if (!stored) await trimRuntimeRows(userRuntimeRepo, MAX_RUNTIME_ISSUES);

    // A signed-in report is trusted to say which build is out there, and when
    // that build's commit was made.
    await registerRelease(release, body.releasedAt);
    await scheduleQualityIssueEvent(event);

    log.warn('Runtime client issue ingested', {
      id: nextIssue.id,
      title: nextIssue.title,
      userId: user?.id,
      occurrences: nextIssue.occurrences,
    });

    // Not the issue itself: it names everyone else it happened to.
    return c.json({ success: true });
  }),
);

/**
 * POST /sourcemap-grant/verify — asked by the site's own middleware, never by
 * a browser: "did you mint this grant for this source map?"
 *
 * Unauthenticated because the caller holds no secret, which is the point: the
 * signing key stays in this function (quality-issue-sourcemaps.ts). A grant is
 * an HMAC over one map path and a one-minute expiry, so the only thing an
 * anonymous caller can learn here is that a grant they made up is not valid.
 * 204 when it is, 403 for everything else.
 */
app.post(
  '/sourcemap-grant/verify',
  asyncHandler(async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const valid = await verifySourceMapGrant(body?.grant, body?.path);
    return c.body(null, valid ? 204 : 403);
  }),
);

/**
 * POST /runtime-client/public — the same report from a SIGNED-OUT browser.
 *
 * Unauthenticated by necessity: the login page, the public site and the
 * e-sign signer flow all run without a session, and errors there were being
 * dropped on the floor. Bounded like the CSP endpoint: IP rate-limited, one
 * row per fingerprint under its own prefix (a burst cannot evict signed-in
 * reports), a hard cap on stored rows, and URLs stripped to origin + path.
 *
 * Always answers 204 so a prober learns nothing about the limit.
 */
app.post(
  '/runtime-client/public',
  asyncHandler(async (c) => {
    const limit = await checkIpOnlyRateLimit(
      'runtime-client',
      (name) => c.req.header(name),
      RUNTIME_CLIENT_PUBLIC_IP_LIMIT_PER_HOUR,
    );
    if (!limit.allowed) return c.body(null, 204);

    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || typeof body.message !== 'string') {
      return c.body(null, 204);
    }

    // Crawler renderers (Googlebot, Bingbot, …) refuse or cut off our API
    // calls as a matter of course; filing those reopened the same "Network
    // request failed" issue over and over. The browser reporter now stays quiet
    // for them too — this catches bundles cached before that shipped. Either
    // the header or the reported agent is enough. See automatedUserAgent.ts.
    if (
      isAutomatedUserAgent(c.req.header('user-agent')) ||
      isAutomatedUserAgent(typeof body.userAgent === 'string' ? body.userAgent : undefined)
    ) {
      return c.body(null, 204);
    }

    // Pages served from localhost (preview/dev/CI smoke runs) cannot reach the
    // API from a sandbox and are never a visitor. See isLocalOriginHref.
    if (isLocalOriginHref(typeof body.href === 'string' ? body.href : undefined)) {
      return c.body(null, 204);
    }

    // The same three kinds of report the signed-in route refuses.
    if (runtimeReportNoise(body)) return c.body(null, 204);
    if (await dropIfFiltered(body)) return c.body(null, 204);

    // Look the fingerprint up first, then build against that one row.
    const probe = buildRuntimeClientIssue(body, { anonymous: true }, () => undefined);
    const existing = (await publicRuntimeRepo.get(probe.fingerprint)) ?? undefined;
    const { issue, event } = buildRuntimeClientIssue(body, { anonymous: true }, () => existing);
    await publicRuntimeRepo.put(probe.fingerprint, issue);
    // Only a new row can take the store over its cap.
    if (!existing) await trimRuntimeRows(publicRuntimeRepo, MAX_PUBLIC_RUNTIME_ISSUES);
    await scheduleQualityIssueEvent(event);

    log.warn('Public runtime client issue ingested', {
      title: issue.title,
      occurrences: issue.occurrences,
    });

    return c.body(null, 204);
  }),
);

/** The entry for one fingerprint in the shared array signed-in issues used to live in. */
async function findLegacyRuntimeIssue(fingerprint: string): Promise<QualityIssue | undefined> {
  const legacy = (await kv.get(RUNTIME_CLIENT_ISSUES_KEY)) as QualityIssue[] | null;
  return Array.isArray(legacy)
    ? legacy.find((issue) => issue?.fingerprint === fingerprint)
    : undefined;
}

/** Keep a per-fingerprint store at its cap: crashes over warnings, then the most recent. */
async function trimRuntimeRows(
  repo: ReturnType<typeof createKvRepository<QualityIssue>>,
  cap: number,
): Promise<void> {
  const rows = (await repo.listAll('trim runtime issues to cap')).filter(Boolean);
  if (rows.length <= cap) return;
  const kept = new Set(trimRuntimeIssues(rows, cap).map((issue) => issue.fingerprint));
  const dropped = rows.filter((issue) => !kept.has(issue.fingerprint));
  await repo.removeMany(dropped.map((issue) => issue.fingerprint));
}

export default app;
