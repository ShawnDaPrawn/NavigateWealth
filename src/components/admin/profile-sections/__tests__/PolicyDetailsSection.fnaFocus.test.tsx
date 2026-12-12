/**
 * Publishing an FNA lands the adviser on that category's FNA list, with the
 * new FNA highlighted. From outside the drawer (the intake hand-off) that
 * arrives as `fnaFocus`; PolicyDetailsSection must open the right category and
 * hand the list-open + highlight props to that category only.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { MemoryRouter, useLocation } from 'react-router';
import type { ReactElement } from 'react';

vi.mock('../../../../shared/api/clientPolicies', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../shared/api/clientPolicies')>();
  return {
    ...actual,
    clientPoliciesQueryOptions: (clientId: string) => ({
      queryKey: ['policies', clientId],
      queryFn: async () => [
        { id: 'p1', categoryId: 'risk_planning' },
        { id: 'p2', categoryId: 'retirement_pre' },
        { id: 'p3', categoryId: 'retirement_post' },
      ],
    }),
  };
});

function Location() {
  return <output data-testid="search">{useLocation().search}</output>;
}
function render(ui: ReactElement, url = '/') {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[url]}>
      {ui}
      <Location />
    </MemoryRouter>,
  );
}

// Like the real tab, it reads the open-on-mount props once, as it opens.
vi.mock('../PolicyCategoryTab', async () => {
  const { useState } = await import('react');
  return {
    PolicyCategoryTab: (live: {
      categorySubtabId: string;
      openFNAListOnMount?: boolean;
      openAddPolicyOnMount?: boolean;
      highlightFnaId?: string;
      clientDisplayName?: string;
      policyCount?: number;
    }) => {
      const [props] = useState(live);
      return (
        <div
          data-testid={`category-${props.categorySubtabId}`}
          data-client-name={props.clientDisplayName ?? ''}
          data-policy-count={live.policyCount ?? ''}
        >
          {props.openAddPolicyOnMount
            ? 'add-policy form open'
            : props.openFNAListOnMount
              ? props.highlightFnaId
                ? `FNA list open, highlighting ${props.highlightFnaId}`
                : 'FNA list open'
              : 'policies'}
        </div>
      );
    },
  };
});
vi.mock('../PolicyOverviewTab', () => ({
  PolicyOverviewTab: (props: {
    onRunFNA: (id: string) => void;
    onAddPolicy: (id: string) => void;
    onViewDetails: (id: string) => void;
  }) => (
    <div data-testid="overview">
      <button onClick={() => props.onAddPolicy('medical-aid')}>overview add</button>
      <button onClick={() => props.onRunFNA('retirement')}>overview fna</button>
      <button onClick={() => props.onViewDetails('tax-planning')}>overview open</button>
    </div>
  ),
}));

const { PolicyDetailsSection } = await import('../PolicyDetailsSection');
const { FNA_POLICY_CATEGORY } = await import('../../modules/fna/fnaPolicyCategory');

const CLIENT = { id: 'client-1', firstName: 'Thandi', lastName: 'Nkosi' };

describe('PolicyDetailsSection FNA focus', () => {
  it('opens on the overview without a focus', () => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />);
    expect(screen.getByTestId('overview')).toBeTruthy();
  });

  it('shows the categories as a rail with counts, the open one in the address', async () => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />);
    const rail = screen.getByRole('navigation', { name: 'Policy categories' });
    // On a phone the rail scrolls in its own row; without min-w-0 it widened
    // the page to every category's width (found at 390px, 2026-12-11).
    expect(rail.className).toContain('min-w-0');
    await waitFor(() => expect(rail.textContent).toContain('Retirement planning2'));
    expect(rail.textContent).toContain('Risk planning1');
    fireEvent.click(screen.getByRole('button', { name: /Medical aid/ }));
    expect(await screen.findByTestId('category-medical-aid')).toBeTruthy();
    expect(screen.getByTestId('search').textContent).toBe('?pcat=medical-aid');
  });

  // The owner dropped "Compare all policies" (2026-12-12): the rail ends in the
  // one thing that matters across categories, the report.
  it('has no "Compare all policies"; the rail ends in "Download report"', () => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />, '/?pcat=compare');
    const rail = screen.getByRole('navigation', { name: 'Policy categories' });
    expect(screen.queryByRole('button', { name: /Compare/ })).toBeNull();
    expect(rail.textContent).not.toContain('Across all');
    expect(screen.getByRole('button', { name: 'Download report' })).toBeTruthy();
    // An old link to the comparison opens the overview.
    expect(screen.getByTestId('overview')).toBeTruthy();
  });

  it('opens another category on its policies, not on the view left open in the last one', async () => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />, '/?pcat=risk-planning&pview=fnas');
    await screen.findByTestId('category-risk-planning');
    fireEvent.click(screen.getByRole('button', { name: /Medical aid/ }));
    expect(await screen.findByTestId('category-medical-aid')).toBeTruthy();
    expect(screen.getByTestId('search').textContent).toBe('?pcat=medical-aid');
  });

  it('gives each category its policy count, for the view switch', async () => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />, '/?pcat=retirement');
    const tab = await screen.findByTestId('category-retirement');
    await waitFor(() => expect(tab.getAttribute('data-policy-count')).toBe('2'));
  });

  it.each([
    ['overview add', 'medical-aid', 'add-policy form open'],
    ['overview fna', 'retirement', 'FNA list open'],
    ['overview open', 'tax-planning', 'policies'],
  ])('the overview\'s "%s" opens %s with %s', async (button, category, shown) => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />);
    fireEvent.click(screen.getByRole('button', { name: button }));
    expect((await screen.findByTestId(`category-${category}`)).textContent).toBe(shown);
  });

  // The FNA wizard and the FNA list read the client's name from here; without
  // it the wizard header said only "Draft" (found 2026-12-11).
  it.each(['risk-planning', 'medical-aid', 'retirement', 'investments', 'tax-planning'])(
    'gives the %s category the client name',
    async (category) => {
      render(<PolicyDetailsSection selectedClient={CLIENT} />, `/?pcat=${category}`);
      const tab = await screen.findByTestId(`category-${category}`);
      expect(tab.getAttribute('data-client-name')).toBe('Thandi Nkosi');
    },
  );

  it('opens a category from the rail plainly, after the overview asked for the form', async () => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />);
    fireEvent.click(screen.getByRole('button', { name: 'overview add' }));
    await screen.findByTestId('category-medical-aid');
    fireEvent.click(screen.getByRole('button', { name: /Portfolio overview/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Medical aid/ }));
    expect((await screen.findByTestId('category-medical-aid')).textContent).toBe('policies');
  });

  it('opens the category named in the address', async () => {
    render(<PolicyDetailsSection selectedClient={CLIENT} />, '/?pcat=tax-planning');
    expect(await screen.findByTestId('category-tax-planning')).toBeTruthy();
  });

  it.each(Object.entries(FNA_POLICY_CATEGORY))(
    'a published %s FNA opens %s on its FNA list',
    async (_type, categorySubtabId) => {
      render(
        <PolicyDetailsSection
          selectedClient={CLIENT}
          fnaFocus={{ categorySubtabId, fnaId: 'fna-9' }}
        />,
      );
      expect((await screen.findByTestId(`category-${categorySubtabId}`)).textContent).toBe(
        'FNA list open, highlighting fna-9',
      );
    },
  );
});
