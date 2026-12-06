/** Sample records for the report, people and per-person screens' tests. */
import {
  defaultRmcpConfig,
  emptyAdverseMedia,
  emptySubjectRecord,
  type RiskReport,
  type RmcpConfig,
  type SubjectRecord,
} from '../../../../../../shared/compliance';
import type { CompliancePages } from '../../pages';
import type { Person } from '../../subjects';

export function liveConfig(): RmcpConfig {
  const config = defaultRmcpConfig();
  return {
    ...config,
    version: '3.2',
    status: 'live',
    approvedAt: '2026-08-19T08:00:00Z',
    approvedBy: 'Shawn Francisco',
    settings: { ...config.settings, approver: 'Shawn Francisco', retentionYears: 7 },
  };
}

export const person = (over: Partial<Person> = {}): Person => ({
  id: 'c1',
  kind: 'individual',
  name: 'Thandi Nkosi',
  email: 'thandi@example.com',
  idNumber: '8001015009087',
  passportNumber: '',
  dateOfBirth: '1980-01-01',
  nationality: 'South African',
  address: '12 Vilakazi Street, Soweto',
  city: 'Johannesburg',
  country: 'South Africa',
  occupation: 'Engineer',
  roleLabel: 'Client',
  adviserId: 's1',
  proofOfAddressOnFile: true,
  ...over,
});

export const staffPerson = (over: Partial<Person> = {}): Person =>
  person({
    id: 's1',
    kind: 'staff',
    name: 'Tebogo Sithole',
    email: 'tebogo@example.com',
    idNumber: '',
    roleLabel: 'Financial adviser',
    adviserId: '',
    ...over,
  });

/** A finalised, high-rated client report with one of everything on it. */
export const report = (over: Partial<RiskReport> = {}): RiskReport => ({
  id: 'r1',
  number: 'RR-2026-0042',
  subjectId: 'c1',
  subjectKind: 'individual',
  subjectName: 'Thandi Nkosi',
  status: 'finalised',
  step: 4,
  rmcpVersion: '3.2',
  answers: {
    q1: 1,
    q2: 0,
    q3: 1,
    q4: 0,
    q5: 1,
    q6: 0,
    q7: 0,
    q8: 1,
    q9: 0,
    q10: 0,
    q11: 1,
    q12: 1,
  },
  prefilled: [],
  identity: {
    method: 'manual',
    idType: 'sa-id',
    idNumber: '8001015009087',
    idNumberValid: true,
    documentSeen: 'Smart ID card, original',
    photoCompared: true,
    namesMatch: true,
    address: '12 Vilakazi Street, Soweto',
    proofOfAddress: 'Municipal account, Oct 2026',
    notes: '',
    verifiedBy: 'Tebogo Sithole',
    verifiedAt: '2026-11-20T09:00:00Z',
  },
  screening: {
    ranAt: '2026-11-20T09:05:00Z',
    ranBy: 'Tebogo Sithole',
    lists: [
      {
        listId: 'l1',
        name: 'UN Security Council consolidated list',
        type: 'sanctions',
        versionDate: '2026-11-18',
        entries: 1012,
        hits: 0,
      },
      {
        listId: 'l2',
        name: 'Domestic prominent influential persons',
        type: 'pep',
        versionDate: '2026-11-02',
        entries: 4310,
        hits: 1,
      },
    ],
    hits: [
      {
        id: 'h1',
        listId: 'l2',
        listType: 'pep',
        entryName: 'Thandiwe Nkosi',
        matchedName: 'Thandiwe Nkosi',
        score: 91,
        dob: '1966',
        reference: 'PIP-88',
        details: 'Member of a provincial legislature',
        notes: [],
        decision: 'cleared',
        reason: 'Date of birth differs by 14 years',
        decidedBy: 'Tebogo Sithole',
        decidedAt: '2026-11-20T09:10:00Z',
      },
    ],
  },
  adverseMedia: {
    status: 'done',
    skipReason: '',
    ranAt: '2026-11-20T09:20:00Z',
    ranBy: 'Tebogo Sithole',
    error: '',
    findings: [
      {
        id: 'm1',
        title: 'Tender inquiry names director of engineering consultancy',
        source: 'Business Day',
        date: '2023-03-14',
        url: 'https://example.com/a',
        summary: 'A person with this surname gave evidence as a witness.',
        aiView: 'possibly',
        decision: 'dismissed',
        decidedBy: 'Tebogo Sithole',
      },
    ],
  },
  score: 41,
  scoreBand: 'medium',
  band: 'high',
  manualBand: 'high',
  note: 'Raised because the business is cash intensive.',
  createdBy: 'u1',
  createdByName: 'Tebogo Sithole',
  createdAt: '2026-11-20T08:50:00Z',
  updatedAt: '2026-11-21T10:00:00Z',
  reason: 'New client',
  finalisedAt: '2026-11-20T10:00:00Z',
  finalisedBy: 'Tebogo Sithole',
  approvedAt: '2026-11-21T10:00:00Z',
  approvedBy: 'Shawn Francisco',
  approvalNote: 'Source of wealth confirmed from audited accounts.',
  nextReviewOn: '2027-11-21',
  history: [
    { at: '2026-11-20T08:50:00Z', by: 'Tebogo Sithole', what: 'Report started' },
    { at: '2026-11-20T09:05:00Z', by: 'Tebogo Sithole', what: 'Screened against 2 lists' },
    { at: '2026-11-20T10:00:00Z', by: 'Tebogo Sithole', what: 'Sent for approval' },
    {
      at: '2026-11-21T10:00:00Z',
      by: 'Shawn Francisco',
      what: 'Approved: Source of wealth confirmed',
    },
  ],
  ...over,
});

export const staffReport = (over: Partial<RiskReport> = {}): RiskReport =>
  report({
    id: 'r9',
    number: 'RR-2026-0050',
    subjectId: 's1',
    subjectKind: 'staff',
    subjectName: 'Tebogo Sithole',
    answers: { q1: 0, q2: 0, q3: 0, q4: 0, q5: 0, q6: 1, q7: 0, q8: 0, q9: 0 },
    adverseMedia: emptyAdverseMedia(),
    score: 4,
    scoreBand: 'low',
    band: 'low',
    manualBand: '',
    note: '',
    approvedAt: '',
    approvedBy: '',
    approvalNote: '',
    reason: 'Yearly screening',
    ...over,
  });

export const record = (over: Partial<SubjectRecord> = {}): SubjectRecord => ({
  ...emptySubjectRecord('c1', 'individual'),
  purpose: 'Retirement planning',
  expectedPayments: 'Monthly debit order from own account',
  expectedValue: 'Under R250 000',
  requirements: {
    sof: {
      status: 'done',
      evidence: 'Salary, declared by the client',
      recordedBy: 'Tebogo Sithole',
      recordedAt: '2026-11-20',
    },
  },
  ...over,
});

export function fakePages(): CompliancePages {
  const fn = () => () => undefined;
  return {
    reportId: null,
    subject: null,
    listId: null,
    registerId: null,
    openReport: fn(),
    openSubject: fn(),
    openList: fn(),
    openRegister: fn(),
    openRmcp: fn(),
    openOverview: fn(),
    openTab: fn(),
    close: fn(),
  };
}
