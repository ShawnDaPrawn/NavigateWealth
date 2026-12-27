/**
 * The wizard asks an adviser for a reason before it lets them change an
 * assumption. The investment and estate results never showed that reason, nor
 * the adviser's notes, so what was recorded could not be read again.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils';
import { buildDefaultEstateInputs } from '../../estate-planning-fna/components/estateWizardInputs';
import { EstatePlanningResultsView } from '../../estate-planning-fna/components/EstatePlanningResultsView';
import { EstatePlanningCalculationService } from '../../estate-planning-fna/utils';
import { DEFAULT_ECONOMIC_ASSUMPTIONS } from '../../investment-ina/constants';
import { InvestmentINAResultsView } from '../../investment-ina/components/InvestmentINAResultsView';
import type { InvestmentINAInputs, InvestmentINASession } from '../../investment-ina/types';

const saved = {
  id: 'a-1',
  clientId: 'c-1',
  adviserId: 'adviser-1',
  version: 1,
  status: 'published' as const,
  createdAt: '2026-01-02',
  updatedAt: '2026-01-04',
};

function showEstate(inputs: object, adviserNotes = '') {
  const given = { ...buildDefaultEstateInputs(), ...inputs };
  const results = EstatePlanningCalculationService.calculateEstatePlan(given);
  render(<EstatePlanningResultsView fna={{ ...saved, inputs: given, results, adviserNotes }} />);
}

function showInvestment(inputs: Partial<InvestmentINAInputs>) {
  const { longTermInflationRate, expectedRealReturns } = DEFAULT_ECONOMIC_ASSUMPTIONS;
  const session = {
    ...saved,
    inputs,
    results: {
      portfolioSummary: { overallPortfolioHealth: 'good', totalGoals: 0, totalFundingGap: 0 },
      economicAssumptions: {
        inflationRate: longTermInflationRate,
        realReturnsByProfile: expectedRealReturns,
      },
      goalResults: [],
      recommendations: [],
    },
  } as unknown as InvestmentINASession;
  render(<InvestmentINAResultsView session={session} />);
}

/** The words of the card, with its headings. */
const review = () => screen.getByText('Adviser Adjustments').closest('[data-slot="card"]')!;

describe("the adviser's changes beside a saved result", () => {
  it('names each estate assumption that was changed, the reason and the notes', () => {
    showEstate(
      {
        adviserAdjustments: {
          overrides: {
            executorFeePercentage: 2.5,
            funeralCostsEstimate: 80000,
            spousalBequest: true,
            cgtMarginalRate: 0.41,
          },
          reason: 'A larger funeral is planned',
        },
      },
      'Please review your will.\nWe will call in March.',
    );

    const words = review().textContent;
    expect(words).toContain('Executor fee: 2.5% + VAT');
    expect(words).toContain('Funeral costs: R80,000');
    expect(words).toContain('Estate passes to spouse: Yes');
    expect(words).toContain('Marginal rate for CGT on death: 41%');
    expect(words).toContain('Reason: A larger funeral is planned');
    expect(words).toContain('Notes the client reads: Please review your will.');
  });

  it('names each investment assumption that was changed, the reason and the notes', () => {
    showInvestment({
      adviserAdjustments: {
        overrides: {
          clientRiskProfile: 'conservative',
          longTermInflationRate: 0.045,
          expectedRealReturns: DEFAULT_ECONOMIC_ASSUMPTIONS.expectedRealReturns,
        },
        reason: 'Updated client mandate',
      },
      adviserNotes: 'Ask again after the bonus',
    });

    const words = review().textContent;
    expect(words).toContain('Risk profile: Conservative');
    expect(words).toContain('Inflation: 4.5%');
    expect(words).toContain('Expected real returns by risk profile');
    expect(words).toContain('Reason: Updated client mandate');
    expect(words).toContain('Notes for the practice: Ask again after the bonus');
  });

  it('says so when nothing was changed, and shows no empty notes', () => {
    showEstate({});
    expect(review().textContent).toContain('No overrides were applied.');
    expect(review().textContent).not.toContain('Notes');
  });

  it('stays off the exported PDF, which may go to the client', () => {
    showInvestment({ adviserNotes: 'Ask again after the bonus' });
    expect(review().className).toContain('print:hidden');
  });
});
