import { expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Shield } from 'lucide-react';
import { DynamicServicePageWrapper } from '../DynamicServicePageWrapper';
import { MainLayout } from '../MainLayout';
import { TopBar } from '../TopBar';
import { ResumeApplicationBanner } from '../ResumeApplicationBanner';
import { PortalPageHeader } from '../../portal/PortalPageHeader';
import { EmptyPolicyState } from '../../portal/EmptyPolicyState';
import { ServiceFnaModal } from '../../portal/ServiceFnaModal';
import { useServiceFnaSection } from '../../portal/useServiceFnaSection';

const { get, user } = vi.hoisted(() => ({
  get: vi.fn(),
  user: { id: 'one', suspended: false, accountStatus: 'approved', role: 'client' },
}));
vi.mock('@/components/portal/home/useClientPlan', () => ({
  clientFromUser: (user: unknown) => user,
  useClientPlanAndOverview: () => ({ plan: null, overview: null }),
}));
vi.mock('../../../utils/api', () => ({ api: { get } }));
vi.mock('../../admin/modules/product-management', () => ({ DEFAULT_SCHEMAS: [] }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, user, logout: vi.fn() }),
}));
vi.mock('../../client/communication/hooks/useCommunications', () => ({
  useCommunications: () => ({ data: [] }),
}));
vi.mock('../../../shared/fna-intake/hooks/useFnaBatchStatus', () => ({
  useFnaBatchStatus: () => ({ data: [] }),
}));
vi.mock('../../client/fna-intake/ClientFNAHub', () => ({
  ClientFNAHub: ({ clientId, fnaType }: { clientId: string; fnaType: string }) => (
    <span>
      {clientId}/{fnaType}
    </span>
  ),
}));
vi.mock('../../../hooks/useIsStandalone', () => ({ useIsStandalone: () => false }));
vi.mock('../../../hooks/useIsArticleBrowserEscape', () => ({
  useIsArticleBrowserEscape: () => false,
}));
afterEach(() => {
  user.suspended = false;
  get.mockReset();
});

it('replaces protected content with the account suspension screen even when navigation is hidden', () => {
  const page = (
    <MemoryRouter>
      <MainLayout showNavAndFooter={false}>Private balances</MainLayout>
    </MemoryRouter>
  );
  user.suspended = true;
  const { unmount } = render(page);
  expect(screen.getByText('Account Suspended')).toBeTruthy();
  expect(screen.queryByText('Private balances')).toBeNull();
  unmount();
  user.suspended = false;
  render(page);
  expect(screen.getByRole('main').textContent).toContain('Private balances');
});

it('directs visitors and returning applicants to their corresponding workflows', () => {
  const { container } = render(
    <MemoryRouter>
      <TopBar />
      <ResumeApplicationBanner />
    </MemoryRouter>,
  );
  expect(container.querySelector('a[href="/get-quote"]')).toBeTruthy();
  expect(screen.getByText('Resume Application').closest('a')?.getAttribute('href')).toBe(
    '/application/personal-client',
  );
});

it('links clients to their adviser and preserves header actions before policies arrive', () => {
  const open = vi.fn();
  render(
    <MemoryRouter>
      <PortalPageHeader
        title="My cover"
        subtitle="Summary"
        actions={<button onClick={open}>Request cover</button>}
      >
        <EmptyPolicyState />
      </PortalPageHeader>
    </MemoryRouter>,
  );
  expect(screen.getByText('My cover')).toBeTruthy();
  expect(screen.getByText('No policies on record yet')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Message your adviser' }).getAttribute('href')).toBe(
    '/communication',
  );
  fireEvent.click(screen.getByText('Request cover'));
  expect(open).toHaveBeenCalledOnce();
});

it('loads the signed-in client’s policies and applies each subcategory schema independently', async () => {
  const action = vi.fn();
  get.mockImplementation(async (path: string) => {
    if (path.endsWith('categoryId=pre'))
      return { fields: [{ id: 'preNumber', name: 'Policy number', type: 'text' }] };
    if (path.endsWith('categoryId=post'))
      return { fields: [{ id: 'code', name: 'Policy number', type: 'text' }] };
    return {
      policies: [
        {
          id: '1',
          categoryId: 'pre',
          providerName: 'Plan A',
          data: { preNumber: 'PRE-08', code: 'wrong' },
        },
        {
          id: '2',
          categoryId: 'post',
          providerName: 'Plan B',
          data: { preNumber: 'PRE-19', code: 'ABC' },
        },
      ],
    };
  });
  render(
    <MemoryRouter>
      <DynamicServicePageWrapper
        categoryId="retirement"
        title="Retirement"
        description="Overview"
        serviceId="retirement-planning"
        themeColor="purple"
        insights={[]}
        quickActions={[{ label: 'Review plan', icon: Shield, onClick: action }]}
        subCategories={[
          { categoryId: 'pre', title: 'Savings' },
          { categoryId: 'post', title: 'Income' },
        ]}
      />
    </MemoryRouter>,
  );
  expect((await screen.findByText('Plan A')).closest('button')?.textContent).toContain(
    'Policy PRE-08',
  );
  expect(screen.getByText('Plan B').closest('button')?.textContent).toContain('ABC');
  expect(screen.queryByText(/wrong/)).toBeNull();
  expect(screen.queryByText(/PRE-19/)).toBeNull();
  expect(get).toHaveBeenCalledWith('/integrations/policies?clientId=one&categoryId=retirement');
  fireEvent.click(screen.getByText('Review plan'));
  expect(action).toHaveBeenCalledOnce();
});

it('says that the policies did not load, not that the client holds nothing', async () => {
  let online = false;
  get.mockImplementation(async (path: string) => {
    if (path.includes('/schemas')) return { fields: [] };
    if (!online) throw new Error('offline');
    return { policies: [{ id: '1', categoryId: 'risk_planning', providerName: 'Plan A' }] };
  });
  render(
    <MemoryRouter>
      <DynamicServicePageWrapper
        categoryId="risk_planning"
        title="Risk management"
        description="Overview"
        serviceId="risk-management"
        themeColor="purple"
        insights={[]}
        quickActions={[]}
      />
    </MemoryRouter>,
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Your policies could not be loaded.',
  );
  expect(screen.queryByText(/You hold nothing/)).toBeNull();

  online = true;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Plan A')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

const analysis = { fnaType: 'risk', title: 'Cover needs', description: 'Supply details' } as const;
function Section({ clientId }: { clientId?: string }) {
  return useServiceFnaSection({ ...analysis, clientId }).topContent;
}
it('withholds analysis until a client is available and routes the same domain to the inline and modal views', () => {
  const { rerender } = render(<Section />);
  expect(screen.queryByText('Cover needs')).toBeNull();
  rerender(<Section clientId="one" />);
  expect(screen.getByText('one/risk')).toBeTruthy();
  const close = vi.fn();
  rerender(<ServiceFnaModal {...analysis} clientId="two" open onClose={close} />);
  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('two/risk');
  expect(screen.queryByText('one/risk')).toBeNull();
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(close).toHaveBeenCalledOnce();
});
