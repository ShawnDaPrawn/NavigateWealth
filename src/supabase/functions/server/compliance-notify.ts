/**
 * Compliance notifications: an email, and for the items that need a decision
 * an admin task, so nobody has to open the Overview to learn something is
 * waiting.
 *
 * WHAT AN EMAIL MAY SAY
 * A mailbox is read on phones, forwarded and shared, so each email carries the
 * least that lets its reader act:
 *   - a report email names the person by name and report number only: never an
 *     identity number, never what screening found;
 *   - a concern or a confirmed sanctions match names NOBODY and says nothing of
 *     what was seen. FICA s29 makes telling the person an offence, and the
 *     surest way not to is to keep it out of email. The reader opens the
 *     register or the report, which checks who they are.
 * Tasks follow the same rules.
 *
 * Every function here is best-effort: it never throws into the request that
 * called it, and it logs ids and counts, never names or addresses.
 *
 * SWITCHES (Edge Function secrets, both optional)
 *   NW_COMPLIANCE_NOTIFY=off      nothing is sent and no task is raised
 *   NW_COMPLIANCE_NOTIFY_TO=a@x,b@y   emails for approvers go to these
 *       addresses instead of the staff resolved from permissions. Tasks are
 *       still assigned to the resolved approvers: a task needs a staff member.
 */

import { saDayPlus } from '../../../shared/compliance/calendar.ts';
import { RISK_BAND_LABELS } from '../../../shared/compliance/rmcp.ts';
import type { RiskReport } from '../../../shared/compliance/riskReport.ts';
import type { NightlySummary } from '../../../shared/compliance/stored.ts';
import { SITE_ORIGIN } from '../../../utils/siteOrigin.ts';
import type { Actor } from './compliance-config-service.ts';
import { SUPER_ADMIN_EMAILS, isSuperAdminEmail } from './constants.ts';
import {
  createEmailTemplate,
  getFooterSettings,
  isEmailConfigured,
  sendEmail,
} from './email-service.ts';
import { PermissionsService } from './personnel-permissions-service.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import { complianceNotified } from './repositories/compliance-repository.ts';
import { tasks } from './repositories/tasks-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { escapeHtml } from './shared-validation-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { isWaiting, type KvTask, type TaskPriority } from './tasks-types.ts';
import type { EmailKind } from '../../../shared/email/emailKinds.ts';

const log = createModuleLogger('compliance-notify');

export const COMPLIANCE_NOTIFY_ENV = 'NW_COMPLIANCE_NOTIFY';
export const COMPLIANCE_NOTIFY_TO_ENV = 'NW_COMPLIANCE_NOTIFY_TO';
/** `created_by` on every task raised here. */
export const COMPLIANCE_TASK_AUTHOR = 'compliance-automation';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Recipient {
  /** Personnel id (the auth user id). Empty for an address from the env override. */
  id: string;
  name: string;
  email: string;
}

// ── Who is told ──────────────────────────────────────────────────────────────

export function notificationsOff(): boolean {
  return (Deno.env.get(COMPLIANCE_NOTIFY_ENV) ?? '').trim().toLowerCase() === 'off';
}

/** `NW_COMPLIANCE_NOTIFY_TO` as a de-duplicated list. Empty when unset or unusable. */
export function parseNotifyOverride(raw: string | undefined): string[] {
  const list = (raw ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => EMAIL_RE.test(entry));
  return [...new Set(list)];
}

const fullName = (p: { firstName?: string; lastName?: string }) =>
  [p.firstName, p.lastName]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' ');

/**
 * Staff who may approve in Compliance: everyone given the `approve` capability
 * on purpose (the rule in compliance-http.ts: an account with no capabilities
 * ticked does NOT approve), plus super admins. Suspended and pending profiles
 * and profiles without an email are left out.
 */
