/** The finished report prints the copy frozen at sign-off, not the person's record as it is today. */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  finaliseBlockers,
  relationshipOf,
  requirementRows,
  type EvidenceDocument,
  type ReportSnapshot,
  type RiskReport,
  type SubjectRecord,
} from '../../../../../../shared/compliance';
import { ReportSheets } from '../report/ReportDocument';
import { buildReportModel } from '../report/reportModel';
import { buildReportPdf } from '../report/reportPdf';
import { checklistRows } from '../subject/requirements';
import { liveConfig, person, record, report } from './b2Fixtures';

const config = liveConfig();
const individual = config.frameworks.individual;

const file = (over: Partial<EvidenceDocument> = {}): EvidenceDocument => ({
  id: 'd1',
  name: 'ID_front.pdf',
  contentType: 'application/pdf',
  size: 120_000,
  path: 'c1/iddoc/d1-ID_front.pdf',
  uploadedBy: 'Tebogo Sithole',
  uploadedAt: '2026-03-12T09:00:00Z',
  ...over,
});

const told = {
  purpose: 'Retirement planning',
  expectedPayments: 'Monthly debit order from own account',
  expectedValue: 'Under R250 000',
  sourceOfFunds: 'Salary or wages',
  sourceOfWealth: 'Sale of a business in 2019',
};

/** The record as it stood when the report was signed off. */
const thenRecord = (): SubjectRecord =>
  record({
    requirements: {
      iddoc: {
        status: 'done',
        evidence: 'Document on file: ID_front.pdf',
        recordedBy: 'Tebogo Sithole',
        recordedAt: '2026-03-12',
        documents: [file()],
      },
    },
    closeMonitoring: true,
  });

function snapshotOf(base: RiskReport, then: SubjectRecord): ReportSnapshot {
  return {
    takenAt: '2026-11-21T10:00:00Z',
    rmcpVersion: base.rmcpVersion,
    retentionYears: 8,
    relationship: relationshipOf(base),
    closeMonitoring: then.closeMonitoring,
    requirements: requirementRows(individual, base.band, then, base).map(
      ({ documents, ...row }) => ({
        ...row,
        documents: (documents ?? []).map((d) => ({ name: d.name, uploadedAt: d.uploadedAt })),
      }),
    ),
  };
}

const frozenReport = () => {
  const base = report({ relationship: told });
  return { ...base, snapshot: snapshotOf(base, thenRecord()) };
};

/** A year later: more evidence, a different purpose, monitoring switched off. */
const todayRecord = (): SubjectRecord =>
  record({
    purpose: 'Changed since',
    closeMonitoring: false,
    requirements: {
      iddoc: {
        status: 'done',
        evidence: 'Replaced in 2027',
        recordedBy: 'Someone',
        recordedAt: '2027-06-01',
        documents: [file(), file({ id: 'd2', name: 'ID_2027.pdf', uploadedAt: '2027-06-01' })],
      },
      addr: {
        status: 'done',
        evidence: 'Added in 2027',
        recordedBy: 'x',
        recordedAt: '2027-06-01',
      },
    },
  });

describe('a report with a frozen copy', () => {
  it('shows requirements, documents and the relationship as they stood at sign-off', () => {
    const m = buildReportModel(frozenReport(), individual, person(), {
      record: todayRecord(),
      retentionYears: 5,
    });
    expect(m.frozen).toBe(true);
    expect(m.requirementsNote).toBe(
      'Requirements, evidence and the relationship are shown as they stood on 21 Nov 2026, when the report was approved. Anything added later is on the person’s record, not here.',
    );
    const row = (id: string) => m.requirements.find((r) => r.id === id);
    expect(row('iddoc')?.evidenceText).toContain('Document on file: ID_front.pdf');
    expect(row('iddoc')?.documentsText).toBe('ID_front.pdf, uploaded 12 Mar 2026');
    expect(row('addr')?.evidenceText).toBe('Outstanding');
    expect(row('purpose')?.evidenceText).toContain('Recorded in RR-2026-0042');
    expect(row('sow')?.status).toBe('done');
    expect(row('monitor')).toMatchObject({
      status: 'done',
      evidence: 'Closer monitoring is switched on',
    });
    const pair = (label: string) => m.relationship.find((p) => p.label === label)?.value;
    expect(pair('Purpose of the relationship')).toBe('Retirement planning');
    expect(pair('Source of funds')).toBe('Salary or wages');
    expect(pair('Source of wealth')).toBe('Sale of a business in 2019');
    expect(pair('Closer monitoring')).toBe('Switched on');
    // The retention period is the one in force at sign-off.
    expect(m.recordKeeping).toContain('at least 8 years');
    expect(JSON.stringify(m.requirements)).not.toContain('2027');
  });

  it('prints the frozen line and document names on the page and in the PDF, without a link', async () => {
    const frozen = frozenReport();
    const m = buildReportModel(frozen, individual, person(), { record: todayRecord() });
    const { container } = render(<ReportSheets model={m} page={3} />);
    expect(screen.getByText(/shown as they stood on 21 Nov 2026/)).toBeDefined();
    expect(screen.getByText('Documents: ID_front.pdf, uploaded 12 Mar 2026')).toBeDefined();
    expect(container.querySelector('a')).toBeNull();
    expect(screen.queryByText(/Prepared and approved by the same person/)).toBeNull();

    const text = (
      await buildReportPdf(frozen, individual, person(), { record: todayRecord() })
    ).output();
    // Cells wrap in the PDF, so look for the parts.
    expect(text).toContain('ID_front.pdf');
    expect(text).not.toContain('ID_2027.pdf');
    expect(text).toContain('as they stood on 21 Nov 2026');
  });
});

