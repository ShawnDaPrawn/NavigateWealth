/**
 * IssueActivity — how often an issue happens and to whom.
 *
 * issues/api is mocked: no HTTP. The chart itself is not drawn in jsdom (it
 * has no size), so these read the table that carries the same numbers for a
 * screen reader.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, within } from '@/test/utils';
import { emptyIssueInsights, type IssueInsights } from '@/shared/quality/issueInsights';
import type { QualityIssue } from '../../types';

vi.mock('@/components/admin/modules/issues/api', () => ({
  fetchIssueInsights: vi.fn(),
  fetchIssueOverview: vi.fn(),
  fetchIssueEvents: vi.fn(),
}));

import { fetchIssueInsights } from '@/components/admin/modules/issues/api';
import { IssueActivity } from '../IssueActivity';

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const issue: QualityIssue = {
  id: 'issue-1',
  fingerprint: 'runtime-client:typeerror:calendar',
  source: 'runtime-client',
  category: 'runtime',
  priority: 'medium',
  severity: 'error',
  status: 'open',
  title: 'Calendar crashed',
  message: 'Calendar crashed',
  firstSeenAt: hoursAgo(72),
  lastSeenAt: hoursAgo(2),
  occurrences: 12,
};

const daily = Array.from({ length: 90 }, (_, index) => ({
  t: new Date(Date.UTC(2026, 8, 8 + index)).toISOString().slice(0, 10),
  n: index === 89 ? 4 : 0,
}));
const hourly = Array.from({ length: 24 }, (_, index) => ({
  t: new Date(Date.UTC(2026, 11, 5, 11 + index)).toISOString(),
  n: index === 23 ? 3 : 0,
}));

const insights: IssueInsights = {
  ...emptyIssueInsights(),
  total: 1234,
  events24h: 3,
  events14d: 40,
  users: 5,
  signedOutEvents: 2,
  firstEventAt: '2026-11-20T08:00:00Z',
  lastEventAt: hoursAgo(2),
  hourly,
  daily,
  breakdowns: {
    browser: [
      { value: 'Chrome', n: 30 },
      { value: '', n: 4 },
    ],
    release: [{ value: '99003363aa11bb22cc33dd44ee55ff6677889900', n: 34 }],
  },
};

function renderActivity() {
  return renderWithQueryClient(<IssueActivity issue={issue} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchIssueInsights).mockResolvedValue(insights);
});

describe('IssueActivity', () => {
  it('asks for the insights of this issue', async () => {
    renderActivity();
    await screen.findByText('Events over time');
    expect(fetchIssueInsights).toHaveBeenCalledWith(issue.fingerprint);
  });

  it('shows the headline figures', async () => {
    renderActivity();
    expect(await screen.findByText(/^1.?234$/)).toBeTruthy();
    expect(screen.getByText('since 20 Nov 2026')).toBeTruthy();
    expect(screen.getByText('40 in the last 14 days')).toBeTruthy();
    expect(screen.getByText('signed in, plus 2 signed-out events')).toBeTruthy();
  });

  it('charts fourteen days by default and switches period', async () => {
    renderActivity();
    const table = await screen.findByRole('table', { name: 'Events in the last 14 days' });
    expect(within(table).getAllByRole('row')).toHaveLength(15);
    expect(within(table).getByRole('row', { name: /6 Dec 2026 4/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '24 hours' }));
    const day = screen.getByRole('table', { name: 'Events in the last 24 hours' });
    expect(within(day).getAllByRole('row')).toHaveLength(25);

    fireEvent.click(screen.getByRole('button', { name: '90 days' }));
    const quarter = screen.getByRole('table', { name: 'Events in the last 90 days' });
    expect(within(quarter).getAllByRole('row')).toHaveLength(91);
  });

  it('breaks the events down, and says when a value was not recorded', async () => {
    renderActivity();
    const browser = await screen.findByRole('table', { name: 'Browser' });
    expect(within(browser).getByRole('row', { name: /Chrome 30/ })).toBeTruthy();
    expect(within(browser).getByRole('row', { name: /Not recorded 4/ })).toBeTruthy();

    const release = screen.getByRole('table', { name: 'Release' });
    const cell = within(release).getByRole('rowheader', { name: '9900336' });
    expect(cell.getAttribute('title')).toBe('99003363aa11bb22cc33dd44ee55ff6677889900');
    expect(screen.queryByRole('table', { name: 'Device' })).toBeNull();
  });

  it('says so when no event has been recorded, without drawing an empty chart', async () => {
    vi.mocked(fetchIssueInsights).mockResolvedValue(emptyIssueInsights());
    renderActivity();
    expect(await screen.findByText('No events recorded')).toBeTruthy();
    expect(screen.queryByText('Events over time')).toBeNull();
  });

  it('offers a retry when the figures cannot be loaded', async () => {
    vi.mocked(fetchIssueInsights).mockRejectedValueOnce(new Error('boom'));
    renderActivity();
    expect(await screen.findByText("Couldn't load this issue's activity")).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(await screen.findByText('Events over time')).toBeTruthy();
  });
});
