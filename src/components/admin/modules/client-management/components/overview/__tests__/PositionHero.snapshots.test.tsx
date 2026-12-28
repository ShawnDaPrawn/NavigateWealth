/** The head of a client's overview: the health score and the saved net worth history. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithQueryClient, screen, waitFor, within } from '@/test/utils';
import type { ClientOverviewData } from '../../clientOverview/useClientOverviewData';
import { PositionHero } from '../PositionHero';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));

const overview = {
  netWorth: 500_000,
  totalAssets: 1_500_000,
  totalLiabilities: 1_000_000,
  allPolicies: [{}, {}, {}, {}],
  totalAllPremiums: 800,
  retirementCurrentValue: 75_000,
  investmentCurrentValue: 25_000,
  grossMonthly: 0,
  premiumToIncomeRatio: 0,
  healthScore: 40,
  kpiValues: [],
  p: {
    assets: [{ type: 'House', value: 1_500_000 }],
    liabilities: [{ type: 'Bond', outstandingBalance: 1_000_000 }],
  },
} as unknown as ClientOverviewData;

const snapshot = (date: string, netWorth: number) => ({
  date,
  netWorth,
  totalAssets: 1_000_000 + netWorth,
  totalLiabilities: 1_000_000,
  monthlyPremiums: 800,
  policyCount: 4,
  createdAt: date,
  createdBy: 'adviser',
});
const words = (element: Element | null) => element?.textContent?.replace(/\s/g, ' ');

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
});

describe('the financial health score', () => {
  const health = (container: HTMLElement) =>
    within(container).getByRole('list', { name: 'Health indicators' }).parentElement!;

  it('gives the score its word and its colour, and says what it counts', () => {
    api.get.mockResolvedValue({ success: true, snapshots: [] });
    const { container } = renderWithQueryClient(
      <PositionHero overview={overview} clientId="client-1" />,
    );
    const card = within(health(container));
    expect(card.getByText('40')).toBeTruthy();
    expect(card.getByText('Needs Work').className).toContain('bad');
    expect(card.getByText(/^Out of 100: cover, needs analyses/)).toBeTruthy();
  });

  it.each([
    ['adviser', 'It takes an income, or a published risk or retirement analysis'],
    ['client', 'It takes your income, or a review with your adviser'],
  ] as const)('shows the %s no number and no red while nothing is known', (audience, note) => {
    api.get.mockResolvedValue({ success: true, snapshots: [] });
    const { container } = renderWithQueryClient(
      <PositionHero
        overview={{ ...overview, healthScore: null }}
        clientId="client-1"
        audience={audience}
      />,
    );
    const card = within(health(container));
    expect(card.getByText('Not enough on file yet').className).not.toMatch(/bad|warn|ok/);
    expect(card.getByText(note)).toBeTruthy();
    expect(card.queryByText(/^\d+$/)).toBeNull();
    expect(card.getAllByText('No data')).toHaveLength(5);
  });
});

describe('net worth snapshots', () => {
  it('draws the saved history and compares today with its oldest entry', async () => {
    api.get.mockResolvedValue({
      success: true,
      snapshots: [snapshot('2026-07-15', 750_000), snapshot('2024-04-15', -500_000)],
    });
    renderWithQueryClient(<PositionHero overview={overview} clientId="client-1" />);
    expect(screen.getByText('Loading saved snapshots')).toBeTruthy();
    expect(await screen.findByText('2 snapshots, last 15 Jul 2026')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Net worth over 2 saved snapshots' })).toBeTruthy();
    expect(words(screen.getByText(/since/))).toBe('+R 1 000 000 since 15 Apr 2024');
  });

  it('saves the balance sheet that is shown, and reads the history again', async () => {
    api.get
      .mockResolvedValueOnce({ success: true, snapshots: [] })
      .mockResolvedValueOnce({ success: true, snapshots: [snapshot('2026-10-15', 500_000)] });
    const stored = Promise.withResolvers<void>();
    api.post.mockReturnValueOnce(stored.promise);
    renderWithQueryClient(<PositionHero overview={overview} clientId="client-1" />);
    expect(await screen.findByText(/Save a snapshot now and then/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save snapshot' }));
    const saving = await screen.findByRole('button', { name: 'Saving' });
    expect(saving.hasAttribute('disabled')).toBe(true);
    stored.resolve();
    expect(await screen.findByText('1 snapshot, last 15 Oct 2026')).toBeTruthy();
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/net-worth-snapshots/client-1', {
      totalAssets: 1_500_000,
      totalLiabilities: 1_000_000,
      netWorth: 500_000,
      policyCount: 4,
      monthlyPremiums: 800,
      retirementValue: 75_000,
      investmentValue: 25_000,
      assetBreakdown: [{ type: 'House', value: 1_500_000 }],
      liabilityBreakdown: [{ type: 'Bond', balance: 1_000_000 }],
    });
  });

  it('says that a snapshot was not saved, and lets the adviser try again', async () => {
    api.get.mockResolvedValue({ success: true, snapshots: [snapshot('2026-10-15', 500_000)] });
    api.post.mockRejectedValue(new Error('Offline'));
    renderWithQueryClient(<PositionHero overview={overview} clientId="client-1" />);
    await screen.findByText('1 snapshot, last 15 Oct 2026');
    fireEvent.click(screen.getByRole('button', { name: 'Save snapshot' }));
    expect(await screen.findByText('The snapshot was not saved. Try again.')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save snapshot' }).hasAttribute('disabled')).toBe(
        false,
      ),
    );
    expect(screen.getByText('1 snapshot, last 15 Oct 2026')).toBeTruthy();
  });
});
