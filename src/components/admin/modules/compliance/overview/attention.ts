/**
 * What needs attention today, worked out from the Overview figures, the risk
 * reports and the screening lists. Pure, so the list on screen can be tested
 * without rendering anything.
 */
import type {
  ComplianceOverview,
  RiskReport,
  ScreeningAlert,
  StoredList,
} from '../../../../../shared/compliance';
import type { DsTone } from '../../../layout/page';
import { daysUntil, formatDate, plural } from '../format';

/** Where a row sends the person to fix it. */
export type AttentionTarget =
  | { kind: 'report'; id: string }
  | { kind: 'reports' }
  | { kind: 'lists' }
  | { kind: 'list'; id: string }
  | { kind: 'register'; id: string }
  | { kind: 'registers' }
  | { kind: 'obligations' }
  | { kind: 'config' };

export interface AttentionItem {
  id: string;
  title: string;
  detail: string;
  /** Label of the button that opens the place it is fixed. */
  action: string;
  tone: Extract<DsTone, 'bad' | 'warn' | 'neutral'>;
  target: AttentionTarget;
}

export interface AttentionInput {
  overview: ComplianceOverview;
  reports?: readonly RiskReport[];
  lists?: readonly StoredList[];
  alerts?: readonly ScreeningAlert[];
  today: string;
}

/** The newest finalised report for each person: the rating that is in force. */
export function currentReports(reports: readonly RiskReport[]): RiskReport[] {
  const latest = new Map<string, RiskReport>();
  const sorted = [...reports]
    .filter((r) => r.status === 'finalised')
    .sort((a, b) => (b.finalisedAt || '').localeCompare(a.finalisedAt || ''));
  for (const r of sorted) if (!latest.has(r.subjectId)) latest.set(r.subjectId, r);
  return [...latest.values()];
}

const names = (rows: ReadonlyArray<{ subjectName: string }>, max = 3) => {
  const unique = [...new Set(rows.map((r) => r.subjectName).filter(Boolean))];
  const shown = unique.slice(0, max).join(', ');
  return unique.length > max ? `${shown} and ${unique.length - max} more` : shown;
};

