/**
 * The nightly Compliance job: what the module does without anyone signed in.
 *
 *   1. start a draft review for every rating that expires within the lead time;
 *   2. screen everyone against every list that changed since it was last
 *      screened (a bounded slice per call: see compliance-rescreen-service.ts);
 *   3. check that the sanctions list FICA requires is loaded and current;
 *   4. send the approvers one digest, on nights when there is something in it.
 *
 * Each step stands alone: one failing is recorded on the heartbeat and the
 * rest still run. Calling it twice does no harm: drafts, possible matches and
 * finished screening runs are never duplicated, and the digest goes out at
 * most once a day.
 */

import { saDayPlus, saToday } from '../../../shared/compliance/calendar.ts';
import type { NightlyHeartbeat, NightlySummary } from '../../../shared/compliance/stored.ts';
import { AdminAuditService } from './admin-audit-service.ts';
import { getConfigState, type Actor } from './compliance-config-service.ts';
import { notifyNightlyDigest, type DigestFigures } from './compliance-notify.ts';
import { listEntries, listObligations } from './compliance-registers-service.ts';
import { createDueReviews, listReports, listSubjects } from './compliance-reports-service.ts';
import { rescreenSlice } from './compliance-rescreen-service.ts';
import { getAlerts, getLists } from './compliance-screening-service.ts';
import { complianceJobs, complianceNotified } from './repositories/compliance-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('compliance-jobs');

/** Who a scheduled change is recorded against. */
export const SYSTEM_ACTOR: Actor = { id: 'compliance-automation', name: 'Scheduled review' };
export const NIGHTLY_HEARTBEAT_ID = 'nightly';

function emptySummary(): NightlySummary {
  return {
    reviewDrafts: { created: 0, numbers: [], note: '' },
    rescreen: { screened: 0, alerts: 0, completed: [], remaining: [], note: '' },
    staleLists: [],
    digest: { sent: false, recipients: 0, note: '' },
  };
}

export async function getNightlyHeartbeat(): Promise<NightlyHeartbeat | null> {
  return complianceJobs.get(NIGHTLY_HEARTBEAT_ID);
}

async function dueReviews(): Promise<NightlySummary['reviewDrafts']> {
  const { live } = await getConfigState();
  if (!live) {
    return {
      created: 0,
      numbers: [],
      note: 'The RMCP has not been approved, so no reviews are due.',
    };
  }
  const created = await createDueReviews(SYSTEM_ACTOR);
  return { created: created.length, numbers: created.map((r) => r.number), note: '' };
}

async function rescreen(): Promise<NightlySummary['rescreen']> {
  const { live, draft } = await getConfigState();
  if ((live ?? draft)?.automation.rescreenOnListChange === false) {
    return {
      screened: 0,
      alerts: 0,
      completed: [],
      remaining: [],
      note: 'Screening everyone again when a list changes is switched off in the RMCP.',
    };
  }
  return rescreenSlice();
}

async function staleLists(): Promise<NightlySummary['staleLists']> {
  const { live, draft } = await getConfigState();
  const staleDays = (live ?? draft)!.settings.listStaleDays;
  const found: NightlySummary['staleLists'] = [];
  for (const list of await getLists()) {
    if (!list.required || list.editable) continue;
    if (!list.versionDate || !list.entries) {
      found.push({ name: list.name, state: 'empty', days: 0 });
      continue;
    }
    const days = Math.floor((Date.now() - new Date(list.versionDate).getTime()) / 86_400_000);
    if (days > staleDays) found.push({ name: list.name, state: 'stale', days });
  }
  return found;
}

async function digestFigures(tonight: NightlySummary, failed: string[]): Promise<DigestFigures> {
  // The job runs at 01:30 South African time, when the UTC date is still
  // yesterday's: what is overdue is counted on the South African date.
  const today = saToday();
  const [reports, alerts, concerns, duties, subjects] = await Promise.all([
    listReports(),
    getAlerts(),
    listEntries('fic-reports'),
    listObligations(),
    listSubjects(),
  ]);
  const ended = new Set(subjects.filter((s) => s.endedAt).map((s) => s.subjectId));
  const latest = new Map<string, (typeof reports)[number]>();
  for (const r of reports) {
    if (r.status !== 'finalised' || ended.has(r.subjectId)) continue;
    const seen = latest.get(r.subjectId);
    if (!seen || (r.finalisedAt || '') > (seen.finalisedAt || '')) latest.set(r.subjectId, r);
  }
  return {
    awaitingApproval: reports.filter((r) => r.status === 'awaiting_approval').map((r) => r.number),
    stopped: reports.filter((r) => r.status === 'stopped').map((r) => r.number),
    openAlerts: alerts.filter((a) => a.status === 'open').length,
    concernsBeingAssessed: concerns.filter((e) => e.values.status === 'Being assessed').length,
    reviewsOverdue: [...latest.values()].filter((r) => r.nextReviewOn && r.nextReviewOn < today)
      .length,
    obligationsOverdue: duties.filter((o) => o.nextDue && o.nextDue < today).length,
    obligationsDueSoon: duties.filter(
      (o) => o.nextDue && o.nextDue >= today && o.nextDue <= saDayPlus(7),
    ).length,
    tonight,
    failed,
  };
}

