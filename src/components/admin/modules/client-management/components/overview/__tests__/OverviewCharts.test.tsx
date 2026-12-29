import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
        <CashflowWaterfallChart data={{ ...cashflow, grossIncome: 0, netIncome: 0 }} />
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
    const view = render(<CashflowWaterfallChart data={cashflow} />);
    expect(screen.getByText('35% disposable')).toBeTruthy();
    expect(screen.getByTitle(/Disposable: .*7[ ,]000 \(35.0%\)/).style.width).toBe('35%');
    expect(screen.getByText('Employee Benefits').nextElementSibling?.textContent).toMatch(/R\s*50/);
    expect(screen.queryByTitle(/Employee Benefits/)).toBeNull();
    view.rerender(<CashflowWaterfallChart data={{ ...cashflow, debtPayments: 6000 }} />);
    expect(screen.getByText('20% disposable')).toBeTruthy();
    view.rerender(<CashflowWaterfallChart data={{ ...cashflow, debtPayments: 11000 }} />);
    expect(screen.getByText('0% disposable')).toBeTruthy();
    expect(screen.queryByText('Disposable')).toBeNull();
    expect(screen.getByText('Disposable income').nextElementSibling?.textContent).toMatch(
      /^R\s*0$/,
    );
  });
});
