/** Sample data and a render helper shared by the Configuration, Screening lists and Automation tests. */
import type { ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { vi } from 'vitest';
import {
  defaultRmcpConfig,
  type RmcpConfig,
  type RmcpVersionSummary,
  type ScreeningAlert,
  type StoredList,
} from '../../../../../../shared/compliance';
import type { RmcpState } from '../../api';
import type { CompliancePages } from '../../pages';
import type { Person } from '../../subjects';

export function liveConfig(over: Partial<RmcpConfig> = {}): RmcpConfig {
  return {
    ...defaultRmcpConfig(),
    status: 'live',
    version: '1.0',
    approvedAt: '2026-10-01T09:00:00.000Z',
    approvedBy: 'Shawn Francisco',
    changeSummary: 'First version.',
    ...over,
  };
}

export function draftConfig(over: Partial<RmcpConfig> = {}): RmcpConfig {
  return {
    ...defaultRmcpConfig(),
    status: 'draft',
    version: '1.1',
    updatedAt: '2026-11-20T09:00:00.000Z',
    ...over,
  };
}

export const VERSIONS: RmcpVersionSummary[] = [
  {
    version: '1.0',
    status: 'live',
    approvedAt: '2026-10-01T09:00:00.000Z',
    approvedBy: 'Shawn Francisco',
    changeSummary: 'First version.',
  },
  {
    version: '0.9',
    status: 'replaced',
    approvedAt: '2026-06-01T09:00:00.000Z',
    approvedBy: '',
    changeSummary: '',
  },
];

/** A firm with one approved version and no draft. */
export function liveState(over: Partial<RmcpState> = {}): RmcpState {
  return { live: liveConfig(), draft: null, versions: VERSIONS, ...over };
}

export function makeList(over: Partial<StoredList> = {}): StoredList {
  return {
    id: 'un',
    name: 'UN Security Council list',
    publisher: 'United Nations',
    type: 'sanctions',
    required: true,
    editable: false,
    versionDate: '2026-11-20',
    entries: 1234,
    chunks: 1,
    versionKey: 'k1',
    history: [
      {
        versionDate: '2026-11-20',
        entries: 1234,
        added: 12,
        removed: 3,
        fileName: 'consolidated.xml',
        uploadedBy: 'Shawn Francisco',
        uploadedAt: '2026-11-20T10:00:00.000Z',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
    ...over,
  };
}

export function makeAlert(over: Partial<ScreeningAlert> = {}): ScreeningAlert {
  return {
    id: 'a1',
    subjectId: 'c1',
    subjectName: 'Thandi Nkosi',
    listId: 'un',
    listName: 'UN Security Council list',
    listType: 'sanctions',
    entryName: 'Thandiwe Nkosi',
    score: 91,
    details: 'Listed 2019',
    status: 'open',
    reason: '',
    decidedBy: '',
    createdAt: '2026-11-21T08:00:00.000Z',
    updatedAt: '2026-11-21T08:00:00.000Z',
    ...over,
  };
}

export function makePerson(over: Partial<Person> = {}): Person {
  return {
    id: 'c1',
    kind: 'individual',
    name: 'Thandi Nkosi',
    email: '',
    idNumber: '8001015009087',
    passportNumber: '',
    dateOfBirth: '1980-01-01',
    nationality: '',
    address: '',
    city: '',
    country: '',
    occupation: '',
    roleLabel: 'Client',
    adviserId: '',
    proofOfAddressOnFile: false,
    ...over,
  };
}

/** `count` people: clients first, then one staff member when there is room. */
export function makePeople(count: number): Person[] {
  return Array.from({ length: count }, (_, i) =>
    i === count - 1 && count > 1
      ? makePerson({ id: 's1', kind: 'staff', name: 'Sam Staff', idNumber: '', dateOfBirth: '' })
      : makePerson({ id: `c${i + 1}`, name: `Client ${i + 1}` }),
  );
}

export function peopleResult(people: Person[], isLoading = false) {
  return {
    people,
    byId: new Map(people.map((p) => [p.id, p])),
    staffName: () => '',
    isLoading,
    clientsFailed: false,
    staffFailed: false,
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

export function renderScreen(ui: ReactElement, path = '/admin?module=compliance') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Type into a text, date or number field. */
export function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

export const button = (name: string | RegExp) => screen.getByRole('button', { name });
export const click = (name: string | RegExp) => fireEvent.click(button(name));
