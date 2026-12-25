import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ActionPriorityBar,
  AssetAllocationChart,
  CashflowWaterfallChart,
  InsuranceCoverageChart,
} from '../OverviewCharts';
import { NetWorthHistory } from '../NetWorthHistory';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/utils/api', () => ({ api }));

beforeEach(() => {
  // Give the real SVG charts a measured container in jsdom.
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(720);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('client overview charts', () => {
  const cashflow = {
    grossIncome: 20000,
    netIncome: 15000,
    riskPremiums: 550,
    medicalPremiums: 1200,
    retirementPremiums: 2000,
    investmentPremiums: 1200,
    employeePremiums: 50,
    debtPayments: 3000,
  };
  const life = { riskType: 'life', label: 'Life', existing: 500000, recommended: 1000000 };
  const disability = {
    riskType: 'disability',
    label: 'Disability',
    existing: 250000,
    recommended: 0,
  };
  const unused = { riskType: 'income', label: 'Income', existing: 0, recommended: 0 };

  it('aggregates categories and policy valuations, showing the largest slices first', () => {
    const data = {
      assets: [
        { type: 'Home', value: 720000 },
        { type: 'Real estate', value: 80000 },
        { type: 'Pension', value: 300000 },
        { type: 'ETF', value: 200000 },
        { type: 'Money market', value: 200000 },
        { type: 'Motor', value: 120000 },
        { type: 'Company', value: 100000 },
        { type: 'Jewellery', value: 60000 },
        { value: 20000 },
        { type: 'Bank' },
      ],
      retirementValue: 100000,
      investmentValue: 100000,
    };
    const { container } = render(<AssetAllocationChart data={data} />);
    expect(screen.getByText('Total: R 2.0m')).toBeTruthy();
    expect(Array.from(container.querySelectorAll('svg text'), (node) => node.textContent)).toEqual([
      'Property 40%',
      'Retirement Funds 20%',
      'Investments 15%',
      'Cash & Savings 10%',
      'Vehicles 6%',
      'Business Interests 5%',
      'Personal Assets 3%',
      'Other 1%',
    ]);
    fireEvent.mouseEnter(screen.getByText('Retirement Funds 20%').previousElementSibling!);
    expect(screen.getByText(/Retirement Funds: R\s*400[ ,]000 \(20.0%\)/)).toBeTruthy();
  });

  it('shows policy values alone when no profile assets have been entered', () => {
    render(
      <AssetAllocationChart
        mode="client"
        data={{ assets: [], retirementValue: 15000, investmentValue: 5000 }}
      />,
    );
    expect(screen.getByText('My Asset Allocation')).toBeTruthy();
    expect(screen.getByText('Total: R 20k')).toBeTruthy();
    expect(screen.getByText('Retirement Funds 75%')).toBeTruthy();
    expect(screen.getByText('Investments 25%')).toBeTruthy();
  });

  it('explains missing profile and assessment information in client mode', () => {
    render(
      <>
        <AssetAllocationChart
          mode="client"
          data={{ assets: [{ type: 'Cash', value: 0 }], retirementValue: 0, investmentValue: 0 }}
        />
        <InsuranceCoverageChart mode="client" items={[unused]} />
        <CashflowWaterfallChart
          mode="client"
          data={{ ...cashflow, grossIncome: 0, netIncome: 0 }}
        />
      </>,
    );
    expect(screen.getByText(/Asset information will appear/)).toBeTruthy();
    expect(screen.getByText('Coverage analysis requires a completed Risk FNA')).toBeTruthy();
    expect(screen.getByText(/Income details will appear/)).toBeTruthy();
  });

  it('counts only underinsured risks and shows the actual and recommended cover on hover', () => {
    const view = render(<InsuranceCoverageChart items={[life, disability, unused]} />);
    expect(screen.getByText('1 shortfall')).toBeTruthy();
    expect(screen.queryByText('Income')).toBeNull();
    const overlay = screen.getByText('Life').closest('svg')!.nextElementSibling!;
    fireEvent.mouseMove(overlay, { clientX: 200, clientY: 100 });
    expect(screen.getByText(/^R\s*500[ ,]000$/)).toBeTruthy();
    expect(screen.getByText(/^R\s*1[ ,]000[ ,]000$/)).toBeTruthy();
    fireEvent.mouseLeave(overlay);
    view.rerender(
      <InsuranceCoverageChart
        mode="client"
        items={[life, { ...disability, recommended: 300000 }]}
      />,
    );
    expect(screen.getByText('2 shortfalls')).toBeTruthy();
    expect(screen.getByText('Your Cover')).toBeTruthy();
    view.rerender(
      <InsuranceCoverageChart items={[{ ...life, existing: life.recommended }, disability]} />,
    );
    expect(screen.getByText('Fully covered')).toBeTruthy();
    expect(screen.queryByText(/shortfall/)).toBeNull();
  });

  it('deducts every premium and debt, keeping small expenses in the legend', () => {
    const view = render(<CashflowWaterfallChart data={cashflow} />);
    expect(screen.getByText('35% disposable')).toBeTruthy();
    expect(screen.getByTitle(/Disposable: .*7[ ,]000 \(35.0%\)/).style.width).toBe('35%');
    expect(screen.getByText('Employee Benefits').nextElementSibling?.textContent).toMatch(/R\s*50/);
    expect(screen.queryByTitle(/Employee Benefits/)).toBeNull();
    view.rerender(<CashflowWaterfallChart data={{ ...cashflow, debtPayments: 6000 }} />);
    expect(screen.getByText('20% disposable')).toBeTruthy();
    view.rerender(
      <CashflowWaterfallChart mode="client" data={{ ...cashflow, debtPayments: 11000 }} />,
    );
    expect(screen.getByText('0% disposable')).toBeTruthy();
    expect(screen.queryByText('Disposable')).toBeNull();
    expect(screen.getByText('Remaining after obligations').nextElementSibling?.textContent).toMatch(
      /^R\s*0$/,
    );
  });

  it('excludes empty priorities and scales the segments by their share of all actions', () => {
    const empty = { urgent: 0, attention: 0, recommended: 0, monitoring: 0 };
    const view = render(<ActionPriorityBar distribution={empty} />);
    expect(view.container.firstChild).toBeNull();
    view.rerender(<ActionPriorityBar distribution={{ ...empty, urgent: 3, monitoring: 1 }} />);
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    const bars = view.container.querySelectorAll<HTMLElement>('[style*="width"]');
    expect(Array.from(bars, (b) => b.style.width)).toEqual(['75%', '25%']);
  });
});

describe('net worth history', () => {
  const current = {
    clientId: 'client-1',
    currentTotalAssets: 1500000,
    currentTotalLiabilities: 1000000,
    currentNetWorth: 500000,
    currentPolicyCount: 4,
    currentMonthlyPremiums: 800,
    currentRetirementValue: 75000,
    currentInvestmentValue: 25000,
    assetBreakdown: [{ type: 'House', value: 1500000 }],
    liabilityBreakdown: [{ type: 'Bond', balance: 1000000 }],
  };
  const today = '2026-10-15';
  const snapshot = (date: string, netWorth: number) => ({
    date,
    netWorth,
    totalAssets: 1000000 + netWorth,
    totalLiabilities: 1000000,
    monthlyPremiums: 800,
    policyCount: 4,
    createdAt: date,
    createdBy: 'adviser',
  });
  beforeEach(() => {
    vi.setSystemTime(new Date(today + 'T12:00:00Z'));
    api.get.mockReset();
    api.post.mockReset();
  });

  it('recalculates trends from the selected period while retaining the complete newest-first history', async () => {
    const snapshots = [
      snapshot('2024-04-15', -500000),
      snapshot('2025-01-01', 0),
      snapshot('2026-01-01', 100000),
      snapshot('2026-04-15', 800000),
      snapshot('2026-07-15', 750000),
      snapshot(today, 500000),
    ];
    api.get.mockResolvedValue({ success: true, snapshots });
    render(<NetWorthHistory {...current} mode="client" />);
    expect(screen.getByText('Loading history...')).toBeTruthy();
    expect(await screen.findByText('6 snapshots')).toBeTruthy();
    expect(screen.getByText('My Net Worth Trend')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /snapshot/i })).toBeNull();
    expect(screen.getByText('+R 1.0m (200.0%)')).toBeTruthy();
    for (const [period, count, trend] of [
      ['3M', 2, 'R -250k (-33.3%)'],
      ['6M', 3, 'R -300k (-37.5%)'],
      ['1Y', 4, '+R 400k (400.0%)'],
      ['2Y', 5, '+R 500k (—%)'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: period }));
      expect(screen.getByText('Showing ' + count + ' of 6')).toBeTruthy();
      expect(screen.getByText(trend)).toBeTruthy();
    }
    const rows = screen.getAllByText(/^NW:/);
    expect(rows).toHaveLength(6);
    expect(rows[0].textContent).toBe('NW: R 500k');
    expect(rows[5].textContent).toBe('NW: R -500k');
    fireEvent.click(screen.getByText('All'));
    expect(screen.queryByText(/Showing/)).toBeNull();
    expect(screen.getByText('+R 1.0m (200.0%)')).toBeTruthy();
  });

  it('posts the current balance sheet and refreshes to offer updates instead of duplicate snapshots', async () => {
    api.get
      .mockResolvedValueOnce({ success: true, snapshots: [] })
      .mockResolvedValueOnce({ success: true, snapshots: [snapshot(today, 500000)] });
    const pending = Promise.withResolvers<void>();
    api.post.mockReturnValueOnce(pending.promise);
    render(<NetWorthHistory {...current} />);
    const save = await screen.findByText('Take First Snapshot');
    vi.useFakeTimers();
    vi.setSystemTime(new Date(today + 'T12:00:00Z'));
    fireEvent.click(save);
    expect(save.hasAttribute('disabled')).toBe(true);
    await act(async () => pending.resolve());
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/net-worth-snapshots/client-1', {
      totalAssets: 1500000,
      totalLiabilities: 1000000,
      netWorth: 500000,
      policyCount: 4,
      monthlyPremiums: 800,
      retirementValue: 75000,
      investmentValue: 25000,
      assetBreakdown: current.assetBreakdown,
      liabilityBreakdown: current.liabilityBreakdown,
    });
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(api.get).toHaveBeenLastCalledWith('/net-worth-snapshots/client-1');
    expect(screen.getByText('1 snapshot')).toBeTruthy();
    expect(screen.getByText('Update Snapshot')).toBeTruthy();
    expect(screen.getByText('At least 2 snapshots needed for trend chart')).toBeTruthy();
    expect(screen.getByText('Snapshot saved successfully.')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.queryByText('Snapshot saved successfully.')).toBeNull();
  });

  it('keeps existing history and re-enables saving after a failed update', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.get.mockResolvedValue({ success: true, snapshots: [snapshot(today, 500000)] });
    api.post.mockRejectedValue(new Error('Offline'));
    render(<NetWorthHistory {...current} />);
    const update = await screen.findByText('Update Snapshot');
    fireEvent.click(update);
    expect(await screen.findByText('Unable to save snapshot. Please try again.')).toBeTruthy();
    expect(screen.getByText('NW: R 500k')).toBeTruthy();
    expect(update.hasAttribute('disabled')).toBe(false);
    expect(api.get).toHaveBeenCalledOnce();
  });

  it('reports unavailable history to clients without offering write access', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.get.mockRejectedValue(new Error('Offline'));
    render(<NetWorthHistory {...current} mode="client" />);
    expect(await screen.findByText('Unable to load historical data.')).toBeTruthy();
    expect(screen.getByText(/Your adviser will periodically record/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
});
