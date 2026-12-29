/* eslint-disable react-refresh/only-export-components */
/** Shared fixtures and a render helper for the Overview and Registers tests. */
import type { ReactElement } from 'react';
import { render } from '@testing-library/react';
import { useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import { DataRouter } from '@/test/DataRouter';
import type {
  ComplianceOverview,
  Obligation,
  RegisterEntry,
  RiskReport,
} from '../../../../../../shared/compliance';
import type { CompliancePages } from '../../pages';

function Location() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

export function renderScreen(ui: ReactElement, url = '/admin?module=compliance') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <DataRouter initialEntries={[url]}>
        {ui}
        <Location />
      </DataRouter>
    </QueryClientProvider>,
  );
}

export function fakePages(over: Partial<CompliancePages> = {}): CompliancePages {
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
    ...over,
  };
}

export const overviewFixture = (over: Partial<ComplianceOverview> = {}): ComplianceOverview => ({
  rmcp: { liveVersion: '1.2', approvedAt: '2026-08-18', hasDraft: false },
  reports: { total: 0, drafts: 0, awaitingApproval: 0, stopped: 0, overdue: 0, dueSoon: 0 },
  ratings: { low: 0, medium: 0, high: 0, staff: 0 },
  openAlerts: 0,
  lists: [],
  registerAttention: [],
  obligations: { overdue: 0, upcoming: [] },
  ...over,
});

export const reportFixture = (over: Partial<RiskReport>): RiskReport =>
  ({
    id: 'r1',
    number: 'RR-2026-0001',
    subjectId: 'c1',
    subjectKind: 'individual',
    subjectName: 'Thandi Mokoena',
    status: 'draft',
    step: 0,
    band: null,
    createdByName: 'Megan Jacobs',
    createdAt: '2026-11-20T08:00:00.000Z',
    finalisedAt: '',
    nextReviewOn: '',
    history: [],
    ...over,
  }) as RiskReport;

export const obligationFixture = (over: Partial<Obligation> = {}): Obligation => ({
  id: 'o1',
  regulator: 'FIC',
  name: 'Review and approve the RMCP',
  frequency: 'Every 12 months',
  owner: 'Key individual',
  nextDue: '',
  lastDone: '',
  evidence: '',
  ...over,
});

export const entryFixture = (
  registerId: string,
  id: string,
  values: Record<string, string>,
): RegisterEntry => ({
  id,
  registerId,
  values,
  createdBy: 'u1',
  createdByName: 'Shawn Francisco',
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-11-01T09:00:00.000Z',
});

/** Capabilities for the mocked `useCurrentUserPermissions`. */
export const access = {
  caps: new Set(['view', 'create', 'edit', 'delete', 'approve']),
  all() {
    this.caps = new Set(['view', 'create', 'edit', 'delete', 'approve']);
  },
  only(...caps: string[]) {
    this.caps = new Set(caps);
  },
};
