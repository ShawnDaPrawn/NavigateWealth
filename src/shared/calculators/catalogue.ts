/**
 * Every calculator, built and planned, in one list.
 *
 * `CALCULATORS` run in the shared workspace. `RETIREMENT_PLANNER_CARD`
 * describes the retirement planner, which still has a screen of its own.
 * `PLANNED_CALCULATORS` is the build list: shown to super admins only, marked
 * "Soon" (GUIDELINES §8.5 rule 8). Move an entry out of it when it is built.
 */
import type { CalculatorDefinition, CalculatorValues, PlannedCalculator } from './types';
import { bondRepaymentCalculator } from './bondRepayment';
import { inflationCalculator } from './inflation';
import { savingsGoalCalculator } from './savingsGoal';
import { savingsGrowthCalculator } from './savingsGrowth';

/** What a card and the "about" dialog show before a calculator is opened. */
export type CalculatorCard = Pick<
  CalculatorDefinition,
  'id' | 'title' | 'area' | 'summary' | 'answers' | 'needs' | 'gives'
>;

export const CALCULATORS: ReadonlyArray<CalculatorDefinition<CalculatorValues>> = [
  savingsGrowthCalculator,
  savingsGoalCalculator,
  bondRepaymentCalculator,
  inflationCalculator,
] as unknown as ReadonlyArray<CalculatorDefinition<CalculatorValues>>;

export const RETIREMENT_PLANNER_CARD: CalculatorCard = {
  id: 'retirement',
  title: 'Retirement planner',
  area: 'retirement',
  summary:
    'Projects retirement capital from current savings and contributions, and the income that capital can sustain.',
  answers: 'How much capital will I retire with, and what income can it pay?',
  needs: [
    'Current age and retirement age',
    'Current retirement savings',
    'Contributions',
    'Return, inflation and fees',
  ],
  gives: [
    'Capital at retirement',
    'Sustainable monthly income',
    'Year-by-year projection',
    'PDF report',
  ],
};

export function findCalculator(id: string): CalculatorDefinition<CalculatorValues> | undefined {
  return CALCULATORS.find((calculator) => calculator.id === id);
}

