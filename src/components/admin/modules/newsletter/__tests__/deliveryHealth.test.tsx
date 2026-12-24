import { fireEvent, renderWithQueryClient, screen } from '@/test/utils';
import { expect, it, vi } from 'vitest';

import { toast } from 'sonner';
import { waitFor } from '@testing-library/react';
import { DeliveryHealthCard } from '../components/DeliveryHealthCard';
import { newsletterKeys } from '../hooks/queryKeys';
import type { NewsletterDashboardSummary } from '../types';

const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../api', () => ({ newsletterStudioApi: { process: run } }));
vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const summary: NewsletterDashboardSummary = {
  subscribers: { total: 12, active: 10, pending: 2, unsubscribed: 0 },
  campaigns: {
    total: 3,
    draft: 2,
    awaitingReview: 0,
    scheduled: 0,
    active: 1,
    finished: 0,
    cancelled: 0,
  },
  delivery: { totalSent: 0, totalFailed: 0, totalRead: 0 },
  recentCampaigns: [],
  processor: {
    mode: 'manual',
    lastRunAt: null,
    lastCronRunAt: null,
    lastSuccessAt: null,
    lastError: null,
    lastHeartbeatAt: null,
    activeCampaignCount: 1,
    processedInLastRun: 0,
    sentInLastRun: 0,
    failedInLastRun: 0,
  },
  listCount: 1,
};

it('opens the missing scheduler warning without granting a read-only user a run button', () => {
  renderWithQueryClient(<DeliveryHealthCard summary={summary} canRun={false} />);
  expect(screen.getByText('Scheduled sends need the delivery job')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Run a delivery pass now' })).toBeNull();
  fireEvent.click(screen.getByText('Background delivery'));
  expect(screen.queryByText('Scheduled sends need the delivery job')).toBeNull();
});

it.each([
  [{ sent: 4, failed: 2, errors: [] }, 'success', 'Delivery pass complete — 4 sent, 2 failed'],
  [
    { sent: 4, failed: 2, errors: ['Rate limited'] },
    'warning',
    'Delivery pass finished with a problem: Rate limited',
  ],
  [{ sent: 0, failed: 0, errors: [] }, 'info', 'Nothing is waiting to be sent'],
] as const)(
  'reports delivery outcomes and refreshes campaign data for %j',
  async (result, level, message) => {
    run.mockResolvedValueOnce({ ...result, campaignsProcessed: 0, promotedScheduled: 0 });
    const { queryClient } = renderWithQueryClient(<DeliveryHealthCard summary={summary} canRun />);
    const key = newsletterKeys.studioDashboard();
    queryClient.setQueryData(key, summary);
    fireEvent.click(screen.getByRole('button', { name: 'Run a delivery pass now' }));
    await waitFor(() => expect(toast[level]).toHaveBeenCalledWith(message));
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  },
);
