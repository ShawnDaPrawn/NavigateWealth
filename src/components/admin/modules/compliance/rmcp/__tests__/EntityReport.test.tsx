/** The finished report for a company or a trust: on screen, as a model and as a PDF. */
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ComplianceEntity, RiskReport } from '../../../../../../shared/compliance';
import { ReportSheets } from '../report/ReportDocument';
import { buildReportModel, reportFileName } from '../report/reportModel';
import { buildReportPdf } from '../report/reportPdf';
import { liveConfig } from './b2Fixtures';
import {
  VERIFIED,
  completeCompany,
  lowestAnswers,
  makeEntity,
  makeRelated,
} from './entityFixtures';
import { makeReport } from './reportFixtures';

const config = liveConfig();
const company = config.frameworks.company;

/** The company as it stood when the report was signed off. */
const frozen = (): ComplianceEntity =>
  completeCompany({
    taxNumber: '9012345678',
    relatedPersons: [
      makeRelated({
        id: 'a',
        fullName: 'Ayanda Zulu',
        roles: ['shareholder', 'director', 'acting'],
        idNumber: '8001015009087',
        percentage: 60,
        holding: 'direct',
        ...VERIFIED,
      }),
      makeRelated({
        id: 'b',
        fullName: 'Bongi Khumalo',
        roles: ['shareholder'],
        percentage: 40,
        holding: 'direct',
        pep: true,
        pepCategory: 'Domestic politically exposed person',
        notVerifiedReason: 'Certified copy requested',
      }),
      makeRelated({ id: 'c', fullName: 'Cebo Dube', roles: ['director'] }),
    ],
  });

const finished = (over: Partial<RiskReport> = {}): RiskReport => {
  const entity = frozen();
  const answers = lowestAnswers(config, 'company');
  // The politically exposed question, answered to match the record.
  answers.k4 = 1;
  return makeReport({
    id: 'r5',
    number: 'RR-2026-0050',
    subjectId: 'e1',
    subjectKind: 'company',
    subjectName: 'Acme Trading (Pty) Ltd',
    status: 'finalised',
    step: 4,
    rmcpVersion: '3.2',
    answers,
    score: 7,
    scoreBand: 'low',
    band: 'medium',
    pepCategory: 'Domestic politically exposed person (Bongi Khumalo, shareholder or member)',
    finalisedAt: '2026-11-21T08:00:00Z',
    finalisedBy: 'Tebogo Sithole',
    approvedAt: '2026-11-22T08:00:00Z',
    approvedBy: 'Shawn Francisco',
    approvalNote: 'Source of wealth is documented.',
    nextReviewOn: '2028-11-22',
    entity: {
      confirmed: true,
      documentType: 'CIPC registration certificate (CoR14.3)',
      documentSeenOn: '2026-11-20',
      notes: '',
      confirmedBy: 'Tebogo Sithole',
      confirmedAt: '2026-11-20T09:00:00Z',
    },
    screening: {
      ranAt: '2026-11-20T09:05:00Z',
      ranBy: 'Tebogo Sithole',
      lists: [
        {
          listId: 'un',
          name: 'UN list',
          type: 'sanctions',
          versionDate: '2026-11-18',
          entries: 1012,
          hits: 1,
        },
      ],
      screened: [
        { personId: '', name: 'Acme Trading (Pty) Ltd', role: 'Company' },
        { personId: 'a', name: 'Ayanda Zulu', role: 'Shareholder or member, Director' },
        { personId: 'b', name: 'Bongi Khumalo', role: 'Shareholder or member' },
      ],
      hits: [
        {
          id: 'h1',
          listId: 'un',
          listType: 'sanctions',
          entryName: 'Bongani Kumalo',
          matchedName: 'Bongi Khumalo',
          score: 88,
          dob: '',
          reference: '',
          details: '',
          notes: [],
          decision: 'cleared',
          reason: 'Different date of birth',
          decidedBy: 'Tebogo Sithole',
          decidedAt: '2026-11-20T09:10:00Z',
          concerns: { personId: 'b', name: 'Bongi Khumalo', role: 'Shareholder or member' },
        },
      ],
    },
    snapshot: {
      takenAt: '2026-11-22T08:00:00Z',
      rmcpVersion: '3.2',
      retentionYears: 7,
      relationship: {
        purpose: 'Employee benefits',
        expectedPayments: 'Monthly debit order',
        expectedValue: 'R250 000 to R1 million',
        sourceOfFunds: 'Trading income',
        sourceOfWealth: 'Retained profits from trading',
      },
      closeMonitoring: false,
      requirements: [],
      entity,
    },
    ...over,
  });
};

