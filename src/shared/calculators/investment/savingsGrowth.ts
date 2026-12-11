import type { CalculatorDefinition, CalculatorTable } from '../types';
import {
  durationText,
  escalationProblem,
  futureValueOfMonthlyPayments,
  inflationProblem,
  isNumber,
  monthlyEffectiveRate,
  netReturnProblem,
  percentText,
  presentValue,
  rands,
  rate,
} from '../maths';

export interface SavingsGrowthValues {
  [key: string]: number;
  lumpSum: number;
  monthlyContribution: number;
  contributionEscalation: number;
  years: number;
  annualReturn: number;
  annualFees: number;
  inflation: number;
}

/** What a lump sum and a monthly contribution grow to, in future rands and in today's money. */
export const savingsGrowthCalculator: CalculatorDefinition<SavingsGrowthValues> = {
  id: 'savings-growth',
  title: 'Investment growth',
  area: 'investment',
  summary:
    "Projects what a lump sum and a monthly contribution grow to, in future rands and in today's money.",
  answers: 'What will this investment be worth?',
  needs: [
    'Amount invested now',
    'Monthly contribution',
    'Term in years',
    'Expected return and fees',
  ],
  gives: ['Value at the end of the term', "Value in today's money", 'Year-by-year growth'],
  fields: [
    { key: 'lumpSum', label: 'Invested now', kind: 'currency' },
    { key: 'monthlyContribution', label: 'Monthly contribution', kind: 'currency' },
    { key: 'years', label: 'Term', kind: 'number', unit: 'years' },
    {
      key: 'contributionEscalation',
      label: 'Yearly contribution increase',
      kind: 'percent',
      assumption: true,
    },
    { key: 'annualReturn', label: 'Return before fees', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Total yearly fees', kind: 'percent', assumption: true },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  defaults: {
    lumpSum: 100000,
    monthlyContribution: 2500,
    contributionEscalation: 6,
    years: 15,
    annualReturn: 10,
    annualFees: 1.5,
    inflation: 5,
  },
  problem(v) {
    if (!isNumber(v.years) || v.years < 1 || v.years > 60) {
      return 'Enter a term between 1 and 60 years.';
    }
    if (v.lumpSum <= 0 && v.monthlyContribution <= 0) {
      return 'Enter an amount invested now, a monthly contribution, or both.';
    }
    return (
      netReturnProblem(v.annualReturn, v.annualFees) ??
      escalationProblem(v.contributionEscalation, 'a yearly contribution increase') ??
      inflationProblem(v.inflation)
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    const netReturn = rate(v.annualReturn) - rate(v.annualFees);
    const monthly = monthlyEffectiveRate(netReturn);
    const escalation = rate(v.contributionEscalation);
    const inflation = rate(v.inflation);

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Year', format: 'number' },
        { label: 'Contributed in the year', format: 'currency' },
        { label: 'Growth in the year', format: 'currency' },
        { label: 'Value at year end', format: 'currency' },
        { label: "In today's money", format: 'currency' },
      ],
      rows: [],
    };

    let balance = Math.max(0, v.lumpSum);
    let contribution = Math.max(0, v.monthlyContribution);
    let totalContributed = balance;
    for (let year = 1; year <= years; year++) {
      const opening = balance;
      balance = balance * (1 + netReturn) + futureValueOfMonthlyPayments(contribution, monthly, 12);
      const paidIn = contribution * 12;
      totalContributed += paidIn;
      table.rows.push([
        year,
        paidIn,
        balance - opening - paidIn,
        balance,
        presentValue(balance, inflation, year),
      ]);
      contribution *= 1 + escalation;
    }

    const today = presentValue(balance, inflation, years);
    return {
      headline: `After ${durationText(years * 12)} the investment is projected at ${rands(balance)}, which buys what ${rands(today)} buys today.`,
      figures: [
        {
          label: 'Value at the end',
          value: balance,
          format: 'currency',
          meta: `After ${durationText(years * 12)}`,
        },
        { label: "In today's money", value: today, format: 'currency' },
        { label: 'Total paid in', value: totalContributed, format: 'currency' },
        {
          label: 'Growth',
          value: balance - totalContributed,
          format: 'currency',
          tone: balance >= totalContributed ? 'ok' : 'bad',
        },
      ],
      tables: [table],
      notes: [
        `Return of ${percentText(v.annualReturn)} a year less fees of ${percentText(v.annualFees)}, a net ${percentText(netReturn * 100)} a year, compounded monthly.`,
        `Contributions are paid at the end of each month and increase by ${percentText(v.contributionEscalation)} once a year.`,
        `Today's-money figures remove inflation of ${percentText(v.inflation)} a year.`,
        'Returns are not guaranteed. Tax on interest, dividends and capital gains is not deducted.',
      ],
    };
  },
};
