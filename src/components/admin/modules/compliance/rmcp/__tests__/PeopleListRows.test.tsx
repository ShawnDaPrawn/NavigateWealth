import { describe, expect, it } from 'vitest';
import type { SubjectKind } from '../../../../../../shared/compliance';
import type { ComplianceAccess } from '../../hooks';
import { buildPeopleRows, matchesFilter, matchesKind } from '../subject/peopleRows';
import { recordHref } from '../subject/recordHref';
import {
  checklistRows,
  isPep,
  latestFinalised,
  newestFirst,
  openReport,
  progress,
  type ChecklistRow,
} from '../subject/requirements';
import { rowAction } from '../subject/rowAction';
import { liveConfig, person, record, report, staffPerson, staffReport } from './b2Fixtures';

const config = liveConfig();
const framework = config.frameworks.individual;
const frameworkFor = (kind: SubjectKind) => config.frameworks[kind];

const access = (over: Partial<ComplianceAccess> = {}): ComplianceAccess => ({
  canCreate: true,
  canEdit: true,
  canDelete: false,
  canApprove: false,
  ...over,
});

describe('requirements', () => {
  it('orders reports and finds the one that sets the rating', () => {
    const old = report({ id: 'a', finalisedAt: '2025-01-01T00:00:00Z' });
    const current = report({ id: 'b', finalisedAt: '2026-06-01T00:00:00Z' });
    const draft = report({
      id: 'c',
      status: 'draft',
      finalisedAt: '',
      approvedAt: '',
      updatedAt: '2026-12-01T00:00:00Z',
    });
    const waiting = report({
      id: 'd',
      status: 'awaiting_approval',
      finalisedAt: '2026-12-02T00:00:00Z',
    });
    const all = [old, draft, current, waiting];
    expect(newestFirst(all).map((r) => r.id)).toEqual(['d', 'c', 'b', 'a']);
    expect(latestFinalised(all)?.id).toBe('b');
    expect(openReport(all)?.id).toBe('d');
    expect(latestFinalised([draft])).toBeNull();
    expect(openReport([old])).toBeNull();
  });

  it('says where each checklist status comes from', () => {
    const latest = report();
    const rows = checklistRows(
      framework,
      'high',
      record({ closeMonitoring: true, updatedAt: '2026-11-22T00:00:00Z' }),
      latest,
    );
    const by = (id: string) => rows.find((r) => r.id === id) as ChecklistRow;
    expect(by('id')).toMatchObject({
      status: 'done',
      source: 'report',
      recordedBy: 'Tebogo Sithole',
    });
    expect(by('approve')).toMatchObject({
      status: 'done',
      source: 'report',
      recordedBy: 'Shawn Francisco',
    });
    expect(by('sof')).toMatchObject({
      status: 'done',
      source: 'manual',
      recordedBy: 'Tebogo Sithole',
    });
    expect(by('purpose')).toMatchObject({
      status: 'done',
      source: 'record',
      evidence: 'Retirement planning',
    });
    expect(by('monitor')).toMatchObject({
      status: 'done',
      source: 'record',
      recordedAt: '2026-11-22',
    });
    expect(by('sow')).toMatchObject({ status: 'todo', source: 'none' });

    const met = progress(rows);
    expect(met.required).toBe(rows.filter((r) => r.need === 'required').length);
    expect(met.done).toBeLessThan(met.required);

    // With no report the least the RMCP asks of anyone applies.
    const bare = checklistRows(framework, null, null, null);
    expect(bare.every((r) => r.source === 'none' && r.status === 'todo')).toBe(true);
    expect(bare.find((r) => r.id === 'sow')).toBeUndefined();
  });

  it('knows a confirmed politically exposed person', () => {
    const base = report();
    expect(isPep(null)).toBe(false);
    expect(isPep(base)).toBe(false);
    expect(
      isPep(
        report({
          screening: base.screening && {
            ...base.screening,
            hits: [{ ...base.screening.hits[0], decision: 'confirmed' }],
          },
        }),
      ),
    ).toBe(true);
  });
});

describe('rowAction', () => {
  const row = (over: Partial<ChecklistRow>): ChecklistRow => ({
    id: 'sow',
    name: 'Source of wealth evidence',
    basis: 'FICA',
    need: 'required',
    status: 'todo',
    evidence: '',
    recordedAt: '',
    source: 'none',
    recordedBy: '',
    ...over,
  });

  it('locks what a report proves', () => {
    expect(rowAction(row({ id: 'id', source: 'report', status: 'done' }), access(), false)).toEqual(
      {
        type: 'locked',
        note: 'Proven by the risk report',
      },
    );
    expect(
      rowAction(row({ id: 'approve', source: 'report', status: 'waiting' }), access(), false),
    ).toEqual({ type: 'locked', note: 'Decided on the risk report' });
  });

  it('sends report-only checks to the risk report', () => {
    expect(rowAction(row({ id: 'tfs' }), access(), false)).toEqual({
      type: 'report',
      label: 'Runs in the risk report',
    });
    expect(rowAction(row({ id: 'tfs' }), access(), true)).toEqual({ type: 'none' });
  });

  it('sends purpose and monitoring to the relationship', () => {
    expect(rowAction(row({ id: 'purpose' }), access(), false)).toEqual({
      type: 'relationship',
      label: 'Record',
    });
    expect(
      rowAction(row({ id: 'purpose', source: 'record', status: 'done' }), access(), false),
    ).toEqual({
      type: 'relationship',
      label: 'Edit',
    });
    expect(rowAction(row({ id: 'monitor' }), access(), false)).toEqual({
      type: 'relationship',
      label: 'Switch on',
    });
  });

  it('lets an editor record the rest by hand, and only an approver approve', () => {
    expect(rowAction(row({}), access(), false)).toEqual({ type: 'record', label: 'Record' });
    expect(rowAction(row({ source: 'manual', status: 'done' }), access(), false)).toEqual({
      type: 'record',
      label: 'Change',
    });
    expect(rowAction(row({}), access({ canEdit: false }), false)).toEqual({ type: 'none' });
    expect(rowAction(row({ id: 'approve' }), access(), false)).toEqual({
      type: 'locked',
      note: 'Needs the key individual or compliance officer',
    });
    expect(rowAction(row({ id: 'approve' }), access({ canApprove: true }), false)).toEqual({
      type: 'record',
      label: 'Approve',
    });
    expect(
      rowAction(row({ id: 'approve', source: 'manual' }), access({ canApprove: true }), false),
    ).toEqual({ type: 'record', label: 'Change' });
  });
});

