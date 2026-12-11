/**
 * What fees take out of an investment over time, at two fee levels.
 */
import type { CalculatorDefinition, CalculatorTable } from '../types';
import {
  durationText,
  futureValue,
  futureValueOfMonthlyPayments,
  isNumber,
  monthlyEffectiveRate,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';

export interface FeeImpactValues {
  [key: string]: number;
  lumpSum: number;
  monthlyContribution: number;
  years: number;
  annualReturn: number;
  feesA: number;
  feesB: number;
}

function valueAt(v: FeeImpactValues, fees: number, years: number): number {
  const net = rate(v.annualReturn - fees);
  return (
    futureValue(v.lumpSum, net, years) +
    futureValueOfMonthlyPayments(v.monthlyContribution, monthlyEffectiveRate(net), years * 12)
  );
}

export const feeImpactCalculator: CalculatorDefinition<FeeImpactValues> = {
  id: 'fee-impact',
  title: 'Fee impact',
  area: 'investment',
  summary: 'Shows how much of an investment fees take over time, comparing two fee levels.',
  answers: 'What do these fees cost me over the years?',
  needs: [
    'Amount invested and the monthly contribution',
    'Term in years and the return before fees',
    'The two yearly fee levels to compare',
  ],
  gives: [
    'Value at the end at each fee level',
    'What each fee level costs',
    'The difference between them, year by year',
  ],
  fields: [
    { key: 'lumpSum', label: 'Invested now', kind: 'currency' },
    { key: 'monthlyContribution', label: 'Monthly contribution', kind: 'currency' },
    { key: 'years', label: 'Term', kind: 'number', unit: 'years' },
    { key: 'annualReturn', label: 'Return before fees', kind: 'percent', assumption: true },
    {
      key: 'feesA',
      label: 'Total yearly fees, first option',
      kind: 'percent',
      help: 'Advice, administration and fund fees together.',
    },
    { key: 'feesB', label: 'Total yearly fees, second option', kind: 'percent' },
  ],
  defaults: {
    lumpSum: 500000,
    monthlyContribution: 3000,
    years: 20,
    annualReturn: 10,
    feesA: 2.5,
    feesB: 1.5,
  },
  problem(v) {
    if (!isNumber(v.lumpSum) || v.lumpSum < 0 || !isNumber(v.monthlyContribution)) {
      return 'Enter amounts of zero or more.';
    }
    if (v.monthlyContribution < 0) return 'Enter amounts of zero or more.';
    if (v.lumpSum + v.monthlyContribution <= 0) {
      return 'Enter an amount invested now or a monthly contribution.';
    }
    if (!isNumber(v.years) || v.years < 1 || v.years > 60) return 'Enter between 1 and 60 years.';
    return (
      percentProblem(v.annualReturn, 'a return', -20, 50) ??
      percentProblem(v.feesA, 'yearly fees', 0, 10) ??
      percentProblem(v.feesB, 'yearly fees', 0, 10)
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    // Values in whole rands, so the difference and the cost of fees are the
    // differences of the values shown.
    const value = (fees: number, year: number) => Math.round(valueAt(v, fees, year));
    const free = value(0, years);
    const a = value(v.feesA, years);
    const b = value(v.feesB, years);
    const paidIn = v.lumpSum + v.monthlyContribution * 12 * years;
    const lower = v.feesA <= v.feesB ? 'first' : 'second';
    const difference = Math.abs(a - b);

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Year', format: 'number' },
        { label: 'With no fees', format: 'currency' },
        { label: `First option, ${percentText(v.feesA)}`, format: 'currency' },
        { label: `Second option, ${percentText(v.feesB)}`, format: 'currency' },
        { label: 'Difference', format: 'currency' },
      ],
      rows: [],
    };
    for (let year = 1; year <= years; year++) {
      const atA = value(v.feesA, year);
      const atB = value(v.feesB, year);
      table.rows.push([year, value(0, year), atA, atB, Math.abs(atA - atB)]);
    }

    return {
      headline:
        difference === 0
          ? `Both options grow to ${rands(a)} over ${durationText(years * 12)}: the fees are the same.`
          : `Over ${durationText(years * 12)} the investment grows to ${rands(a)} at ${percentText(v.feesA)} and ${rands(b)} at ${percentText(v.feesB)}: the ${lower} option leaves ${rands(difference)} more.`,
      figures: [
        { label: 'Difference at the end', value: difference, format: 'currency', tone: 'warn' },
        // The fee is under the label, so saved scenarios line up whatever it is.
        {
          label: 'First option',
          value: a,
          format: 'currency',
          meta: `At ${percentText(v.feesA)} a year in fees`,
        },
        {
          label: 'Second option',
          value: b,
          format: 'currency',
          meta: `At ${percentText(v.feesB)} a year in fees`,
        },
        {
          label: 'Cost of fees, first option',
          value: free - a,
          format: 'currency',
          meta: `${percentText(free > 0 ? ((free - a) / free) * 100 : 0)} of the value with no fees`,
        },
        {
          label: 'Cost of fees, second option',
          value: free - b,
          format: 'currency',
          meta: `${percentText(free > 0 ? ((free - b) / free) * 100 : 0)} of the value with no fees`,
        },
        { label: 'Paid in over the term', value: paidIn, format: 'currency' },
      ],
      tables: [table],
      notes: [
        `The investment is taken to earn ${percentText(v.annualReturn)} a year before fees, every year, and fees to be a fixed share of its value each year.`,
        'The cost of fees is the value with no fees at all less the value after fees: the fees paid, and the growth those fees would have earned.',
        'A fee is not only a cost. It pays for advice, administration and investment management, and a cheaper option is only better where it delivers the same return.',
        'Values are in the money of the day and before tax.',
      ],
    };
  },
};
