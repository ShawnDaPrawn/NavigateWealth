import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ComplianceModule } from '../ComplianceModule';
import { complianceHref } from '../pages';

vi.mock('../api', () => ({
  complianceApi: {
    overview: vi.fn(async () => ({
      rmcp: { liveVersion: '1.0', approvedAt: '2026-11-01', hasDraft: false },
      reports: { total: 4, drafts: 1, awaitingApproval: 2, stopped: 1, overdue: 0, dueSoon: 0 },
      ratings: { low: 1, medium: 0, high: 0, staff: 0 },
      openAlerts: 3,
      lists: [],
      registerAttention: [],
      obligations: { overdue: 0, upcoming: [] },
    })),
  },
}));
vi.mock('../overview/OverviewTab', () => ({ OverviewTab: () => <div>overview screen</div> }));
vi.mock('../rmcp/RmcpTab', () => ({
  RmcpTab: ({ pages }: { pages: { reportId: string | null } }) => (
    <div>rmcp screen {pages.reportId ? `report ${pages.reportId}` : 'lists'}</div>
  ),
}));
vi.mock('../registers/RegistersTab', () => ({
  RegistersTab: () => <div>registers screen</div>,
}));
vi.mock('../LegalTab', () => ({ default: () => <div>legal screen</div> }));
vi.mock('../FormsTab', () => ({ default: () => <div>forms screen</div> }));

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <ComplianceModule />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ComplianceModule', () => {
  it('opens on the Overview with all five tabs', () => {
    renderAt('/admin?module=compliance');
    expect(screen.getByRole('heading', { level: 1, name: 'Compliance' })).toBeDefined();
    for (const name of ['Overview', 'Registers', 'Legal', 'Forms']) {
      expect(screen.getByRole('tab', { name })).toBeDefined();
    }
    expect(screen.getByRole('tab', { name: /RMCP/ })).toBeDefined();
    expect(screen.getByText('overview screen')).toBeDefined();
  });

  it('counts what is waiting on the RMCP tab', async () => {
    renderAt('/admin?module=compliance');
    // 2 awaiting approval + 1 stopped + 3 open alerts
    expect(await screen.findByRole('tab', { name: /RMCP\s*6/ })).toBeDefined();
  });

  it('opens the tab named in the address and switches tabs', async () => {
    renderAt('/admin?module=compliance&tab=registers');
    expect(screen.getByText('registers screen')).toBeDefined();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Legal' }));
    expect(await screen.findByText('legal screen')).toBeDefined();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Forms' }));
    expect(await screen.findByText('forms screen')).toBeDefined();
  });

  it('steps the header and tabs aside while a form or the builder is open', async () => {
    for (const page of ['form=f1', 'build=f1']) {
      const view = renderAt(`/admin?module=compliance&tab=forms&${page}`);
      expect(await screen.findByText('forms screen')).toBeDefined();
      expect(screen.queryByRole('heading', { level: 1, name: 'Compliance' })).toBeNull();
      expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
      view.unmount();
    }
  });

  it('steps the header and tabs aside while a report is open', () => {
    renderAt('/admin?module=compliance&tab=rmcp&report=r1');
    expect(screen.getByText('rmcp screen report r1')).toBeDefined();
    expect(screen.queryByRole('heading', { level: 1, name: 'Compliance' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Overview' })).toBeNull();
  });
});

describe('complianceHref', () => {
  it('builds links other modules can use', () => {
    expect(complianceHref({})).toBe('/admin?module=compliance');
    expect(complianceHref({ tab: 'rmcp', report: 'r1' })).toBe(
      '/admin?module=compliance&tab=rmcp&report=r1',
    );
    expect(
      complianceHref({ tab: 'rmcp', rview: 'people', subject: { kind: 'staff', id: 'p1' } }),
    ).toBe('/admin?module=compliance&tab=rmcp&rview=people&subject=staff%3Ap1');
    expect(complianceHref({ tab: 'registers', register: 'gifts' })).toBe(
      '/admin?module=compliance&tab=registers&register=gifts',
    );
  });
});
