import { describe, expect, it } from 'vitest';
import { buildAttention, currentReports } from '../attention';
import { overviewFixture, reportFixture } from '../../registers/__tests__/harness';

const TODAY = '2026-11-29';

describe('buildAttention', () => {
  it('is empty when nothing is waiting', () => {
    expect(buildAttention({ overview: overviewFixture(), today: TODAY })).toEqual([]);
  });

  it('says the RMCP is not approved and sends the person to the configuration', () => {
    const [item] = buildAttention({
      overview: overviewFixture({ rmcp: { liveVersion: '', approvedAt: '', hasDraft: true } }),
      today: TODAY,
    });
    expect(item.title).toBe('The RMCP has not been approved yet');
    expect(item.target).toEqual({ kind: 'config' });
  });

  it('links a single report awaiting approval straight to that report', () => {
    const items = buildAttention({
      overview: overviewFixture({
        reports: { total: 1, drafts: 0, awaitingApproval: 1, stopped: 0, overdue: 0, dueSoon: 0 },
      }),
      reports: [reportFixture({ id: 'r9', status: 'awaiting_approval' })],
      today: TODAY,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: '1 report awaiting approval',
      detail: 'Thandi Mokoena · prepared by Megan Jacobs',
      action: 'Review report',
      target: { kind: 'report', id: 'r9' },
    });
  });

  it('lists several reports by name and opens the reports list', () => {
    const items = buildAttention({
      overview: overviewFixture({
        reports: { total: 2, drafts: 0, awaitingApproval: 2, stopped: 0, overdue: 0, dueSoon: 0 },
      }),
      reports: [
        reportFixture({ id: 'a', status: 'awaiting_approval', subjectName: 'A One' }),
        reportFixture({ id: 'b', status: 'awaiting_approval', subjectName: 'B Two' }),
      ],
      today: TODAY,
    });
    expect(items[0].detail).toBe('A One, B Two');
    expect(items[0].target).toEqual({ kind: 'reports' });
  });

  it('names nobody whose relationship has ended among the reviews that are due', () => {
    const report = (subjectId: string, subjectName: string, nextReviewOn: string) =>
      reportFixture({
        id: subjectId,
        subjectId,
        subjectName,
        nextReviewOn,
        status: 'finalised',
        finalisedAt: '2025-01-01T00:00:00Z',
      });
    const items = buildAttention({
      overview: overviewFixture({
        reports: {
          total: 4,
          drafts: 0,
          awaitingApproval: 0,
          stopped: 0,
          overdue: 1,
          dueSoon: 1,
          ended: ['c1', 'c3'],
        },
      }),
      reports: [
        report('c1', 'Left Longago', '2025-06-01'),
        report('c2', 'Late Person', '2026-01-01'),
        report('c3', 'Left Lately', '2026-12-10'),
        report('c4', 'Soon Person', '2026-12-11'),
      ],
      today: TODAY,
    });
    const detail = (id: string) => items.find((item) => item.id === id)?.detail;
    expect(detail('overdue')).toBe('Late Person · oldest was due 1 Jan 2026');
    expect(detail('due-soon')).toBe('Soon Person');
  });

  it('puts the most serious rows first', () => {
    const items = buildAttention({
      overview: overviewFixture({
        reports: { total: 5, drafts: 0, awaitingApproval: 1, stopped: 1, overdue: 1, dueSoon: 2 },
        openAlerts: 3,
        obligations: { overdue: 2, upcoming: [] },
        registerAttention: [
          { registerId: 'complaints', name: 'Complaints', count: 1 },
          { registerId: 'gifts', name: 'Gifts and financial interests', count: 2 },
        ],
        lists: [
          { id: 'un', name: 'UN list', versionDate: '2026-07-01', entries: 10, stale: true },
          { id: 'pep', name: 'PEP list', versionDate: '', entries: 0, stale: true },
          { id: 'ok', name: 'Fresh list', versionDate: '2026-11-20', entries: 4, stale: false },
        ],
      }),
      reports: [
        reportFixture({ id: 's', status: 'stopped', subjectName: 'Stopped Person' }),
        reportFixture({
          id: 'old',
          subjectId: 'c2',
          status: 'finalised',
          finalisedAt: '2025-01-01T00:00:00Z',
          nextReviewOn: '2026-01-01',
          subjectName: 'Late Person',
        }),
      ],
      lists: [{ id: 'pep', required: true } as never],
      alerts: [{ status: 'open', subjectName: 'Alert Person' } as never],
      today: TODAY,
    });
    const tones = items.map((i) => i.tone);
    expect(tones).toEqual([...tones].sort((a, b) => 'bwn'.indexOf(a[0]) - 'bwn'.indexOf(b[0])));
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));
    expect(byId.stopped.target).toEqual({ kind: 'report', id: 's' });
    expect(byId.alerts).toMatchObject({ detail: 'Alert Person', target: { kind: 'lists' } });
    expect(byId.overdue.detail).toContain('Late Person');
    expect(byId.overdue.detail).toContain('1 Jan 2026');
    expect(byId['list:un'].title).toBe('UN list is 151 days old');
    expect(byId['list:pep']).toMatchObject({
      title: 'PEP list has never been uploaded',
      tone: 'bad',
      target: { kind: 'list', id: 'pep' },
    });
    expect(byId['list:pep'].detail).toContain('Required by FICA');
    expect(byId['list:ok']).toBeUndefined();
    expect(byId['register:complaints']).toMatchObject({
      title: 'Complaints: 1 entry to check',
      target: { kind: 'register', id: 'complaints' },
    });
    expect(byId['register:gifts'].detail).toContain('yearly limit');
    expect(byId.obligations.title).toBe('2 obligations overdue');
    expect(byId['due-soon'].tone).toBe('neutral');
  });

  it('still describes a row when the report list has not loaded', () => {
    const items = buildAttention({
      overview: overviewFixture({
        reports: { total: 3, drafts: 0, awaitingApproval: 2, stopped: 1, overdue: 1, dueSoon: 1 },
        openAlerts: 1,
      }),
      today: TODAY,
    });
    for (const item of items) expect(item.detail.length).toBeGreaterThan(10);
  });
});

describe('currentReports', () => {
  it('keeps the newest finalised report for each person', () => {
    const rows = currentReports([
      reportFixture({ id: 'old', status: 'finalised', finalisedAt: '2025-01-01T00:00:00Z' }),
      reportFixture({ id: 'new', status: 'finalised', finalisedAt: '2026-01-01T00:00:00Z' }),
      reportFixture({ id: 'draft', status: 'draft' }),
      reportFixture({
        id: 'other',
        subjectId: 'c2',
        status: 'finalised',
        finalisedAt: '2024-05-05',
      }),
    ]);
    expect(rows.map((r) => r.id).sort()).toEqual(['new', 'other']);
  });
});