describe('buildPeopleRows', () => {
  const people = [
    person(),
    person({ id: 'c2', name: 'Bongani Zulu', adviserId: '' }),
    staffPerson(),
  ];
  const base = report();
  const rows = buildPeopleRows(
    people,
    [
      report({
        nextReviewOn: '2026-11-01',
        screening: base.screening && {
          ...base.screening,
          hits: [{ ...base.screening.hits[0], decision: 'confirmed' }],
        },
      }),
      report({
        id: 'r2',
        status: 'stopped',
        finalisedAt: '',
        approvedAt: '',
        updatedAt: '2026-12-01T00:00:00Z',
      }),
      staffReport({ status: 'awaiting_approval' }),
    ],
    [record({ endedAt: '2026-11-25', closeMonitoring: true })],
    frameworkFor,
    (id) => (id === 's1' ? 'Tebogo Sithole' : ''),
  );
  const [thandi, bongani, tebogo] = rows;

  it('builds one row per person', () => {
    expect(rows).toHaveLength(3);
    expect(thandi).toMatchObject({
      band: 'high',
      bandOrder: 3,
      score: 41,
      lastReport: '2026-11-20',
      nextReview: '2026-11-01',
      adviser: 'Tebogo Sithole',
      pep: true,
      monitoring: true,
      stopped: true,
      ended: true,
      roleLabel: 'Client',
    });
    expect(thandi.required).toBeGreaterThan(0);
    expect(thandi.haystack).toContain('thandi@example.com');
    expect(bongani).toMatchObject({
      band: null,
      bandOrder: 0,
      score: -1,
      lastReport: '',
      open: null,
    });
    expect(bongani.required).toBeGreaterThan(0);
    expect(tebogo.roleLabel).toBe('Staff · Financial adviser');
    expect(tebogo.open?.status).toBe('awaiting_approval');
    expect(tebogo.adviser).toBe('');
  });

  it('leaves the progress empty when there is no framework', () => {
    const [row] = buildPeopleRows(
      [person()],
      [],
      [],
      () => null,
      () => '',
    );
    expect(row).toMatchObject({ done: 0, required: 0 });
  });

  it('matches filters and kinds', () => {
    const from = '2026-11-29';
    expect(matchesFilter(bongani, 'none')).toBe(true);
    expect(matchesFilter(thandi, 'none')).toBe(false);
    expect(matchesFilter(thandi, 'high')).toBe(true);
    expect(matchesFilter(thandi, 'low')).toBe(false);
    expect(matchesFilter(thandi, 'overdue', from)).toBe(true);
    expect(matchesFilter(thandi, 'soon', from)).toBe(false);
    expect(matchesFilter({ ...thandi, nextReview: '2026-12-15' }, 'soon', from)).toBe(true);
    expect(matchesFilter({ ...thandi, nextReview: '2027-06-15' }, 'soon', from)).toBe(false);
    expect(matchesFilter(bongani, 'soon', from)).toBe(false);
    expect(matchesFilter(bongani, 'overdue', from)).toBe(false);
    expect(matchesFilter(thandi, 'pep')).toBe(true);
    expect(matchesFilter(thandi, 'ended')).toBe(true);
    expect(matchesFilter(bongani, 'ended')).toBe(false);

    expect(matchesKind(thandi, 'clients')).toBe(true);
    expect(matchesKind(thandi, 'staff')).toBe(false);
    expect(matchesKind(tebogo, 'staff')).toBe(true);
    expect(matchesKind(tebogo, 'all')).toBe(true);
  });

  it('stays quick with thousands of clients', () => {
    const many = Array.from({ length: 5000 }, (_, i) =>
      person({ id: `c${i}`, name: `Client ${i}` }),
    );
    const reports = many.map((p, i) => report({ id: `r${i}`, subjectId: p.id }));
    const started = performance.now();
    expect(buildPeopleRows(many, reports, [], frameworkFor, () => '')).toHaveLength(5000);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('recordHref', () => {
  it('links to the client record or the staff record', () => {
    expect(recordHref({ kind: 'individual', id: 'c 1' })).toBe(
      '/admin?module=clients&client=c%201&ctab=compliance',
    );
    expect(recordHref({ kind: 'staff', id: 's1' })).toBe(
      '/admin?module=personnel&person=s1&personTab=compliance',
    );
  });
});