async function digest(
  tonight: NightlySummary,
  failed: string[],
): Promise<NightlySummary['digest']> {
  const marker = `digest:${saToday()}`;
  if (await complianceNotified.get(marker)) {
    return { sent: false, recipients: 0, note: 'Today’s digest has already been sent.' };
  }
  const outcome = await notifyNightlyDigest(await digestFigures(tonight, failed));
  if (!outcome.lines) {
    return { sent: false, recipients: 0, note: 'Nothing needs attention, so no digest was sent.' };
  }
  if (!outcome.sent) {
    return {
      sent: false,
      recipients: 0,
      note: 'The digest could not be sent: email is switched off or not set up, or nobody approves.',
    };
  }
  await complianceNotified.put(marker, { at: new Date().toISOString(), tasks: {} });
  return { sent: true, recipients: outcome.sent, note: '' };
}

/**
 * Run every step and record the outcome. `trigger` is "Scheduled" or the name
 * of the staff member who pressed "Run now".
 */
export async function runNightly(
  trigger: string,
  actorId = SYSTEM_ACTOR.id,
): Promise<NightlyHeartbeat> {
  const startedAt = new Date().toISOString();
  const summary = emptySummary();
  const errors: string[] = [];
  const failed: string[] = [];
  const step = async <K extends keyof NightlySummary>(
    key: K,
    label: string,
    run: () => Promise<NightlySummary[K]>,
  ) => {
    try {
      summary[key] = await run();
    } catch (error) {
      // The message of a thrown error here is one this module wrote; it names
      // no person. It is still kept short.
      errors.push(`${label}: ${getErrMsg(error).slice(0, 200)}`);
      failed.push(label);
      log.error('Nightly compliance step failed', { step: key, error: getErrMsg(error) });
    }
  };

  await step('reviewDrafts', 'Starting due reviews', dueReviews);
  await step('rescreen', 'Screening everyone again', rescreen);
  await step('staleLists', 'Checking the sanctions list', staleLists);
  await step('digest', 'Sending the digest', () => digest(summary, failed));

  const heartbeat: NightlyHeartbeat = {
    startedAt,
    finishedAt: new Date().toISOString(),
    trigger,
    summary,
    errors,
  };
  await complianceJobs.put(NIGHTLY_HEARTBEAT_ID, heartbeat);
  AdminAuditService.record({
    actorId,
    actorRole: actorId === SYSTEM_ACTOR.id ? 'system' : 'admin',
    category: 'compliance',
    action: 'compliance_nightly_run',
    summary: `Nightly compliance job ran: ${summary.reviewDrafts.created} review drafts started, ${summary.rescreen.screened} people screened again, ${summary.rescreen.alerts} possible matches raised${errors.length ? `, ${errors.length} steps failed` : ''}`,
    severity: errors.length ? 'warning' : 'info',
    entityType: 'compliance_job',
    entityId: NIGHTLY_HEARTBEAT_ID,
  }).catch(() => {});
  return heartbeat;
}

/**
 * Carry on a re-screening pass that one call could not finish. The schedule
 * calls this through the night; it does nothing when every list is done.
 */
export async function continueRescreen(): Promise<NightlySummary['rescreen']> {
  const slice = await rescreen();
  const heartbeat = await getNightlyHeartbeat();
  if (heartbeat && (slice.screened || slice.completed.length)) {
    const before = heartbeat.summary.rescreen;
    await complianceJobs.put(NIGHTLY_HEARTBEAT_ID, {
      ...heartbeat,
      summary: {
        ...heartbeat.summary,
        rescreen: {
          screened: before.screened + slice.screened,
          alerts: before.alerts + slice.alerts,
          completed: [...new Set([...before.completed, ...slice.completed])],
          remaining: slice.remaining,
          note: slice.note,
        },
      },
    });
  }
  return slice;
}
