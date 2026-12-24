import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@/utils/api';
import { communicationApi } from '../../../communication';
import { AskVascoPortalTab } from '../AskVascoPortalTab';
import { AddClientPage } from '../AddClientPage';
import { ClientFieldRepository } from '../ClientFieldRepository';
import { UserGroupManager } from '../UserGroupManager';
import { KeyInspectorTab } from '../KeyInspectorTab';
import { ClientProfileContactCard } from '../clientProfile/ClientProfileContactCard';
import { useClientProfile } from '../clientProfile/clientProfileHook';
import { ComposeForm } from '../communication/ComposeForm';
import { HistoryDialog } from '../communication/HistoryDialog';
import { downloadClientOverviewPDF } from '../overview/clientOverviewPdfExport';

const recalculate = vi.hoisted(() => vi.fn());
vi.mock('../../../client-keys', () => ({
  useClientKeys: () => ({ data: { keys: [] } }),
  useRecalculateClientKeys: () => ({ mutate: recalculate }),
}));
vi.mock('../../../communication', () => ({
  communicationApi: { getGroups: vi.fn(async () => []), createGroup: vi.fn() },
}));
vi.mock('@/utils/supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'test' } } }) },
  }),
}));
vi.mock('@/utils/api', () => ({
  APIError: class extends Error {},
  api: {
    get: vi.fn(async (path: string) =>
      path.endsWith('status') ? { configured: true } : { sessions: [] },
    ),
  },
}));
vi.mock('@/utils/api/client', () => ({
  api: {
    get: vi.fn(async () => ({ success: true, snapshots: [{ date: '2026-03-01', netWorth: 50 }] })),
  },
}));
vi.mock('../../api', () => ({
  getClientProfileQueryOptions: (id: string) => ({
    queryKey: ['profile', id],
    queryFn: async () => ({ email: 'contact@example.test' }),
  }),
}));
const client = {
  id: 'c1',
  firstName: 'Maya',
  lastName: 'Nkosi',
  preferredName: 'Maya',
  email: 'maya@example.test',
  idNumber: '1234567890123',
  applicationStatus: 'approved',
  createdAt: '2026-01-01',
  deleted: false,
  suspended: false,
};
// Chat scrolls on the next animation frame. Keep the jsdom fallback installed
// through unmount so that queued frames can finish even after a tab change.
const nativeScroll = Object.getOwnPropertyDescriptor(HTMLDivElement.prototype, 'scrollTo');
afterAll(() => {
  if (nativeScroll) Object.defineProperty(HTMLDivElement.prototype, 'scrollTo', nativeScroll);
  else Reflect.deleteProperty(HTMLDivElement.prototype, 'scrollTo');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('loads the bulk import page directly and routes back to individual entry or the list', () => {
  const change = vi.fn(),
    close = vi.fn();
  render(
    <MemoryRouter>
      <AddClientPage view="bulk" onViewChange={change} onClientAdded={vi.fn()} onClose={close} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: 'Download template' })).toBeTruthy();
  fireEvent.mouseDown(screen.getByText('Single client'), { button: 0 });
  expect(change).toHaveBeenCalledWith('single');
  fireEvent.click(screen.getByText('Personal clients'));
  expect(close).toHaveBeenCalledOnce();
});

it('searches profile paths case-insensitively and removes unrelated fields', () => {
  render(<ClientFieldRepository open onOpenChange={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText('Search fields...'), {
    target: { value: 'PERSONALINFORMATION.FIRST' },
  });
  expect(screen.getByText('personalInformation.firstName')).toBeTruthy();
  expect(screen.queryByText('personalInformation.lastName')).toBeNull();
});

it('creates a group without assigning any clients', async () => {
  render(<UserGroupManager open onOpenChange={vi.fn()} />);
  fireEvent.change(screen.getByPlaceholderText(/High Net Worth/), {
    target: { value: 'Advisory' },
  });
  fireEvent.click(screen.getByText('Add Group'));
  await waitFor(() =>
    expect(communicationApi.createGroup).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Advisory', clientIds: [] }),
    ),
  );
});

it('offers recalculation for the selected client when policy data is missing', () => {
  render(<KeyInspectorTab selectedClient={client} />);
  expect(screen.getByText('No Key Data Available')).toBeTruthy();
  fireEvent.click(screen.getByText('Recalculate'));
  expect(recalculate).toHaveBeenCalledWith('c1');
});

it('does not request staff chat history and switches to the client-scoped query on selection', async () => {
  const scrollTo = vi.fn();
  HTMLDivElement.prototype.scrollTo = scrollTo;
  const queryClient = new QueryClient();
  const { rerender } = render(
    <QueryClientProvider client={queryClient}>
      <AskVascoPortalTab selectedClient={{ ...client, profile: { role: 'admin' } }} />
    </QueryClientProvider>,
  );
  expect(screen.getByText(/not available for staff accounts/)).toBeTruthy();
  expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('/sessions?'));
  rerender(
    <QueryClientProvider client={queryClient}>
      <AskVascoPortalTab selectedClient={client} />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith('/ai-advisor/admin/sessions?clientUserId=c1'),
  );
  expect(screen.getByText('No saved chats yet.')).toBeTruthy();
  await waitFor(() =>
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'auto' })),
  );
});

