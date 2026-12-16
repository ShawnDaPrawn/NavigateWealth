/**
 * Renewal alerts in To-Do (design PM-Map: "It creates tasks, so it belongs
 * with them").
 *
 *   POST /tasks/renewal-alerts/scan  { daysAhead, dryRun }
 *
 * Finds every active policy whose inception anniversary falls in the next
 * `daysAhead` days (`collectPolicyRenewals`, the calendar's own reading) and,
 * unless `dryRun`, makes one To-Do task for each, linked to the client. A
 * marker per policy and anniversary (`renewalAlerts`) keeps a second scan
 * from making a second task. Preview first, then create (Guidelines §14.1).
 *
 * Mounted on the tasks router after `requireAdmin`. Creating tasks needs the
 * To-Do create permission, and the scan lists clients by name, so it also
 * needs Clients access.
 */
import { Hono, type MiddlewareHandler } from 'npm:hono';
import { z } from 'npm:zod@4.6.5';

import { displayNameFromProfile } from '../../../shared/integrations/portfolio-table.ts';
import { asyncHandler } from './error.middleware.ts';
import { collectPolicyRenewals, nextAnniversary } from './integrations-policy-renewals.ts';
import { PermissionsService } from './personnel-permissions-service.ts';
import { clientPolicies, getClientProfiles } from './repositories/integration-book-repository.ts';
import { renewalAlertId, renewalAlerts } from './repositories/renewal-alert-repository.ts';
import { setClient } from './repositories/task-activity.ts';
import { nextTaskOrder, tasks } from './repositories/tasks-repository.ts';
import { productSchemas } from './repositories/vasco-record-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { unassigned } from './task-assignments.ts';
import { requireTaskPermission } from './task-permission.ts';
import { body, validateBody } from './validate.ts';

const app = new Hono();
const log = createModuleLogger('tasks-renewal-alerts');

const scanSchema = z.object({
  daysAhead: z.number().int().min(1).max(365),
  dryRun: z.boolean().default(true),
});

const requireClients: MiddlewareHandler = async (c, next) => {
  if (
    !['super-admin', 'super_admin'].includes(c.get('userRole')) &&
    !(await PermissionsService.hasCapability(c.get('userId'), 'clients', 'view'))
  ) {
    return c.json({ error: 'You need permission to view clients.' }, 403);
  }
  await next();
};

export interface RenewalAlertCandidate {
  clientId: string;
  clientName: string;
  policyId: string;
  providerName: string;
  categoryLabel: string;
  policyNumber: string;
  inceptionDate: string;
  nextAnniversary: string;
  daysUntil: number;
  renewalTag: string;
  alreadyHasTask: boolean;
}

/** Sooner is more urgent: a week or less is critical, a month or less medium. */
export function renewalPriority(daysUntil: number): 'critical' | 'high' | 'medium' | 'low' {
  if (daysUntil <= 7) return 'critical';
  if (daysUntil <= 14) return 'high';
  if (daysUntil <= 30) return 'medium';
  return 'low';
}

/** Markers are read in batches: one `getMany` puts every key in the URL. */
export const MARKER_BATCH = 200;

async function existingMarkers(tags: string[]): Promise<boolean[]> {
  const found: boolean[] = [];
  for (let start = 0; start < tags.length; start += MARKER_BATCH) {
    const rows = await renewalAlerts.getMany(tags.slice(start, start + MARKER_BATCH));
    rows.forEach((row) => found.push(!!row));
  }
  return found;
}

const longDate = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

function renewalTask(candidate: RenewalAlertCandidate, actor: string, now: string, order: number) {
  const policy = [candidate.providerName, candidate.categoryLabel].filter(Boolean).join(' ');
  return {
    id: crypto.randomUUID(),
    // Every To-Do user reads titles: the client and policy number stay behind
    // the client link, which checks Clients access (tasks README, Client links).
    title: `Policy renewal: ${policy}`.slice(0, 500),
    description:
      `The policy reaches its anniversary on ${longDate(candidate.nextAnniversary)}. ` +
      'The client is linked to this task. Made by the renewal scan.',
    status: 'new',
    priority: renewalPriority(candidate.daysUntil),
    reminder_frequency: null,
    last_reminder_sent: null,
    is_template: false,
    due_date: candidate.nextAnniversary,
    ...unassigned,
    tags: ['renewal'],
    category: null,
    created_by: actor,
    created_at: now,
    updated_at: now,
    completed_at: null,
    sort_order: order,
  };
}