export function buildAttention({
  overview,
  reports = [],
  lists = [],
  alerts = [],
  today,
}: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];

  if (!overview.rmcp.liveVersion) {
    items.push({
      id: 'rmcp',
      title: 'The RMCP has not been approved yet',
      detail: 'Risk reports cannot be finalised until the programme is approved.',
      action: 'Open configuration',
      tone: 'bad',
      target: { kind: 'config' },
    });
  }

  // Stopped reports: a confirmed sanctions match. The most serious thing here.
  const stopped = reports.filter((r) => r.status === 'stopped');
  if (overview.reports.stopped > 0) {
    items.push({
      id: 'stopped',
      title: `${plural(overview.reports.stopped, 'report')} stopped`,
      detail:
        names(stopped) ||
        'A sanctions match was confirmed. The compliance officer decides what happens next.',
      action: stopped.length === 1 ? 'Open report' : 'Open reports',
      tone: 'bad',
      target: stopped.length === 1 ? { kind: 'report', id: stopped[0].id } : { kind: 'reports' },
    });
  }

  const awaiting = reports.filter((r) => r.status === 'awaiting_approval');
  if (overview.reports.awaitingApproval > 0) {
    const one = awaiting.length === 1 ? awaiting[0] : null;
    items.push({
      id: 'approval',
      title: `${plural(overview.reports.awaitingApproval, 'report')} awaiting approval`,
      detail: one
        ? `${one.subjectName}${one.createdByName ? ` · prepared by ${one.createdByName}` : ''}`
        : names(awaiting) || 'A high rating needs sign-off before it is final.',
      action: one ? 'Review report' : 'Open reports',
      tone: 'warn',
      target: one ? { kind: 'report', id: one.id } : { kind: 'reports' },
    });
  }

  const confirmed = alerts.filter((a) => a.status === 'confirmed' && a.listType === 'sanctions');
  if (confirmed.length > 0) {
    items.push({
      id: 'sanctions-confirmed',
      title: `Sanctions match confirmed for ${names(confirmed)}`,
      detail:
        'Do not deal with this person or their property. Report to the FIC within 5 business days, do not tell them, and end the relationship on their record.',
      action: 'Open screening lists',
      tone: 'bad',
      target: { kind: 'lists' },
    });
  }

  if (overview.openAlerts > 0) {
    const open = alerts.filter((a) => a.status === 'open');
    items.push({
      id: 'alerts',
      title: `${plural(overview.openAlerts, 'screening alert')} to resolve`,
      detail:
        names(open) ||
        'Possible matches found when a screening list changed. Each needs a decision.',
      action: 'Review alerts',
      tone: 'warn',
      target: { kind: 'lists' },
    });
  }

  const ids = overview.reports.reviewIds;
  const active = ids && new Set(ids);
  const current = currentReports(active ? reports.filter((r) => active.has(r.id)) : reports);
  const overdue = current.filter((r) => r.nextReviewOn && r.nextReviewOn < today);
  if (overview.reports.overdue > 0) {
    const oldest = [...overdue].sort((a, b) => a.nextReviewOn.localeCompare(b.nextReviewOn))[0];
    items.push({
      id: 'overdue',
      title: `${plural(overview.reports.overdue, 'review')} overdue`,
      detail: oldest
        ? `${names(overdue)} · oldest was due ${formatDate(oldest.nextReviewOn)}`
        : 'The rating has passed its review date. Start a new report.',
      action: 'Open reports',
      tone: 'bad',
      target: { kind: 'reports' },
    });
  }
  if (overview.reports.dueSoon > 0) {
    const soon = current.filter(
      (r) => r.nextReviewOn && r.nextReviewOn >= today && daysUntil(r.nextReviewOn, today) <= 30,
    );
    items.push({
      id: 'due-soon',
      title: `${plural(overview.reports.dueSoon, 'review')} due in the next 30 days`,
      detail: names(soon) || 'Draft reports are created for them when you open the RMCP tab.',
      action: 'Open reports',
      tone: 'neutral',
      target: { kind: 'reports' },
    });
  }

  for (const list of overview.lists.filter((l) => l.stale)) {
    const full = lists.find((l) => l.id === list.id);
    const never = !list.versionDate || !list.entries;
    const age = never ? 0 : -daysUntil(list.versionDate, today);
    items.push({
      id: `list:${list.id}`,
      title: never ? `${list.name} has never been uploaded` : `${list.name} is ${age} days old`,
      detail: never
        ? `${full?.required ? 'Required by FICA. ' : ''}Nobody can be screened against it until a file is loaded.`
        : `Last updated ${formatDate(list.versionDate)}. Upload a newer file.`,
      action: never ? 'Upload list' : 'Update list',
      tone: never ? 'bad' : 'warn',
      target: { kind: 'list', id: list.id },
    });
  }

  for (const reg of overview.registerAttention) {
    items.push({
      id: `register:${reg.registerId}`,
      title: `${reg.name}: ${plural(reg.count, 'entry', 'entries')} to check`,
      detail:
        reg.registerId === 'gifts'
          ? 'Open entries, or gifts over the yearly limit for one third party.'
          : 'Entries that are still open, being fixed or missing something.',
      action: 'Open register',
      tone: 'warn',
      target: { kind: 'register', id: reg.registerId },
    });
  }

  if (overview.obligations.overdue > 0) {
    items.push({
      id: 'obligations',
      title: `${plural(overview.obligations.overdue, 'obligation')} overdue`,
      detail: 'A recurring duty to a regulator has passed its due date.',
      action: 'Open obligations',
      tone: 'bad',
      target: { kind: 'obligations' },
    });
  }

  if ((overview.concernsOpen ?? 0) > 0) {
    items.push({
      id: 'concerns',
      title: `${plural(overview.concernsOpen ?? 0, 'concern')} waiting for you to assess`,
      detail:
        'A staff member raised a concern. Decide whether a report to the FIC is needed before the deadline. Do not tell the person concerned.',
      action: 'Open Reports to the FIC',
      tone: 'bad',
      target: { kind: 'register', id: 'fic-reports' },
    });
  }

  if ((overview.obligations.undated ?? 0) > 0) {
    items.push({
      id: 'obligations-undated',
      title: `${plural(overview.obligations.undated ?? 0, 'obligation')} with no due date`,
      detail: 'Until a due date is set, nothing can warn you when it is coming up or overdue.',
      action: 'Set due dates',
      tone: 'warn',
      target: { kind: 'obligations' },
    });
  }

  const order = { bad: 0, warn: 1, neutral: 2 } as const;
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}
