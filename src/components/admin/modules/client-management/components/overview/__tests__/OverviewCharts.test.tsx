import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveCashflowData } from '../../clientOverview/charts';
import {
  AssetAllocationChart,
  CashflowWaterfallChart,
  InsuranceCoverageChart,
} from '../OverviewCharts';

beforeEach(() => {
  // Give the real SVG charts a measured container in jsdom.
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(720);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('client overview charts', () => {
  const premiums = {
    risk: 550,
    medical: 1200,
    retirement: 2000,
    investment: 1200,
    employee: 50,
    estate: 0,
  };
  const cashflow = (over: Partial<Parameters<typeof deriveCashflowData>[0]> = {}) =>
    deriveCashflowData({
      grossMonthly: 20000,
      netMonthly: 15000,
      premiums,
      totalMonthlyDebt: 3000,
      ...over,
    });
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
      <AssetAllocationChart data={{ assets: [], retirementValue: 15000, investmentValue: 5000 }} />,
    );
    expect(screen.getByText('Total: R 20k')).toBeTruthy();
    expect(screen.getByText('Retirement Funds 75%')).toBeTruthy();
    expect(screen.getByText('Investments 25%')).toBeTruthy();
  });

  it('says which information is missing', () => {
    render(
      <>
        <AssetAllocationChart
          data={{ assets: [{ type: 'Cash', value: 0 }], retirementValue: 0, investmentValue: 0 }}
        />
        <InsuranceCoverageChart items={[unused]} />
        <CashflowWaterfallChart data={cashflow({ grossMonthly: 0, netMonthly: 0 })} />
      </>,
    );
    expect(screen.getByText('Add balance sheet data to view allocation')).toBeTruthy();
    expect(screen.getByText('Publish a Risk FNA to view coverage analysis')).toBeTruthy();
    expect(screen.getByText('Add income information to view cashflow')).toBeTruthy();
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
      <InsuranceCoverageChart items={[life, { ...disability, recommended: 300000 }]} />,
    );
    expect(screen.getByText('2 shortfalls')).toBeTruthy();
    expect(screen.getByText('Existing Cover')).toBeTruthy();
    view.rerender(
      <InsuranceCoverageChart items={[{ ...life, existing: life.recommended }, disability]} />,
    );
    expect(screen.getByText('Fully covered')).toBeTruthy();
    expect(screen.queryByText(/shortfall/)).toBeNull();
  });

  it('deducts every premium and debt, keeping small expenses in the legend', () => {
    const view = render(<CashflowWaterfallChart data={cashflow()} />);
    expect(screen.getByText('35% disposable')).toBeTruthy();
    expect(screen.getByTitle(/Disposable: .*7[ ,]000 \(35.0%\)/).style.width).toBe('35%');
    expect(screen.getByText('Employee Benefits').nextElementSibling?.textContent).toMatch(/R\s*50/);
    expect(screen.queryByTitle(/Employee Benefits/)).toBeNull();
    view.rerender(<CashflowWaterfallChart data={cashflow({ totalMonthlyDebt: 6000 })} />);
    expect(screen.getByText('20% disposable')).toBeTruthy();
  });

  it('says how much is short when more goes out than comes in', () => {
    render(<CashflowWaterfallChart data={cashflow({ totalMonthlyDebt: 11000 })} />);
    expect(screen.getByText('More goes out than comes in')).toBeTruthy();
    expect(screen.queryByText('Disposable')).toBeNull();
    expect(screen.queryByText('Disposable income')).toBeNull();
    expect(screen.getByText('Short each month').nextElementSibling?.textContent).toMatch(
      /^R\s*1[ ,\u00a0]?000$/,
    );
  });

  it('draws the estate fee, and marks a tax that is only estimated', () => {
    const view = render(
      <CashflowWaterfallChart data={cashflow({ premiums: { ...premiums, estate: 900 } })} />,
    );
    expect(screen.getByText('Estate Fee').nextElementSibling?.textContent).toMatch(/R\s*900/);
    expect(screen.getByText('Tax & Deductions')).toBeTruthy();
    view.rerender(<CashflowWaterfallChart data={cashflow({ netMonthly: 0 })} />);
    expect(screen.getByText('Tax & Deductions (estimated)')).toBeTruthy();
  });
});
