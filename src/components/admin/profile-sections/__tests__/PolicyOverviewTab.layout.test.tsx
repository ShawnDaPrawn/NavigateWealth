/**
 * Portfolio overview — one way into each category, no button wall.
 *
 * The overview used to give every one of seven categories its own card with
 * "Open FNA" and a violet "Add policy", whether it held policies or not, and
 * both buttons only switched to the category. Pinned here: a category with
 * policies is a card with its table and "Open"; the categories without
 * policies share one card, a row each with "Add policy"; the FNA is a status
 * that opens the category's FNA list; and no "Open FNA" button is left.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { makeTestQueryClient } from '@/test/utils';

const mockGet = vi.fn();
vi.mock('@/utils/api', () => ({
  api: { get: (...args: unknown[]) => mockGet(...args) },
}));

// Risk has a published FNA; medical aid has none; the rest have no FNA type
// in this test.
vi.mock('../fna-config', () => ({
  hasFNASupport: (id: string) => id === 'risk-planning' || id === 'medical-aid',
  getFNAConfig: (id: string) =>
    id === 'risk-planning'
      ? {
          getLatestPublished: async () => ({
            id: 'fna-1',
            status: 'published',
            publishedAt: '2026-12-05T08:00:00Z',
          }),
        }
      : id === 'medical-aid'
        ? { getLatestPublished: async () => null }
        : null,
}));

import { PolicyOverviewTab } from '../PolicyOverviewTab';

function respond(url: string) {
  if (url === '/integrations/schemas/batch') {
    return Promise.resolve({
      schemas: { risk_planning: { fields: [{ id: 'cover', name: 'Life Cover', type: 'text' }] } },
    });
  }
  if (url.startsWith('/integrations/policies?')) {
    return Promise.resolve({
      policies: [
        { id: 'p-risk', categoryId: 'risk_planning', providerName: 'Acme Life', data: {} },
        // Only a sub-category: the employee-benefits card still counts it.
        { id: 'p-eb', categoryId: 'employee_benefits_risk', providerName: 'Group Co', data: {} },
      ],
    });
  }
  return Promise.reject(new Error(`unexpected request ${url}`));
}

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockImplementation(respond);
});

function renderOverview() {
  const handlers = { onRunFNA: vi.fn(), onAddPolicy: vi.fn(), onViewDetails: vi.fn() };
  render(
    <QueryClientProvider client={makeTestQueryClient()}>
      <PolicyOverviewTab clientId="client-1" showComparison={false} {...handlers} />
    </QueryClientProvider>,
  );
  return handlers;
}

describe('PolicyOverviewTab layout', () => {
  it('gives a category with policies a card with its table and one "Open"', async () => {
    const { onViewDetails } = renderOverview();
    const risk = await screen.findByRole('region', { name: 'Risk Planning' });
    expect(await within(risk).findByText('Acme Life')).toBeTruthy();
    fireEvent.click(within(risk).getByRole('button', { name: 'Open' }));
    expect(onViewDetails).toHaveBeenCalledWith('risk-planning');
    expect(within(risk).queryByRole('button', { name: /Add policy/ })).toBeNull();
  });

  it('counts a category by its sub-categories too', async () => {
    renderOverview();
    const eb = await screen.findByRole('region', { name: 'Employee Benefits' });
    expect(await within(eb).findByText('Group Co')).toBeTruthy();
  });

  it('lists the categories without policies in one card, each with "Add policy"', async () => {
    const { onAddPolicy, onViewDetails } = renderOverview();
    const empty = await screen.findByRole('region', { name: 'Categories with no policies' });
    const rows = within(empty).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Medical Aid'),
      expect.stringContaining('Retirement Planning'),
      expect.stringContaining('Investment Planning'),
      expect.stringContaining('Tax Planning'),
      expect.stringContaining('Estate Planning'),
    ]);
    // No separate card for an empty category.
    expect(screen.queryByRole('region', { name: 'Medical Aid' })).toBeNull();
    fireEvent.click(within(empty).getByRole('button', { name: 'Add policy: Tax Planning' }));
    expect(onAddPolicy).toHaveBeenCalledWith('tax-planning');
    fireEvent.click(within(empty).getByRole('button', { name: 'Estate Planning' }));
    expect(onViewDetails).toHaveBeenCalledWith('estate-planning');
  });

  it('shows the FNA as a status that opens the FNA list, never an "Open FNA" button', async () => {
    const { onRunFNA } = renderOverview();
    const published = await screen.findByRole('button', {
      name: /Risk Planning: FNA published 05 Dec 2026/,
    });
    expect(await screen.findByRole('button', { name: /Medical Aid: No FNA yet/ })).toBeTruthy();
    fireEvent.click(published);
    expect(onRunFNA).toHaveBeenCalledWith('risk-planning');
    expect(screen.queryByRole('button', { name: 'Open FNA' })).toBeNull();
    // One violet button at most on the overview: none of the category actions.
    expect(document.querySelectorAll('.ds-btn-primary')).toHaveLength(0);
  });

  // "Download report" is Policy details' (it makes the policy summary PDF);
  // the overview only places it beside the title and no longer prints.
  it('shows the header action it is given, and no print button of its own', async () => {
    const { rerender } = render(
      <QueryClientProvider client={makeTestQueryClient()}>
        <PolicyOverviewTab clientId="client-1" showComparison={false} />
      </QueryClientProvider>,
    );
    await screen.findByRole('region', { name: 'Risk Planning' });
    expect(screen.queryByRole('button', { name: 'Download report' })).toBeNull();

    rerender(
      <QueryClientProvider client={makeTestQueryClient()}>
        <PolicyOverviewTab
          clientId="client-1"
          showComparison={false}
          headerAction={<button type="button">Download report</button>}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Download report' })).toBeTruthy();
  });
});