describe('buildReportModel for a company', () => {
  it('describes the entity, its ownership and each person’s identity and screening', () => {
    const m = buildReportModel(finished(), company, null);
    expect(m.entityKind).toBe('company');
    expect(m.eyebrow).toBe('Company risk report');
    expect(m.name).toBe('Acme Trading (Pty) Ltd');
    expect(m.subtitle).toBe('Private company · 2015/123456/07 · New client');
    expect(m.summary).toContain('Acme Trading (Pty) Ltd is rated medium risk');
    expect(m.summary).toContain('at least medium');
    expect(m.lowestAllowed).toBe('medium');
    expect(m.tiles.map((t) => [t.label, t.value])).toEqual([
      ['Company details', 'Confirmed'],
      ['Beneficial owners', '2 identified'],
      ['Sanctions', 'Clear'],
      [
        'Politically exposed',
        'Yes: Domestic politically exposed person (Bongi Khumalo, shareholder or member)',
      ],
      ['Adverse media', 'Not run'],
    ]);

    expect(m.identityTitle).toBe('Company details');
    const details = Object.fromEntries(m.identity.map((p) => [p.label, p.value]));
    expect(details).toMatchObject({
      'Registered name': 'Acme Trading (Pty) Ltd',
      'Trading name': 'Acme',
      'Registration number': '2015/123456/07',
      'Type of entity': 'Private company',
      'Listed on an exchange': 'No',
      'Document seen': 'CIPC registration certificate (CoR14.3)',
      'Details confirmed': '20 Nov 2026 by Tebogo Sithole, document seen 20 Nov 2026',
    });
    expect(m.identityNote).toContain('There is no connection to CIPC');
    expect(m.identityNote).not.toContain('Home Affairs');

    const o = m.ownership!;
    expect(o.basis).toBe('Natural persons holding 5% or more');
    expect(o.gaps).toEqual([]);
    expect(o.note).toContain('as they stood on 22 Nov 2026, when the report was approved');
    expect(o.rows).toHaveLength(3);
    expect(o.rows[0]).toMatchObject({
      name: 'Ayanda Zulu · ID 800101 •••• •• •',
      roles: 'Shareholder or member, Director, Acts on behalf of the company',
      holding: '60% directly',
      beneficialOwner: 'Yes: Holds 60% directly',
      identity: 'Verified: Smart ID card, 20 Nov 2026, Shawn Francisco',
      screening: 'No match',
      exposure: '',
    });
    expect(o.rows[1]).toMatchObject({
      beneficialOwner: 'Yes: Holds 40% directly',
      identity: 'Not verified: Certified copy requested',
      identityTone: 'warn',
      screening: 'Possible match ruled out',
      exposure: 'Politically exposed: Domestic politically exposed person',
    });
    // A director added to the record but not part of the screening run.
    expect(o.rows[2]).toMatchObject({
      beneficialOwner: '',
      screening: 'Not screened on this report',
      screeningTone: 'warn',
    });
    expect(JSON.stringify(m)).not.toContain('8001015009087 ');

    expect(m.decisions[0].entry).toBe(
      'Bongani Kumalo (listed as Bongi Khumalo) · about Bongi Khumalo (shareholder or member)',
    );
    expect(m.screeningNote).toContain('The company and 2 related people were screened');
    expect(m.requirementsNote).toContain('on the company’s record, not here');
    expect(m.relationship[0].value).toBe('Employee benefits');
    expect(reportFileName(m)).toBe('Risk report RR-2026-0050 Acme Trading Pty Ltd.pdf');
  });

  it('prints the people frozen with the report, not the record as it is today', () => {
    const today = makeEntity({
      name: 'Renamed Ltd',
      relatedPersons: [makeRelated({ fullName: 'Someone New', roles: ['director'] })],
    });
    const m = buildReportModel(finished(), company, null, { entity: today });
    expect(m.name).toBe('Acme Trading (Pty) Ltd');
    expect(m.ownership!.rows.map((r) => r.name)).not.toContain('Someone New');
  });

  it('reads the record as it stands for a report that was never signed off', () => {
    const today = frozen();
    const draft = finished({ status: 'stopped', snapshot: undefined, band: null, score: null });
    const m = buildReportModel(draft, company, null, { entity: today });
    expect(m.ownership!.note).toContain('as its record stands today');
    expect(m.ownership!.rows).toHaveLength(3);
    const gone = buildReportModel(draft, company, null);
    expect(gone.ownership).toBeNull();
    expect(gone.identity[0].value).toBe('The company record could not be found.');
    expect(gone.tiles[1]).toMatchObject({ value: 'Record not found', tone: 'bad' });
  });

  it('words a trust as a trust', () => {
    const trust = makeEntity(
      {
        beneficiariesDetermined: 'The founder’s descendants',
        relatedPersons: [
          makeRelated({
            id: 'f',
            fullName: 'Ayanda Zulu',
            roles: ['founder', 'trustee'],
            ...VERIFIED,
          }),
        ],
      },
      'trust',
    );
    const report = finished({
      subjectKind: 'trust',
      subjectId: 't1',
      subjectName: trust.name,
      answers: lowestAnswers(config, 'trust'),
      pepCategory: '',
      band: 'low',
      screening: null,
    });
    report.snapshot = { ...report.snapshot!, entity: trust };
    const m = buildReportModel(report, config.frameworks.trust, null);
    expect(m.eyebrow).toBe('Trust risk report');
    expect(m.identityTitle).toBe('Trust details');
    expect(m.identityNote).toContain('the Master’s Office');
    expect(m.identity.map((p) => p.label)).toContain('How beneficiaries are determined');
    expect(m.ownership!.basis).toBe(
      'Founder, trustees, named beneficiaries and anyone with control',
    );
    expect(m.ownership!.rows[0]).toMatchObject({
      beneficialOwner: 'Yes: Founder, Trustee',
      screening: 'Not screened',
    });
  });
});

