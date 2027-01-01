/**
 * ****************************************************************************
 * TASKS DIGEST ROUTES
 * ****************************************************************************
 *
 * VERSION: 1.0.0
 *
 * Scheduled email digest for overdue tasks.
 * Called by a Supabase cron job each weekday morning at 06:00 SAST.
 *
 * Endpoint:
 *   POST /tasks-digest/send-overdue
 *
 * Accepts the existing cron or verified admin credentials.
 * The daily delivery receipt follows the Johannesburg calendar.
 *
 * KV key pattern: task:{uuid}
 *
 * ****************************************************************************
 */

import { Hono } from 'npm:hono';
import type { Context, Next } from 'npm:hono';
import { createModuleLogger } from './stderr-logger.ts';
import { isAuthorizedCronRequest } from './cron-auth.ts';
import { asyncHandler } from './error.middleware.ts';
import { digestCandidates } from './repositories/tasks-repository.ts';
import { digestState, reserveDigest, recordDigest } from './repositories/task-digest-repository.ts';
import { normaliseTask } from './task-normalisation.ts';
import { escapeHtml } from './shared-validation-utils.ts';
import { requireAdmin } from './auth-mw.ts';
import type { KvTask } from './tasks-types.ts';
import { sendEmail, createEmailTemplate, getFooterSettings } from './email-service.ts';

const app = new Hono();
const log = createModuleLogger('tasks-digest');

const ADMIN_EMAIL = 'info@navigatewealth.co';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const timeZone = 'Africa/Johannesburg';
const dateKey = new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function dayNumber(date: Date) {
  return Date.parse(dateKey.format(date)) / 86400000;
}

/** Format a date string to en-ZA locale (dd MMM yyyy). */
function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-ZA', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

/** Priority → sort weight (higher = more urgent). */
const PRIORITY_WEIGHT: Record<string, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

/** Priority badge colours for the email. */
const PRIORITY_COLOURS: Record<string, { bg: string; text: string }> = {
  critical: { bg: '#dc2626', text: '#ffffff' },
  high: { bg: '#ea580c', text: '#ffffff' },
  medium: { bg: '#d97706', text: '#ffffff' },
  low: { bg: '#6b7280', text: '#ffffff' },
};

/** The scheduled job has no session and an admin has no cron token: these routes take both. */
async function requireCronOrAdmin(c: Context, next: Next) {
  if (await isAuthorizedCronRequest(c)) return next();
  return requireAdmin(c, next);
}

// ---------------------------------------------------------------------------
// GET /tasks-digest/status — Check if today's digest has been sent
// ---------------------------------------------------------------------------

app.get(
  '/status',
  requireCronOrAdmin,
  asyncHandler(async (c) => {
    const todayKey = dateKey.format(new Date());
    const { lastSent, deliveryUnconfirmed, claim } = await digestState(todayKey);
    return c.json({
      lastSentDate: lastSent?.date || null,
      lastOverdueCount: lastSent?.overdueCount || 0,
      alreadySentToday: lastSent?.date === todayKey,
      todayKey,
      deliveryUnconfirmed,
      pendingAttemptId: deliveryUnconfirmed ? claim?.attemptId : null,
    });
  }),
);

// ---------------------------------------------------------------------------
// POST /tasks-digest/send-overdue
// ---------------------------------------------------------------------------