describe('a report finalised before records were frozen', () => {
  it('falls back to the record as it is today and says so', async () => {
    const m = buildReportModel(report(), individual, person(), { record: todayRecord() });
    expect(m.frozen).toBe(false);
    expect(m.requirementsNote).toBe(
      'Requirements shown as they stand today; this report predates frozen records.',
    );
    expect(m.requirements.find((r) => r.id === 'iddoc')?.documentsText).toBe(
      'ID_front.pdf, uploaded 12 Mar 2026; ID_2027.pdf, uploaded 1 Jun 2027',
    );
    expect(m.relationship[0].value).toBe('Changed since');
    expect(m.recordKeeping).toContain('at least 5 years');

    render(<ReportSheets model={m} page={3} />);
    expect(screen.getByText(/this report predates frozen records/)).toBeDefined();
    const text = (
      await buildReportPdf(report(), individual, person(), { record: todayRecord() })
    ).output();
    expect(text).toContain('this report predates frozen records');
  });

  it('says a stopped report keeps no frozen record', () => {
    const m = buildReportModel(report({ status: 'stopped' }), individual, person());
    expect(m.requirementsNote).toMatch(/not signed off keeps no frozen record/);
  });

  it('reads the purpose from the report itself when it has one', () => {
    const m = buildReportModel(report({ relationship: told }), individual, person(), {
      record: todayRecord(),
    });
    expect(m.relationship[0].value).toBe('Retirement planning');
    expect(m.requirements.find((r) => r.id === 'sof')?.evidenceText).toContain(
      'Recorded in RR-2026-0042',
    );
  });
});

describe('sign-off by one person', () => {
  it('says so in the sign-off section and in the PDF', async () => {
    const same = report({ finalisedBy: 'Shawn Francisco', approvedBy: 'Shawn Francisco' });
    const m = buildReportModel(same, individual, person());
    expect(m.signOffNote).toBe('Prepared and approved by the same person.');
    render(<ReportSheets model={m} page={3} />);
    expect(screen.getByText('Prepared and approved by the same person.')).toBeDefined();
    expect((await buildReportPdf(same, individual, person())).output()).toContain(
      'Prepared and approved by the same person.',
    );
  });

  it('says nothing when two people signed, or when no approval was needed', () => {
    expect(buildReportModel(report(), individual, person()).signOffNote).toBe('');
    expect(
      buildReportModel(
        report({ approvedAt: '', approvedBy: '', finalisedBy: 'Shawn Francisco' }),
        individual,
        person(),
      ).signOffNote,
    ).toBe('');
  });
});

describe('what the report asks about the relationship', () => {
  const draft = (over: Partial<RiskReport> = {}) =>
    report({ status: 'draft', manualBand: '', band: null, ...over });
  const about = (r: RiskReport) =>
    finaliseBlockers(r, individual).filter((b) => /purpose|source of/i.test(b));

  it('blocks a client report without a purpose or source of funds, naming the step', () => {
    expect(about(draft())).toEqual([
      'The purpose of the relationship is not recorded. Add it on step 2 (Identity).',
      'The source of funds is not recorded. Add it on step 2 (Identity).',
    ]);
    expect(about(draft({ relationship: { ...told, sourceOfWealth: '' } }))).toEqual([]);
  });

  it('asks for the source of wealth when the rating is High', () => {
    const high = draft({ manualBand: 'high', relationship: { ...told, sourceOfWealth: ' ' } });
    expect(about(high)).toEqual([
      'The source of wealth is not recorded. A High rating or a politically exposed person needs it: add it on step 2 (Identity).',
    ]);
    expect(about(draft({ manualBand: 'high', relationship: told }))).toEqual([]);
  });

  it('does not ask staff', () => {
    expect(about(draft({ subjectKind: 'staff' }))).toEqual([]);
  });

  it('reads an old report with no block, or a partial one, as empty strings', () => {
    expect(relationshipOf({})).toEqual({
      purpose: '',
      expectedPayments: '',
      expectedValue: '',
      sourceOfFunds: '',
      sourceOfWealth: '',
    });
    expect(relationshipOf({ relationship: { purpose: 'x' } }).sourceOfFunds).toBe('');
  });
});

describe('documents on the live checklist', () => {
  it('do not hide what a report proves, and do not count as a status', () => {
    const live = record({
      requirements: {
        id: { status: 'todo', evidence: '', recordedBy: '', recordedAt: '', documents: [file()] },
      },
    });
    const row = checklistRows(individual, 'high', live, report()).find((r) => r.id === 'id');
    expect(row).toMatchObject({ status: 'done', source: 'report' });
    expect(row?.documents).toHaveLength(1);

    const alone = checklistRows(individual, 'low', live, null).find((r) => r.id === 'id');
    expect(alone).toMatchObject({ status: 'todo', source: 'none' });
    expect(alone?.documents).toHaveLength(1);
  });
});
