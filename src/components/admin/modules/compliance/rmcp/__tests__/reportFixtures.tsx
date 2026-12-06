/** Sample data and a render helper shared by the report screens' tests. */
import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import {
  defaultRmcpConfig,
  emptyAdverseMedia,
  emptyIdentity,
  type RiskReport,
  type RmcpConfig,
  type ScreeningHit,
} from '../../../../../../shared/compliance';
import type { CompliancePages } from '../../pages';
import type { Person } from '../../subjects';

export function liveConfig(over: Partial<RmcpConfig> = {}): RmcpConfig {
  return { ...defaultRmcpConfig(), status: 'live', version: '1.0', ...over };
}

/** Every question of the individual framework answered with its first (lowest) answer. */
export function allAnswers(config: RmcpConfig = liveConfig()): Record<string, number> {
  return Object.fromEntries(
    config.frameworks.individual.factors.flatMap((f) => f.questions.map((q) => [q.id, 0])),
  );
}

export function makeReport(over: Partial<RiskReport> = {}): RiskReport {
  return {
    id: 'r1',
    number: 'RR-2026-0001',
    subjectId: 'c1',
    subjectKind: 'individual',
    subjectName: 'Thandi Nkosi',
    status: 'draft',
    step: 0,
    rmcpVersion: '1.0',
    answers: {},
    prefilled: [],
    identity: emptyIdentity(),
    screening: null,
    adverseMedia: emptyAdverseMedia(),
    score: null,
    scoreBand: null,
    band: null,
    manualBand: '',
    note: '',
    createdBy: 'u1',
    createdByName: 'Shawn Francisco',
    createdAt: '2026-11-20T08:00:00.000Z',
    updatedAt: '2026-11-21T08:00:00.000Z',
    reason: 'New client',
    finalisedAt: '',
    finalisedBy: '',
    approvedAt: '',
    approvedBy: '',
    approvalNote: '',
    nextReviewOn: '',
    history: [],
    ...over,
  };
}

export function makePerson(over: Partial<Person> = {}): Person {
  return {
    id: 'c1',
    kind: 'individual',
    name: 'Thandi Nkosi',
    email: 'thandi@example.com',
    idNumber: '8001015009087',
    passportNumber: '',
    dateOfBirth: '1980-01-01',
    nationality: 'South African',
    address: '12 Long Street, Cape Town',
    city: 'Cape Town',
    country: 'South Africa',
    occupation: 'Engineer',
    roleLabel: 'Client',
    adviserId: '',
    proofOfAddressOnFile: false,
    ...over,
  };
}

export function makeHit(over: Partial<ScreeningHit> = {}): ScreeningHit {
  return {
    id: 'h1',
    listId: 'pep-1',
    listType: 'pep',
    entryName: 'Thandiwe P. Nkosi',
    matchedName: 'Thandi Nkosi',
    score: 86,
    dob: '1971',
    reference: 'PEP-77',
    details: 'Member of a mayoral committee',
    notes: ['Date of birth differs'],
    decision: 'open',
    reason: '',
    decidedBy: '',
    decidedAt: '',
    ...over,
  };
}

export function makePages(): CompliancePages {
  return {
    reportId: null,
    subject: null,
    listId: null,
    registerId: null,
    openReport: vi.fn(),
    openSubject: vi.fn(),
    openList: vi.fn(),
    openRegister: vi.fn(),
    openRmcp: vi.fn(),
    openOverview: vi.fn(),
    openTab: vi.fn(),
    close: vi.fn(),
  };
}

export function renderScreen(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}
