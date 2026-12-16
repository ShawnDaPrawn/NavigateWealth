/**
 * To-Do › Renewals: the scanner previews before it creates, calls the To-Do
 * scan route, and counts tasks in words that agree with the number.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const post = vi.hoisted(() => vi.fn());
vi.mock('../../../../../../utils/api', () => ({ api: { post } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { RenewalAlertScanner } from '../RenewalAlertScanner';

const candidate = (over: Record<string, unknown> = {}) => ({
  clientId: 'c1',
  clientName: 'Lee Day',
  policyId: 'p1',
  providerName: 'Discovery',
  categoryLabel: 'Risk Planning',
  policyNumber: 'DL1',
  inceptionDate: '2019-12-20',
  nextAnniversary: '2026-12-20',
  daysUntil: 4,
  renewalTag: 'p1:2026-12-20',
  alreadyHasTask: false,
  ...over,
});

const result = (dryRun: boolean, created: number) => ({
  success: true,
  dryRun,
  daysAhead: 60,
  summary: {
    totalPoliciesScanned: 10,
    candidatesFound: 2,
    tasksToCreate: dryRun ? 1 : 0,
    skippedExisting: 1,
    tasksCreated: created,
  },
  candidates: [
    candidate({ alreadyHasTask: !dryRun }),
    candidate({ policyId: 'p2', alreadyHasTask: true }),
  ],
});

beforeEach(() => {
  post.mockReset();
});

describe('RenewalAlertScanner', () => {
  it('previews, then creates through the To-Do scan after confirming', async () => {
    post.mockResolvedValueOnce(result(true, 0)).mockResolvedValueOnce(result(false, 1));
    render(<RenewalAlertScanner />);
    fireEvent.click(screen.getByRole('button', { name: /Preview scan/ }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/tasks/renewal-alerts/scan', {
        daysAhead: 60,
        dryRun: true,
      }),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Create 1 task' }));
    expect(await screen.findByText('1 renewal already has a task and is skipped.')).toBeTruthy();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('This creates 1 task on the To-Do board');
    fireEvent.click(screen.getAllByRole('button', { name: 'Create 1 task' }).at(-1)!);
    await waitFor(() =>
      expect(post).toHaveBeenLastCalledWith('/tasks/renewal-alerts/scan', {
        daysAhead: 60,
        dryRun: false,
      }),
    );
    expect(await screen.findByText('1 task created')).toBeTruthy();
  });
});