app.post(
  '/send-overdue',
  requireCronOrAdmin,
  asyncHandler(async (c) => {
    log.info('=== Overdue Tasks Digest: Starting ===');

    // ── Deduplication: only send once per calendar day ──────────────────
    const now = new Date();
    const todayKey = dateKey.format(now);
    const state = await digestState(todayKey);
    const held = { success: false, sent: false, reason: 'delivery_unconfirmed', date: todayKey };
    if (state.deliveryUnconfirmed) return c.json(held, 409);
    const { lastSent } = state;

    // Allow force-send via query param (?force=true) for manual retriggers
    const forceParam = c.req.query('force');
    const force = forceParam === 'true' || forceParam === '1';

    if (lastSent?.date === todayKey && !force) {
      log.info('Digest already sent today — skipping (use ?force=true to override)', {
        date: todayKey,
      });
      return c.json({ success: true, sent: false, reason: 'already_sent_today', date: todayKey });
    }

    // Finish reading before claiming a delivery. A failed page can be safely retried.
    const today = dayNumber(now);
    const overdueTasks: KvTask[] = [];
    let hasRows = false;
    for await (const raw of digestCandidates()) {
      hasRows = true;
      if (!raw.id || !raw.title || raw.status === 'completed' || raw.status === 'archived')
        continue;
      const due = raw.due_date ?? raw.dueDate;
      if (!due) continue;
      const date = new Date(due);
      if (Number.isFinite(date.getTime()) && dayNumber(date) < today) {
        overdueTasks.push(normaliseTask(raw));
      }
    }
    if (!hasRows) return c.json({ success: true, sent: false, reason: 'no_tasks' });
    overdueTasks.sort((a: KvTask, b: KvTask) => {
      // Sort by priority (critical first), then by how overdue
      const pw = (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
      if (pw !== 0) return pw;
      const dA = a.due_date ? new Date(a.due_date).getTime() : 0;
      const dB = b.due_date ? new Date(b.due_date).getTime() : 0;
      return dA - dB; // Oldest overdue first
    });

    if (overdueTasks.length === 0) {
      log.info('No overdue tasks — skipping digest email');
      return c.json({ success: true, sent: false, reason: 'no_overdue_tasks' });
    }

    log.info(`Found ${overdueTasks.length} overdue task(s) — building email`);

    // 3. Build task table rows
    const taskRows = overdueTasks
      .map((task: KvTask) => {
        const days = task.due_date ? today - dayNumber(new Date(task.due_date)) : 0;
        const dueStr = task.due_date ? formatDate(task.due_date) : '—';
        const priorityColour = PRIORITY_COLOURS[task.priority] || PRIORITY_COLOURS.medium;
        const daysLabel = days === 1 ? '1 day overdue' : `${days} days overdue`;
        const daysColour = days >= 7 ? '#dc2626' : days >= 3 ? '#ea580c' : '#d97706';

        return `
          <tr>
            <td style="padding: 12px 14px; border-bottom: 1px solid #f3f4f6; vertical-align: top;">
              <div style="font-weight: 600; color: #111827; font-size: 14px; margin-bottom: 3px;">
                ${escapeHtml(String(task.title))}
              </div>
              ${task.category ? `<span style="font-size: 11px; color: #6b7280;">${escapeHtml(String(task.category))}</span>` : ''}
            </td>
            <td style="padding: 12px 10px; border-bottom: 1px solid #f3f4f6; text-align: center; vertical-align: top;">
              <span style="
                display: inline-block;
                padding: 2px 10px;
                border-radius: 999px;
                font-size: 11px;
                font-weight: 600;
                background-color: ${priorityColour.bg};
                color: ${priorityColour.text};
                text-transform: capitalize;
              ">${escapeHtml(String(task.priority))}</span>
            </td>
            <td style="padding: 12px 10px; border-bottom: 1px solid #f3f4f6; text-align: center; vertical-align: top; white-space: nowrap;">
              <div style="font-size: 13px; color: #374151;">${dueStr}</div>
              <div style="font-size: 11px; color: ${daysColour}; font-weight: 600; margin-top: 2px;">${daysLabel}</div>
            </td>
          </tr>`;
      })
      .join('');

    // 4. Summary counts by priority
    const byCritical = overdueTasks.filter((t: KvTask) => t.priority === 'critical').length;
    const byHigh = overdueTasks.filter((t: KvTask) => t.priority === 'high').length;
    const byMedium = overdueTasks.filter((t: KvTask) => t.priority === 'medium').length;
    const byLow = overdueTasks.filter((t: KvTask) => t.priority === 'low').length;

    const todayFormatted = now.toLocaleDateString('en-ZA', {
      weekday: 'long',
      timeZone,
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    // 5. Build summary badges
    const summaryBadges = [
      byCritical > 0
        ? `<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;background:#fef2f2;color:#dc2626;margin-right:6px;">Critical: ${byCritical}</span>`
        : '',
      byHigh > 0
        ? `<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;background:#fff7ed;color:#ea580c;margin-right:6px;">High: ${byHigh}</span>`
        : '',
      byMedium > 0
        ? `<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;background:#fffbeb;color:#d97706;margin-right:6px;">Medium: ${byMedium}</span>`
        : '',
      byLow > 0
        ? `<span style="display:inline-block;padding:4px 12px;border-radius:999px;font-size:12px;font-weight:600;background:#f9fafb;color:#6b7280;margin-right:6px;">Low: ${byLow}</span>`
        : '',
    ]
      .filter(Boolean)
      .join('');

    // 6. Compose the body HTML
    const bodyHtml = `
      <p style="margin-bottom: 16px;">
        You have <strong style="color: #dc2626;">${overdueTasks.length}</strong> overdue task${overdueTasks.length !== 1 ? 's' : ''} that require${overdueTasks.length === 1 ? 's' : ''} attention.
      </p>

      <!-- Priority Summary -->
      <div style="margin-bottom: 20px;">
        ${summaryBadges}
      </div>

      <!-- Tasks Table -->
      <table cellpadding="0" cellspacing="0" border="0" width="100%" style="
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        border-collapse: separate;
        overflow: hidden;
        margin-bottom: 20px;
      ">
        <thead>
          <tr style="background-color: #f9fafb;">
            <th style="padding: 10px 14px; text-align: left; font-size: 12px; font-weight: 600; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e5e7eb;">
              Task
            </th>
            <th style="padding: 10px 10px; text-align: center; font-size: 12px; font-weight: 600; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e5e7eb;">
              Priority
            </th>
            <th style="padding: 10px 10px; text-align: center; font-size: 12px; font-weight: 600; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 2px solid #e5e7eb;">
              Due Date
            </th>
          </tr>
        </thead>
        <tbody>
          ${taskRows}
        </tbody>
      </table>

      <p style="font-size: 13px; color: #6b7280; margin-top: 16px;">
        Please review these items and update their status at your earliest convenience.
      </p>
    `;

    // 7. Build full email using the Navigate Wealth base template
    const footerSettings = await getFooterSettings();

    const html = createEmailTemplate(bodyHtml, {
      title: 'Overdue Tasks Report',
      subtitle: todayFormatted,
      greeting: 'Good morning,',
      buttonUrl: 'https://www.navigatewealth.co/admin?module=tasks',
      buttonLabel: 'Open Task Board',
      footerNote: 'This is an automated daily digest from Navigate Wealth.',
      footerSettings,
    });

    // 8. Plain-text fallback
    const taskLines = overdueTasks
      .map((t: KvTask, i: number) => {
        const days = t.due_date ? today - dayNumber(new Date(t.due_date)) : 0;
        const dueStr = t.due_date ? formatDate(t.due_date) : 'No date';
        return `  ${i + 1}. [${t.priority.toUpperCase()}] ${t.title} — due ${dueStr} (${days}d overdue)`;
      })
      .join('\n');

    const text = `
Overdue Tasks Report — ${todayFormatted}

Good morning,

You have ${overdueTasks.length} overdue task(s):

${taskLines}

Please review: https://www.navigatewealth.co/admin?module=tasks

—
This is an automated daily digest from Navigate Wealth.
    `.trim();

    // An explicit repeat can replace a confirmed send, never an unresolved one.
    if (dateKey.format(new Date()) !== todayKey) {
      return c.json({ success: false, sent: false, reason: 'day_changed' }, 409);
    }
    const claim = await reserveDigest(state, overdueTasks.length);
    if (!claim) return c.json({ success: false, sent: false, reason: 'concurrent_run' }, 409);
    try {
      const sent = await sendEmail({
        kind: 'tasks_digest',
        batchId: 'tasks_digest:' + claim.attemptId,
        timeoutMs: 30000,
        to: ADMIN_EMAIL,
        subject: `Overdue Tasks (${overdueTasks.length}) — ${todayFormatted}`,
        html,
        text,
      });
      if (!sent) throw new Error('Provider did not confirm delivery');
      await recordDigest(claim, lastSent);
    } catch {
      log.error('Digest requires delivery reconciliation', {
        attemptId: claim.attemptId,
        date: todayKey,
      });
      return c.json({ success: false, reason: 'delivery_unconfirmed', date: todayKey }, 503);
    }

    return c.json({
      success: true,
      sent: true,
      overdue_count: overdueTasks.length,
      breakdown: { critical: byCritical, high: byHigh, medium: byMedium, low: byLow },
    });
  }),
);

// ---------------------------------------------------------------------------
// GET /tasks-digest/health
// ---------------------------------------------------------------------------

app.get('/', (c) => c.json({ service: 'tasks-digest', status: 'active', version: '1.0.0' }));

export default app;
