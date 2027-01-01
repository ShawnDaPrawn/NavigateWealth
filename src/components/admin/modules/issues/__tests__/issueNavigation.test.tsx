import { fireEvent, renderWithQueryClient, screen } from '@/test/utils';
import { expect, it, vi } from 'vitest';

import { Suspense } from 'react';
import { MemoryRouter } from 'react-router';
import { summarizeQualityIssues } from '@/shared/quality/qualityIssues';
import { IssuesModule, preloadIssuesModule } from '..';

const { load } = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock('../api', () => ({
  fetchQualityIssuesSnapshot: load,
  fetchIssueOverview: async () => ({}),
}));

vi.mock('../../personnel/shell', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true }),
}));

it('preloads the module without fetching data and retains the last report after refresh failure', async () => {
  load
    .mockResolvedValueOnce({
      generatedAt: new Date().toISOString(),
      branch: '433/merge',
      issues: [],
      summary: summarizeQualityIssues([]),
    })
    .mockRejectedValueOnce(new Error('Offline'));
  await preloadIssuesModule();
  expect(load).not.toHaveBeenCalled();
  renderWithQueryClient(
    <MemoryRouter>
      <Suspense fallback={<p>Opening issues</p>}>
        <IssuesModule />
      </Suspense>
    </MemoryRouter>,
  );
  expect(await screen.findByText('PR #433')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText("Couldn't refresh issues.")).toBeTruthy();
  expect(screen.getByText('PR #433')).toBeTruthy();
  expect(load).toHaveBeenCalledTimes(2);
});