export const PLANNED_CALCULATORS: ReadonlyArray<PlannedCalculator> = [
  // Retirement
  {
    id: 'living-annuity',
    title: 'Living annuity drawdown',
    area: 'retirement',
    summary:
      'Tests how long capital lasts at a chosen drawdown rate within the 2.5% to 17.5% band.',
  },
  {
    id: 'annuity-comparison',
    title: 'Living or life annuity',
    area: 'retirement',
    summary: 'Compares the income from a living annuity, a life annuity and a blend of the two.',
  },
  {
    id: 'retirement-lump-sum',
    title: 'Retirement lump sum',
    area: 'retirement',
    summary:
      'Works out the tax on a retirement lump sum and compares cash against a higher pension.',
  },
  {
    id: 'two-pot',
    title: 'Two-pot withdrawal',
    area: 'retirement',
    summary: 'Shows the tax on a savings-pot withdrawal and what it costs at retirement.',
  },
  {
    id: 'preservation',
    title: 'Preserve or cash out',
    area: 'retirement',
    summary: 'Compares preserving a fund on changing jobs with cashing it out after tax.',
  },
  {
    id: 'ra-tax-benefit',
    title: 'Retirement annuity tax benefit',
    area: 'retirement',
    summary: 'Shows the tax deduction, the refund and the real cost of a retirement contribution.',
  },
  {
    id: 'cost-of-delay',
    title: 'Cost of delay',
    area: 'retirement',
    summary: 'Compares starting to save now with starting some years later.',
  },
  // Risk and insurance
  {
    id: 'life-cover',
    title: 'Life cover need',
    area: 'risk',
    summary: 'Adds up debt, income replacement, education and estate costs, less existing cover.',
  },
  {
    id: 'disability-cover',
    title: 'Disability and income protection need',
    area: 'risk',
    summary: 'Works out the lump sum and monthly income needed if the client cannot work.',
  },
  {
    id: 'severe-illness',
    title: 'Severe illness cover need',
    area: 'risk',
    summary: 'Estimates the cover needed for treatment, recovery time and lifestyle changes.',
  },
  {
    id: 'funeral-cover',
    title: 'Funeral and final expenses',
    area: 'risk',
    summary: 'Estimates the cash a family needs straight after a death.',
  },
  {
    id: 'business-assurance',
    title: 'Business assurance',
    area: 'risk',
    summary: 'Sizes buy-and-sell, key person and contingent liability cover for a business.',
  },
  // Investment
  {
    id: 'fee-impact',
    title: 'Fee impact',
    area: 'investment',
    summary: 'Shows how much of an investment fees take over time, comparing two fee levels.',
  },
  {
    id: 'tfsa',
    title: 'Tax-free savings',
    area: 'investment',
    summary: 'Projects a tax-free savings account and tracks the annual and lifetime limits.',
  },
  {
    id: 'wrapper-comparison',
    title: 'Investment wrapper comparison',
    area: 'investment',
    summary:
      'Compares a retirement annuity, tax-free savings, an endowment and a unit trust after tax.',
  },
  {
    id: 'offshore-allowance',
    title: 'Offshore allowance',
    area: 'investment',
    summary: 'Tracks the discretionary and foreign investment allowances used in a year.',
  },
  {
    id: 'education-funding',
    title: 'Education funding',
    area: 'investment',
    summary: 'Works out the saving needed for school and university fees at education inflation.',
  },
  // Tax
  {
    id: 'income-tax',
    title: 'Income tax',
    area: 'tax',
    summary: 'Works out income tax and take-home pay for the tax year.',
  },
  {
    id: 'capital-gains-tax',
    title: 'Capital gains tax',
    area: 'tax',
    summary: 'Works out the tax on selling an asset, with the exclusions that apply.',
  },
  {
    id: 'investment-income-tax',
    title: 'Interest and dividends tax',
    area: 'tax',
    summary: 'Applies the interest exemption and dividends tax to investment income.',
  },
  {
    id: 'provisional-tax',
    title: 'Provisional tax',
    area: 'tax',
    summary: 'Estimates the two provisional tax payments for the year.',
  },
  {
    id: 'donations-tax',
    title: 'Donations tax',
    area: 'tax',
    summary: 'Works out donations tax after the annual exemption.',
  },
  {
    id: 'medical-credits',
    title: 'Medical tax credits',
    area: 'tax',
    summary: 'Works out medical scheme and additional medical expense tax credits.',
  },
  {
    id: 'travel-allowance',
    title: 'Travel allowance or company car',
    area: 'tax',
    summary: 'Compares the tax on a travel allowance with a company car.',
  },
  // Estate
  {
    id: 'estate-duty',
    title: 'Estate duty',
    area: 'estate',
    summary: 'Estimates estate duty after the abatement and the spousal deduction.',
  },
  {
    id: 'estate-liquidity',
    title: 'Estate liquidity',
    area: 'estate',
    summary: 'Compares the cash an estate needs for fees, tax and debt with the cash it has.',
  },
  {
    id: 'trust-comparison',
    title: 'Trust or personal ownership',
    area: 'estate',
    summary: 'Compares holding a growth asset in a trust with holding it personally.',
  },
  // Debt and cash flow
  {
    id: 'budget',
    title: 'Budget and net worth',
    area: 'debt',
    summary: 'Sets income against expenses and assets against liabilities.',
  },
  {
    id: 'bond-affordability',
    title: 'Bond affordability',
    area: 'debt',
    summary: 'Works out the home loan an income supports, with transfer and bond costs.',
  },
  {
    id: 'bond-or-invest',
    title: 'Pay the bond or invest',
    area: 'debt',
    summary: 'Compares paying extra into a home loan with investing the same amount.',
  },
  {
    id: 'debt-payoff',
    title: 'Debt payoff plan',
    area: 'debt',
    summary: 'Orders debts for repayment and shows when each is cleared.',
  },
  {
    id: 'vehicle-finance',
    title: 'Vehicle finance',
    area: 'debt',
    summary: 'Works out a vehicle instalment with a deposit and a balloon payment.',
  },
  {
    id: 'emergency-fund',
    title: 'Emergency fund',
    area: 'debt',
    summary: 'Sets an emergency fund target from monthly expenses and how long to build it.',
  },
  {
    id: 'rent-or-buy',
    title: 'Rent or buy',
    area: 'debt',
    summary: 'Compares the long-term cost of renting with buying a home.',
  },
  // Everyday tools
  {
    id: 'time-value',
    title: 'Present and future value',
    area: 'utilities',
    summary: 'Solves for present value, future value, payment, rate or term.',
  },
  {
    id: 'real-return',
    title: 'Real return',
    area: 'utilities',
    summary: 'Converts a return to its value after inflation, and back.',
  },
  {
    id: 'late-joiner-penalty',
    title: 'Medical aid late-joiner penalty',
    area: 'utilities',
    summary: 'Estimates the late-joiner penalty on a medical scheme contribution.',
  },
];
