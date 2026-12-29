/** Overview → Today: the reports in progress. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { complianceApi } from '../../api';
import {
  access,
  fakePages,
  overviewFixture,
  renderScreen,
  reportFixture,
} from '../../registers/__tests__/harness';
import { OverviewTab } from '../OverviewTab';

vi.mock('../../api', async (original) => ({
  ...(await original<typeof import('../../api')>()),
  complianceApi: {
    overview: vi.fn(),
    reports: vi.fn(),
    lists: vi.fn(),
    screeningHistory: vi.fn(),
  },
}));
vi.mock('../../../personnel', () => ({
  useCurrentUserPermissions: () => ({
    canDo: (_module: string, capability: string) => access.caps.has(capability),
    isSuperAdmin: false,
  }),
}));
vi.mock('../../subjects', () => ({ usePeople: () => ({ people: [], isLoading: false }) }));

const api = vi.mocked(complianceApi);

beforeEach(() => {
  vi.clearAllMocks();
  access.all();
  api.lists.mockResolvedValue({ lists: [], alerts: [] });
  api.screeningHistory.mockResolvedValue({ runs: [], nightly: null });
});

describe('the reports in progress', () => {
  it('shows which report in progress was sent back, before the others', async () => {
    api.overview.mockResolvedValue(overviewFixture());
    api.reports.mockResolvedValue([
      reportFixture({ id: 'rd', status: 'draft', subjectName: 'Draft Person', step: 2 }),
      reportFixture({
        id: 'rb',
        status: 'draft',
        subjectName: 'Returned Person',
        step: 4,
        history: [
          { at: '2026-11-21T10:00:00Z', by: 'Shawn Francisco', what: 'Sent back: Address missing' },
        ],
      }),
    ]);
    renderScreen(<OverviewTab pages={fakePages()} />);
    const inProgress = within(await screen.findByRole('region', { name: 'Reports in progress' }));
    const rows = await inProgress.findAllByRole('listitem');
    expect(rows[0].textContent).toContain('Returned Person');
    expect(rows[0].textContent).toContain('sent back by Shawn Francisco');
    expect(rows[1].textContent).toContain('step 3 of 5: Screening');
  });
});