describe('the finished report on screen', () => {
  it('shows the entity details and the ownership and control table', () => {
    render(<ReportSheets model={buildReportModel(finished(), company, null)} page={2} />);
    expect(screen.getByText('Company details')).toBeTruthy();
    expect(screen.queryByText('Photo compared with the person')).toBeNull();
    expect(screen.getByText('Ownership and control')).toBeTruthy();
    const table = within(screen.getByRole('table', { name: 'Ownership and control' }));
    expect(table.getAllByRole('row')).toHaveLength(4);
    expect(table.getByText('Yes: Holds 60% directly')).toBeTruthy();
    expect(
      table.getByText('Politically exposed: Domestic politically exposed person'),
    ).toBeTruthy();
    expect(table.getByText('Possible match ruled out')).toBeTruthy();
    expect(table.getByText('Not screened on this report')).toBeTruthy();
    expect(screen.getByText(/Natural persons holding 5% or more/)).toBeTruthy();
    expect(screen.getByText(/There is no connection to CIPC/)).toBeTruthy();
  });

  it('titles the summary for a company', () => {
    render(<ReportSheets model={buildReportModel(finished(), company, null)} page={0} />);
    expect(screen.getByText('Company risk report')).toBeTruthy();
    expect(screen.getAllByText(/Acme Trading \(Pty\) Ltd/).length).toBeGreaterThan(0);
    expect(screen.getByText('Beneficial owners')).toBeTruthy();
  });
});

describe('the finished report as a PDF', () => {
  it('carries the entity details and the ownership table, with ID numbers masked', async () => {
    const text = (await buildReportPdf(finished(), company, null)).output();
    for (const expected of [
      'Company risk report',
      'Company details',
      'Ownership and control',
      'BENEFICIAL OWNER',
      // Table cells wrap, so the longer values are checked by their first words.
      'Yes: Holds 60%',
      'Bongi Khumalo',
      'Possible match',
      '2015/123456/07',
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain('8001015009087');
    expect(text).not.toContain('Photo compared with the person');
  });
});