it('keeps mandatory portal delivery when email and its copy fields are switched off', () => {
  render(
    <ComposeForm
      clientId="c1"
      clientFirstName="Maya"
      clientLastName="Nkosi"
      clientEmail={client.email}
      onSend={vi.fn()}
      isSending={false}
      onViewHistory={vi.fn()}
    />,
  );
  expect(screen.getByPlaceholderText(/colleague@example/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Send Email'));
  expect(screen.queryByPlaceholderText(/colleague@example/)).toBeNull();
  const portal = screen.getByLabelText(/Publish to Portal/);
  expect(portal.hasAttribute('disabled')).toBe(true);
  expect(portal.getAttribute('aria-checked')).toBe('true');
});

it('uses the provider outcome even if the legacy delivery flag is set and searches message bodies', () => {
  const log = {
    id: 'a',
    subject: 'Renewal',
    category: 'General',
    created_at: '2026-03-01',
    body: 'School fees',
    read: true,
    sent_via_email: true,
    email_status: 'rejected' as const,
  };
  render(
    <HistoryDialog
      inline
      open
      onOpenChange={vi.fn()}
      communications={[
        log,
        { ...log, id: 'b', subject: 'Other', body: 'Policy', email_status: 'sent' },
      ]}
      isLoading={false}
      onDelete={vi.fn()}
      onViewDetail={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText(/Search subject/), { target: { value: 'FEES' } });
  expect(screen.getByText('Email rejected')).toBeTruthy();
  expect(screen.queryByText('Other')).toBeNull();
  expect(screen.queryByText('Email')).toBeNull();
});

it('keeps emergency contact fields separate from the client’s own contact details', async () => {
  function ContactCard() {
    const { state, actions } = useClientProfile(client);
    return <ClientProfileContactCard state={state} actions={actions} />;
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ContactCard />
    </QueryClientProvider>,
  );
  await screen.findByDisplayValue('contact@example.test');
  const contacts = {
    secondaryEmail: 'secondary@example.test',
    phoneNumber: '0110000001',
    alternativePhone: '0110000002',
    emergencyContactName: 'Sam',
    emergencyContactRelationship: 'Parent',
    emergencyContactPhone: '0110000003',
    emergencyContactEmail: 'parent@example.test',
  };
  for (const [id, value] of Object.entries(contacts)) {
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  }
  expect(screen.getByDisplayValue('contact@example.test').id).toBe('email');
  fireEvent.change(screen.getByDisplayValue('contact@example.test'), {
    target: { value: 'new@example.test' },
  });
  expect(screen.getByDisplayValue('new@example.test').id).toBe('email');
  for (const [id, value] of Object.entries(contacts)) {
    expect(screen.getByDisplayValue(value).id).toBe(id);
  }
});

it('masks the identity number, maps snapshot history and forwards report errors', async () => {
  const queryClient = new QueryClient();
  const { result } = renderHook(() => useClientProfile(client), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.state.loading).toBe(false));
  const request = vi.fn(
    async (_url: string, _options: RequestInit) =>
      new Response(JSON.stringify({ error: 'Report unavailable' }), { status: 503 }),
  );
  vi.stubGlobal('fetch', request);
  await expect(
    downloadClientOverviewPDF({
      client,
      profile: result.current.state.profileData,
      age: null,
      allPolicies: [],
      categories: [],
      gapAnalysis: [],
      fnaStatuses: [],
      actionItems: [],
      grossMonthly: 0,
      grossAnnual: 0,
      netMonthly: 0,
      totalAllPremiums: 0,
      totalLifeCover: 0,
      totalSevereIllness: 0,
      totalDisability: 0,
      retirementCurrentValue: 0,
      investmentCurrentValue: 0,
      totalAssets: 50,
      totalLiabilities: 0,
      netWorth: 50,
      premiumToIncomeRatio: 0,
      retirementSavingsRate: 0,
      totalMonthlyDebt: 0,
      healthScore: 0,
      subScores: {
        risk: 0,
        medicalAid: 0,
        retirement: 0,
        investments: 0,
        estatePlanning: 0,
        overall: 0,
        hasData: {
          risk: false,
          medicalAid: false,
          retirement: false,
          investments: false,
          estatePlanning: false,
        },
      },
      kpiValues: [],
      cashflowData: {
        grossIncome: 0,
        netIncome: 0,
        riskPremiums: 0,
        medicalPremiums: 0,
        retirementPremiums: 0,
        investmentPremiums: 0,
        employeePremiums: 0,
        debtPayments: 0,
      },
      insuranceCoverageItems: [],
      assetAllocationData: {
        assets: [
          { value: 50, type: 'Cash' },
          { value: 0, type: 'Other' },
        ],
        retirementValue: 0,
        investmentValue: 0,
      },
      categoryKPIs: [],
      documentChecklist: [],
    }),
  ).rejects.toThrow('Report unavailable');
  const payload = String(request.mock.calls[0][1].body);
  expect(payload).not.toContain(client.idNumber);
  expect(JSON.parse(payload)).toMatchObject({
    profile: { maskedIdNumber: '123456****23' },
    netWorthHistory: [{ netWorth: 50 }],
    assetAllocation: [{ type: 'Cash', value: 50 }],
  });
});
