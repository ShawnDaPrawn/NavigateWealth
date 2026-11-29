/**
 * One row per person the firm must risk-rate, built in a single pass over the
 * reports and records so the People list stays quick with thousands of clients.
 */
import type {
  RiskBand,
  RiskReport,
  RmcpFramework,
  SubjectKind,
  SubjectRecord,
} from '../../../../../../shared/compliance';
import { daysUntil } from '../../format';
import type { Person } from '../../subjects';
import {
  checklistRows,
  isPep,
  latestFinalised,
  newestFirst,
  openReport,
  progress,
} from './requirements';

export type PeopleKind = 'clients' | 'staff' | 'all';
export type PeopleFilter =
  'none' | 'low' | 'medium' | 'high' | 'overdue' | 'soon' | 'pep' | 'ended';

export const SOON_DAYS = 30;

export interface PeopleRow extends Record<string, unknown> {
  id: string;
  kind: SubjectKind;
  person: Person;
  name: string;
  roleLabel: string;
  adviser: string;
  band: RiskBand | null;
  /** For sorting: not rated first, then low to high. */
  bandOrder: number;
  /** -1 when not rated. */
  score: number;
  /** YYYY-MM-DD, or empty. */
  lastReport: string;
  nextReview: string;
  /** A draft or a report waiting for approval. */
  open: RiskReport | null;
  done: number;
  required: number;
  pep: boolean;
  monitoring: boolean;
  /** The newest report was stopped on a confirmed sanctions match. */
  stopped: boolean;
  ended: boolean;
  /** Lower-case text the search box looks in. */
  haystack: string;
}

const BAND_ORDER: Record<RiskBand, number> = { low: 1, medium: 2, high: 3 };

export function buildPeopleRows(
  people: readonly Person[],
  reports: readonly RiskReport[],
  records: readonly SubjectRecord[],
  frameworkFor: (kind: SubjectKind) => RmcpFramework | null,
  staffName: (id: string) => string,
  /** Ids of people with a sanctions match confirmed from a re-screening alert. */
  sanctioned: ReadonlySet<string> = new Set(),
): PeopleRow[] {
  const bySubject = new Map<string, RiskReport[]>();
  for (const report of reports) {
    const list = bySubject.get(report.subjectId);
    if (list) list.push(report);
    else bySubject.set(report.subjectId, [report]);
  }
  const recordById = new Map(records.map((r) => [r.subjectId, r]));

  return people.map((person) => {
    const mine = bySubject.get(person.id) ?? [];
    const latest = mine.length ? latestFinalised(mine) : null;
    // A report waiting for approval already proves identity and screening.
    const evidence = latest ?? mine.find((r) => r.status === 'awaiting_approval') ?? null;
    const record = recordById.get(person.id) ?? null;
    const framework = frameworkFor(person.kind);
    const band = latest?.band ?? null;
    const met = framework
      ? progress(checklistRows(framework, band ?? evidence?.band ?? null, record, evidence))
      : { done: 0, required: 0 };
    const adviser = person.kind === 'staff' ? '' : staffName(person.adviserId);
    return {
      id: person.id,
      kind: person.kind,
      person,
      name: person.name,
      roleLabel: person.kind === 'staff' ? `Staff · ${person.roleLabel}` : 'Client',
      adviser,
      band,
      bandOrder: band ? BAND_ORDER[band] : 0,
      score: latest?.score ?? -1,
      lastReport: (latest?.finalisedAt || latest?.updatedAt || '').slice(0, 10),
      nextReview: latest?.nextReviewOn ?? '',
      open: mine.length ? openReport(mine) : null,
      done: met.done,
      required: met.required,
      pep: isPep(latest),
      monitoring: Boolean(record?.closeMonitoring),
      stopped:
        sanctioned.has(person.id) || (mine.length > 0 && newestFirst(mine)[0].status === 'stopped'),
      ended: Boolean(record?.endedAt),
      haystack:
        `${person.name} ${person.idNumber} ${person.passportNumber} ${person.email} ${adviser}`.toLowerCase(),
    };
  });
}

export function matchesFilter(row: PeopleRow, filter: PeopleFilter, from?: string): boolean {
  switch (filter) {
    case 'none':
      return row.band === null;
    case 'low':
    case 'medium':
    case 'high':
      return row.band === filter;
    case 'overdue':
      return Boolean(row.nextReview) && daysUntil(row.nextReview, from) < 0;
    case 'soon': {
      if (!row.nextReview) return false;
      const days = daysUntil(row.nextReview, from);
      return days >= 0 && days <= SOON_DAYS;
    }
    case 'pep':
      return row.pep;
    case 'ended':
      return row.ended;
  }
}

export const matchesKind = (row: PeopleRow, kind: PeopleKind) =>
  kind === 'all' || (kind === 'staff' ? row.kind === 'staff' : row.kind !== 'staff');