export async function complianceApprovers(): Promise<Recipient[]> {
  const permissions = await PermissionsService.getAllPermissions();
  const explicit = new Set(
    permissions
      .filter((set) => {
        const module = set?.modules?.compliance;
        return Boolean(module?.access && module.capabilities?.includes('approve'));
      })
      .map((set) => set.personnelId),
  );
  const profiles = await personnelProfiles.listAll('compliance notifications: who approves');
  const found = new Map<string, Recipient>();
  for (const profile of profiles) {
    if (!profile?.id || profile.status !== 'active') continue;
    const email = (profile.email ?? '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) continue;
    if (!explicit.has(profile.id) && !isSuperAdminEmail(email)) continue;
    if (!found.has(email)) {
      found.set(email, { id: profile.id, name: fullName(profile) || 'Colleague', email });
    }
  }
  // A super admin who has no staff profile still approves, so is still told.
  const withProfile = new Set(profiles.map((p) => (p?.email ?? '').trim().toLowerCase()));
  for (const email of SUPER_ADMIN_EMAILS) {
    if (!withProfile.has(email) && !found.has(email)) found.set(email, { id: '', name: '', email });
  }
  return [...found.values()];
}

/** Who receives an email meant for approvers: the env override when set, else the approvers. */
function emailAudience(approvers: Recipient[]): Recipient[] {
  const override = parseNotifyOverride(Deno.env.get(COMPLIANCE_NOTIFY_TO_ENV));
  return override.length ? override.map((email) => ({ id: '', name: '', email })) : approvers;
}

// ── Links ────────────────────────────────────────────────────────────────────

const adminUrl = (params: Record<string, string>) =>
  `${SITE_ORIGIN}/admin?${new URLSearchParams({ module: 'compliance', ...params }).toString()}`;

export const reportUrl = (reportId: string) => adminUrl({ tab: 'rmcp', report: reportId });
export const ficRegisterUrl = () => adminUrl({ tab: 'registers', register: 'fic-reports' });
export const listsUrl = () => adminUrl({ tab: 'rmcp', rview: 'lists' });
export const overviewUrl = () => adminUrl({});

// ── Email ────────────────────────────────────────────────────────────────────

export interface NotifyResult {
  /** Emails the provider accepted. */
  sent: number;
  /** Tasks raised by this call. */
  tasks: number;
}

const NOTHING: NotifyResult = { sent: 0, tasks: 0 };

interface Message {
  kind: EmailKind;
  subject: string;
  title: string;
  /** Plain lines. The same lines make the HTML body and the text part. */
  lines: string[];
  /** Label and value rows shown as a small table. */
  facts?: Array<[label: string, value: string]>;
  buttonUrl: string;
  buttonLabel: string;
  footerNote?: string;
}

const paragraph = (line: string) => `<p style="margin:0 0 14px 0;">${escapeHtml(line)}</p>`;
const factRow = ([label, value]: [string, string]) =>
  `<tr><td style="padding:6px 14px 6px 0;color:#6b7280;white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td>` +
  `<td style="padding:6px 0;">${escapeHtml(value)}</td></tr>`;

async function deliver(message: Message, recipients: Recipient[]): Promise<number> {
  if (!recipients.length || !isEmailConfigured()) return 0;
  const facts = message.facts?.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin:0 0 16px 0;">${message.facts.map(factRow).join('')}</table>`
    : '';
  const footerSettings = await getFooterSettings();
  const text = [
    ...message.lines,
    ...(message.facts?.length ? ['', ...message.facts.map(([l, v]) => `${l}: ${v}`)] : []),
    '',
    `${message.buttonLabel}: ${message.buttonUrl}`,
    ...(message.footerNote ? ['', message.footerNote] : []),
  ].join('\n');
  let sent = 0;
  for (const recipient of recipients) {
    try {
      const html = createEmailTemplate(message.lines.map(paragraph).join('') + facts, {
        title: message.title,
        greeting: recipient.name ? `Hi ${escapeHtml(recipient.name.split(' ')[0])},` : 'Hi,',
        buttonUrl: message.buttonUrl,
        buttonLabel: message.buttonLabel,
        footerNote: message.footerNote,
        footerSettings,
      });
      const ok = await sendEmail({
        kind: message.kind,
        to: recipient.email,
        subject: message.subject,
        html,
        text,
        timeoutMs: 15_000,
        customArgs: { type: message.kind },
      });
      if (ok) sent += 1;
      else log.warn('Compliance email not accepted by the provider', { kind: message.kind });
    } catch (error) {
      log.error('Compliance email failed', { kind: message.kind, error: getErrMsg(error) });
    }
  }
  return sent;
}

// ── Tasks ────────────────────────────────────────────────────────────────────

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('') || null;

const isOpenTask = (task: { status?: string } | null) =>
  Boolean(task && (task.status === 'new' || task.status === 'in_progress'));

interface TaskPlan {
  /** Marker id in `compliance:notified:`: one open task per approver per item. */
  marker: string;
  title: string;
  description: string;
  priority: TaskPriority;
  /** YYYY-MM-DD */
  dueDate: string;
  submittedBy?: string;
}

/** A task's due date: South African, as the Tasks screen counts days. */
const inDays = (days: number) => saDayPlus(days);

/** Raise one task per approver, unless that approver still has one open for this item. */
async function raiseTasks(plan: TaskPlan, approvers: Recipient[]): Promise<number> {
  const marker = await complianceNotified.get(plan.marker);
  const linked: Record<string, string> = { ...(marker?.tasks ?? {}) };
  const assignees = approvers.filter((a) => a.id);
  const existing = await tasks.getMany(assignees.map((a) => linked[a.id] ?? '__none__'));
  const missing = assignees.filter(
    (_, i) => !isOpenTask(existing[i]) && !isWaiting(existing[i]?.status),
  );
  let created = 0;
  if (missing.length) {
    const all = await tasks.listAll('compliance notifications: next task sort order');
    let sortOrder =
      all
        .filter((t) => t && t.status === 'new')
        .reduce((max, t) => Math.max(max, Number(t.sort_order ?? t.sortOrder ?? 0)), -1) + 1;
    const at = new Date().toISOString();
    for (const approver of missing) {
      const id = crypto.randomUUID();
      const task: KvTask = {
        id,
        title: plan.title,
        description: plan.description,
        status: 'new',
        priority: plan.priority,
        due_date: plan.dueDate,
        is_template: false,
        assignee_initials: initials(approver.name),
        assignee_id: approver.id,
        created_by: COMPLIANCE_TASK_AUTHOR,
        source: { kind: 'compliance' },
        created_at: at,
        updated_at: at,
        completed_at: null,
        sort_order: sortOrder++,
        reminder_frequency: null,
        last_reminder_sent: null,
        tags: ['compliance', 'automated-alert'],
        category: 'internal',
      };
      await tasks.put(id, { ...task });
      linked[approver.id] = id;
      created += 1;
    }
  }
  await complianceNotified.put(plan.marker, {
    at: new Date().toISOString(),
    tasks: linked,
    ...((plan.submittedBy ?? marker?.submittedBy)
      ? { submittedBy: plan.submittedBy ?? marker?.submittedBy }
      : {}),
  });
  return created;
}

/** Mark the tasks raised for an item done, once the item has been dealt with. */
async function closeTasks(markerId: string): Promise<void> {
  const marker = await complianceNotified.get(markerId);
  const ids = Object.values(marker?.tasks ?? {});
  if (!ids.length) return;
  const stored = await tasks.getMany(ids);
  const at = new Date().toISOString();
  for (const [i, task] of stored.entries()) {
    if (!task || !isOpenTask(task) || task.created_by !== COMPLIANCE_TASK_AUTHOR) continue;
    // A member of staff may have paused or reassigned it since getMany.
    const field = typeof task.updated_at === 'string' ? 'updated_at' : 'status';
    await tasks.putIf(
      ids[i]!,
      { ...task, status: 'completed', completed_at: at, updated_at: at },
      field,
      String(task[field]),
    );
  }
}

/** Run one notification. Whatever goes wrong is logged and swallowed. */
async function attempt(what: string, run: () => Promise<NotifyResult>): Promise<NotifyResult> {
  if (notificationsOff()) return NOTHING;
  try {
    return await run();
  } catch (error) {
    log.error('Compliance notification failed', { what, error: getErrMsg(error) });
    return NOTHING;
  }
}

// ── The notifications ────────────────────────────────────────────────────────

type ReportBrief = Pick<
  RiskReport,
  'id' | 'number' | 'subjectName' | 'band' | 'createdBy' | 'createdByName'
>;

const ratingOf = (report: Pick<RiskReport, 'band'>) =>
  report.band ? RISK_BAND_LABELS[report.band] : 'Not rated';

/** 1. A report is waiting for approval: tell the approvers. */
export function notifyReportAwaitingApproval(
  report: ReportBrief,
  submittedBy: Actor,
): Promise<NotifyResult> {
  return attempt('report-awaiting', async () => {
    const approvers = await complianceApprovers();
    const created = await raiseTasks(
      {
        marker: `awaiting:${report.id}`,
        title: `Approve risk report ${report.number}`,
        description: `Risk report ${report.number} for ${report.subjectName} is waiting for your approval. Rating: ${ratingOf(report)}. Prepared by ${submittedBy.name}.\n\nOpen it: ${reportUrl(report.id)}`,
        priority: 'high',
        dueDate: inDays(2),
        submittedBy: submittedBy.id,
      },
      approvers,
    );
    const sent = await deliver(
      {
        kind: 'compliance_report_awaiting',
        subject: `Risk report ${report.number} is waiting for your approval`,
        title: 'A risk report is waiting for approval',
        lines: [
          `Risk report ${report.number} for ${report.subjectName} has been sent for approval. It is not final, and the rating does not apply, until it is approved or sent back.`,
        ],
        facts: [
          ['Report', report.number],
          ['About', report.subjectName],
          ['Rating', ratingOf(report)],
          ['Prepared by', submittedBy.name],
        ],
        buttonUrl: reportUrl(report.id),
        buttonLabel: 'Open the report',
      },
      emailAudience(approvers),
    );
    return { sent, tasks: created };
  });
}

/** Who prepared a report: whoever sent it for approval, else whoever started it. */
async function preparerOf(report: ReportBrief): Promise<Recipient | null> {
  const marker = await complianceNotified.get(`awaiting:${report.id}`);
  for (const id of [marker?.submittedBy, report.createdBy]) {
    if (!id) continue;
    const profile = await personnelProfiles.get(id);
    const email = (profile?.email ?? '').trim().toLowerCase();
    if (profile && profile.status === 'active' && EMAIL_RE.test(email)) {
      return { id: profile.id, name: fullName(profile), email };
    }
  }
  return null;
}

/** 2. An approver sent a report back: tell whoever prepared it, with the note. */
export function notifyReportSentBack(
  report: ReportBrief,
  note: string,
  approver: Actor,
): Promise<NotifyResult> {
  return attempt('report-sent-back', async () => {
    const preparer = await preparerOf(report);
    await closeTasks(`awaiting:${report.id}`);
    if (!preparer || preparer.id === approver.id) return NOTHING;
    const sent = await deliver(
      {
        kind: 'compliance_report_sent_back',
        subject: `Risk report ${report.number} was sent back`,
        title: 'A risk report was sent back to you',
        lines: [
          `${approver.name} sent risk report ${report.number} for ${report.subjectName} back. It is a draft again: make the changes and send it for approval when it is ready.`,
        ],
        facts: [
          ['Report', report.number],
          ['About', report.subjectName],
          ['Sent back by', approver.name],
          ['Note', note],
        ],
        buttonUrl: reportUrl(report.id),
        buttonLabel: 'Open the report',
      },
      [preparer],
    );
    return { sent, tasks: 0 };
  });
}

/** 3. A report was approved, which finalises it: tell whoever prepared it. */
export function notifyReportApproved(report: ReportBrief, approver: Actor): Promise<NotifyResult> {
  return attempt('report-approved', async () => {
    const preparer = await preparerOf(report);
    await closeTasks(`awaiting:${report.id}`);
    if (!preparer || preparer.id === approver.id) return NOTHING;
    const sent = await deliver(
      {
        kind: 'compliance_report_approved',
        subject: `Risk report ${report.number} was approved`,
        title: 'A risk report was approved',
        lines: [
          `${approver.name} approved risk report ${report.number} for ${report.subjectName}. The report is final and the rating now applies.`,
        ],
        facts: [
          ['Report', report.number],
          ['About', report.subjectName],
          ['Rating', ratingOf(report)],
          ['Approved by', approver.name],
        ],
        buttonUrl: reportUrl(report.id),
        buttonLabel: 'Open the report',
      },
      [preparer],
    );
    return { sent, tasks: 0 };
  });
}

const NO_TIPPING_OFF =
  'Do not tell the person concerned, or anyone outside Compliance, that this exists (FICA s29). This email names nobody on purpose.';

/**
 * 4. A concern was raised: tell the approvers that one is waiting. The email
 * and the task say neither who it is about nor what was seen.
 */
export function notifyConcernRaised(concern: {
  entryId: string;
  type: string;
  /** YYYY-MM-DD */
  found: string;
  /** YYYY-MM-DD */
  deadline: string;
}): Promise<NotifyResult> {
  return attempt('concern', async () => {
    const approvers = await complianceApprovers();
    const created = await raiseTasks(
      {
        marker: `concern:${concern.entryId}`,
        title: 'Assess a concern in the Reports to the FIC register',
        description: `A concern is waiting to be assessed. Type: ${concern.type}. Noticed on ${concern.found}. Report to the FIC by ${concern.deadline} if it must be reported.\n\n${NO_TIPPING_OFF}\n\nOpen the register: ${ficRegisterUrl()}`,
        priority: 'critical',
        dueDate: concern.deadline,
      },
      approvers,
    );
    const sent = await deliver(
      {
        kind: 'compliance_concern',
        subject: 'A concern is waiting in the Reports to the FIC register',
        title: 'A concern is waiting to be assessed',
        lines: [
          'A member of staff raised a concern. It is in the Reports to the FIC register, waiting for you to assess it and decide whether it must be reported.',
        ],
        facts: [
          ['Type', concern.type],
          ['Noticed on', concern.found],
          ['Report by', concern.deadline],
        ],
        buttonUrl: ficRegisterUrl(),
        buttonLabel: 'Open the register',
        footerNote: NO_TIPPING_OFF,
      },
      emailAudience(approvers),
    );
    return { sent, tasks: created };
  });
}

/**
 * 5. A sanctions match was confirmed, in a report or from a re-screening
 * alert. Names the report number or the list, never the person.
 */
export function notifySanctionsMatchConfirmed(
  source:
    | { kind: 'report'; reportId: string; number: string }
    | { kind: 'alert'; alertId: string; listName: string },
): Promise<NotifyResult> {
  return attempt('sanctions-match', async () => {
    const approvers = await complianceApprovers();
    const where =
      source.kind === 'report'
        ? `on risk report ${source.number}`
        : `from a screening alert against “${source.listName}”`;
    const url = source.kind === 'report' ? reportUrl(source.reportId) : listsUrl();
    const duty =
      'A terrorist property report must reach the Financial Intelligence Centre within 5 business days (FICA s28A). Freeze any money or property held for the person and do not deal with them.';
    const created = await raiseTasks(
      {
        marker: `sanctions:${source.kind === 'report' ? source.reportId : source.alertId}`,
        title:
          source.kind === 'report'
            ? `Sanctions match confirmed on risk report ${source.number}`
            : 'Sanctions match confirmed from a screening alert',
        description: `A match on a sanctions list was confirmed ${where}.\n\n${duty}\n\n${NO_TIPPING_OFF}\n\nOpen it: ${url}`,
        priority: 'critical',
        dueDate: inDays(1),
      },
      approvers,
    );
    const sent = await deliver(
      {
        kind: 'compliance_sanctions_match',
        subject:
          source.kind === 'report'
            ? `Sanctions match confirmed on risk report ${source.number}`
            : 'Sanctions match confirmed from a screening alert',
        title: 'A sanctions match was confirmed',
        lines: [`A match on a sanctions list was confirmed ${where}.`, duty],
        facts: [
          source.kind === 'report' ? ['Report', source.number] : ['List', source.listName],
          ['Report to the FIC', 'Within 5 business days of today'],
        ],
        buttonUrl: url,
        buttonLabel: source.kind === 'report' ? 'Open the report' : 'Open the screening lists',
        footerNote: NO_TIPPING_OFF,
      },
      emailAudience(approvers),
    );
    return { sent, tasks: created };
  });
}

// ── The nightly digest ───────────────────────────────────────────────────────

export interface DigestFigures {
  awaitingApproval: string[];
  stopped: string[];
  openAlerts: number;
  /** A count only: the digest never says who or what. */
  concernsBeingAssessed: number;
  reviewsOverdue: number;
  obligationsOverdue: number;
  obligationsDueSoon: number;
  tonight: NightlySummary;
  /** Steps of tonight's job that failed. */
  failed?: string[];
}

const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The digest's lines. Empty when there is nothing worth an email. */
export function digestLines(f: DigestFigures): string[] {
  const lines: string[] = [];
  const numbers = (list: string[]) =>
    list.slice(0, 20).join(', ') + (list.length > 20 ? ', …' : '');
  if (f.awaitingApproval.length)
    lines.push(
      `${some(f.awaitingApproval.length, 'report is', 'reports are')} waiting for approval: ${numbers(f.awaitingApproval)}.`,
    );
  if (f.stopped.length)
    lines.push(
      `${some(f.stopped.length, 'report is', 'reports are')} stopped on a confirmed sanctions match: ${numbers(f.stopped)}.`,
    );
  if (f.openAlerts)
    lines.push(
      `${some(f.openAlerts, 'possible match is', 'possible matches are')} waiting for a decision on the Screening lists page.`,
    );
  if (f.concernsBeingAssessed)
    lines.push(
      `${some(f.concernsBeingAssessed, 'concern is', 'concerns are')} being assessed in the Reports to the FIC register.`,
    );
  if (f.reviewsOverdue)
    lines.push(`${some(f.reviewsOverdue, 'rating review is', 'rating reviews are')} overdue.`);
  if (f.obligationsOverdue)
    lines.push(`${some(f.obligationsOverdue, 'obligation is', 'obligations are')} overdue.`);
  if (f.obligationsDueSoon)
    lines.push(
      `${some(f.obligationsDueSoon, 'obligation falls', 'obligations fall')} due in the next 7 days.`,
    );
  for (const list of f.tonight.staleLists) {
    lines.push(
      list.state === 'empty'
        ? `${list.name} is required by FICA and has never been uploaded. Nobody is being checked against it.`
        : `${list.name} is ${list.days} days old, older than the RMCP allows. Upload the current version.`,
    );
  }
  for (const step of f.failed ?? [])
    lines.push(
      `${step} did not finish tonight, so its result is missing here. Open Compliance, RMCP, Automation to see why and run it again.`,
    );
  const t = f.tonight;
  if (t.reviewDrafts.created)
    lines.push(
      `Tonight ${some(t.reviewDrafts.created, 'review draft was', 'review drafts were')} started because ratings are due: ${numbers(t.reviewDrafts.numbers)}.`,
    );
  if (t.rescreen.screened || t.rescreen.alerts)
    lines.push(
      `Tonight ${some(t.rescreen.screened, 'person was', 'people were')} screened again after a list changed, and ${some(t.rescreen.alerts, 'possible match was', 'possible matches were')} raised.`,
    );
  for (const r of t.rescreen.remaining) {
    lines.push(
      `Screening against ${r.listName} is part-way: ${r.screened} of ${r.total} people so far. It carries on by itself.`,
    );
  }
  return lines;
}

/** 6. The nightly digest: sent to the approvers only when there is something in it. */
export function notifyNightlyDigest(
  figures: DigestFigures,
): Promise<NotifyResult & { recipients: number; lines: number }> {
  const none = { ...NOTHING, recipients: 0, lines: 0 };
  if (notificationsOff()) return Promise.resolve(none);
  return (async () => {
    try {
      const lines = digestLines(figures);
      if (!lines.length) return none;
      const recipients = emailAudience(await complianceApprovers());
      const date = new Date().toLocaleDateString('en-ZA', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Africa/Johannesburg',
      });
      const sent = await deliver(
        {
          kind: 'compliance_digest',
          subject: `Compliance: ${some(lines.length, 'item needs', 'items need')} attention`,
          title: `Compliance digest, ${date}`,
          lines,
          buttonUrl: overviewUrl(),
          buttonLabel: 'Open Compliance',
          footerNote:
            'Counts and report numbers only. Open Compliance for the detail. This digest is sent only on nights when there is something in it.',
        },
        recipients,
      );
      return { sent, tasks: 0, recipients: recipients.length, lines: lines.length };
    } catch (error) {
      log.error('Compliance notification failed', { what: 'digest', error: getErrMsg(error) });
      return none;
    }
  })();
}
