/**
 * Your instructions: what the client asked for, and where it is.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { listChangeRequests } = vi.hoisted(() => ({ listChangeRequests: vi.fn() }));
vi.mock('../changeRequestApi', async (importActual) => ({
  ...(await importActual<typeof import('../changeRequestApi')>()),
  listChangeRequests,
}));

import { YourRequests } from '../YourRequests';

const renderIt = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <YourRequests />
    </QueryClientProvider>,
  );

beforeEach(() => {
  listChangeRequests.mockReset();
});

describe('YourRequests', () => {
  it('shows each request with its policy, the day it was sent and its status', async () => {
    listChangeRequests.mockResolvedValue([
      {
        id: 's1',
        status: 'pending',
        submittedAt: '2026-12-05T09:00:00',
        updatedAt: '2026-12-06T09:00:00',
        holdingId: 'p1',
        serviceLabel: 'Retirement Planning',
        provider: 'Allan Gray',
        productName: 'Retirement Annuity',
        policyNumber: 'AGRA-1',
        changeTypeLabel: 'Bank account change',
      },
    ]);
    renderIt();

    expect(await screen.findByText('Bank account change')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your instructions' })).toBeTruthy();
    expect(screen.getByText('1 in progress')).toBeTruthy();
    expect(screen.getByText('Allan Gray Retirement Annuity')).toBeTruthy();
    expect(screen.getByText('AGRA-1 · Sent 05 Dec 2026')).toBeTruthy();
    expect(screen.getByText('In progress')).toBeTruthy();
  });

  it('says what an instruction is for when none has been sent', async () => {
    listChangeRequests.mockResolvedValue([]);
    renderIt();
    await vi.waitFor(() => expect(listChangeRequests).toHaveBeenCalled());
    expect(screen.getByText('None sent yet')).toBeTruthy();
    expect(screen.getByText(/Ask us to change one of your policies/)).toBeTruthy();
  });
});