app.post(
  '/renewal-alerts/scan',
  requireTaskPermission('create'),
  requireClients,
  validateBody(scanSchema),
  asyncHandler(async (c) => {
    const { daysAhead, dryRun } = body(c, scanSchema);
    const actor = c.get('userId') as string;
    const today = new Date();

    // A whole-book read, started by hand from To-Do (Guidelines §21.3).
    const [policyRows, schemaRows] = await Promise.all([
      clientPolicies.listAll('renewal alerts: every policy anniversary'),
      productSchemas.listAll('renewal alerts: inception fields per product'),
    ]);
    const renewals = collectPolicyRenewals(policyRows, schemaRows);

    const due = renewals.flatMap((renewal) => {
      const next = nextAnniversary(renewal.inceptionDate, today);
      return next && next.daysUntil <= daysAhead ? [{ renewal, next }] : [];
    });
    const [profiles, markers] = await Promise.all([
      getClientProfiles(due.map(({ renewal }) => renewal.clientId)),
      existingMarkers(due.map(({ renewal, next }) => renewalAlertId(renewal.policyId, next.date))),
    ]);

    const candidates: RenewalAlertCandidate[] = due
      .map(({ renewal, next }, index) => ({
        clientId: renewal.clientId,
        clientName: displayNameFromProfile(profiles.get(renewal.clientId), renewal.clientId),
        policyId: renewal.policyId,
        providerName: renewal.providerName,
        categoryLabel: renewal.categoryLabel,
        policyNumber: renewal.policyNumber,
        inceptionDate: renewal.inceptionDate,
        nextAnniversary: next.date,
        daysUntil: next.daysUntil,
        renewalTag: renewalAlertId(renewal.policyId, next.date),
        alreadyHasTask: markers[index] === true,
      }))
      .sort((a, b) => a.daysUntil - b.daysUntil || a.clientName.localeCompare(b.clientName));

    const toCreate = candidates.filter((candidate) => !candidate.alreadyHasTask);
    let tasksCreated = 0;
    if (!dryRun && toCreate.length > 0) {
      let order = await nextTaskOrder('new');
      for (const candidate of toCreate) {
        const now = new Date().toISOString();
        const task = renewalTask(candidate, actor, now, order++);
        // The marker first: a second scan racing this one finds it and stops.
        const claimed = await renewalAlerts.putIfAbsent(candidate.renewalTag, {
          taskId: task.id,
          createdAt: now,
          createdBy: actor,
        });
        if (!claimed) {
          candidate.alreadyHasTask = true;
          continue;
        }
        // A failed insert gives the claim back, or that anniversary would
        // never get its task.
        let inserted = false;
        try {
          inserted = await tasks.putIfAbsent(task.id, task);
        } catch (error) {
          log.warn(`Renewal task ${task.id} could not be saved: ${getErrMsg(error)}`);
        }
        if (!inserted) {
          await renewalAlerts.remove(candidate.renewalTag);
          continue;
        }
        // Without its client link the task would not say whose policy it is,
        // so it is withdrawn and the next scan tries again.
        let linked = false;
        try {
          linked = (await setClient(task.id, now, actor, candidate.clientId, null)) !== false;
        } catch (error) {
          log.warn(
            `Renewal task ${task.id} could not be linked to its client: ${getErrMsg(error)}`,
          );
        }
        if (!linked) {
          await tasks.remove(task.id);
          await renewalAlerts.remove(candidate.renewalTag);
          continue;
        }
        tasksCreated += 1;
        candidate.alreadyHasTask = true;
      }
      log.info(`Renewal scan made ${tasksCreated} tasks (${daysAhead} days ahead)`);
    }

    return c.json({
      success: true,
      dryRun,
      daysAhead,
      summary: {
        totalPoliciesScanned: policyRows
          .flatMap((rows) => (Array.isArray(rows) ? rows : []))
          .filter((policy) => policy && !policy.archived).length,
        candidatesFound: candidates.length,
        tasksToCreate: dryRun ? toCreate.length : toCreate.length - tasksCreated,
        skippedExisting: candidates.length - toCreate.length,
        tasksCreated,
      },
      candidates,
    });
  }),
);

export default app;
