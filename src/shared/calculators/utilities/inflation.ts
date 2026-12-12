import type { CalculatorDefinition, CalculatorTable } from '../types';
import {
  durationText,
  futureValue,
  inflationProblem,
  isNumber,
  percentText,
  presentValue,
  rands,
  rate,
} from '../maths';

export interface InflationValues {
  [key: string]: number;
  amount: number;
  years: number;
  inflation: number;
}

/** What inflation does to an amount: its future cost and its future buying power. */
export const inflationCalculator: CalculatorDefinition<InflationValues> = {
  id: 'inflation',
  title: 'Inflation',
  area: 'utilities',
  summary:
    'Shows what an amount today will cost in future, and what it will still buy, after inflation.',
  answers: 'What will this be worth in future?',
  needs: ['An amount in rands', 'Number of years', 'Inflation rate'],
  gives: ['Future cost of the same goods', 'Future buying power of the same rands'],
  fields: [
    { key: 'amount', label: 'Amount today', kind: 'currency' },
    { key: 'years', label: 'Years ahead', kind: 'number', unit: 'years' },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  defaults: { amount: 100000, years: 20, inflation: 5 },
  problem(v) {
    if (!isNumber(v.amount) || v.amount <= 0) return 'Enter an amount.';
    if (!isNumber(v.years) || v.years < 1 || v.years > 80) {
      return 'Enter a number of years between 1 and 80.';
    }
    return inflationProblem(v.inflation);
  },
  compute(v) {
    const years = Math.round(v.years);
    const inflation = rate(v.inflation);
    const cost = futureValue(v.amount, inflation, years);
    const buys = presentValue(v.amount, inflation, years);

    const step = years <= 10 ? 1 : 5;
    const table: CalculatorTable = {
      title: 'Over time',
      columns: [
        { label: 'After', format: 'years' },
        { label: 'Cost of the same goods', format: 'currency' },
        { label: 'What the same rands buy', format: 'currency' },
      ],
      rows: [],
    };
    for (let year = step; year < years; year += step) {
      table.rows.push([
        year,
        futureValue(v.amount, inflation, year),
        presentValue(v.amount, inflation, year),
      ]);
    }
    table.rows.push([years, cost, buys]);

    const term = durationText(years * 12);
    const lost = (1 - buys / v.amount) * 100;
    return {
      headline: `What costs ${rands(v.amount)} today is projected to cost ${rands(cost)} in ${term}. ${rands(v.amount)} kept in cash will then buy what ${rands(buys)} buys today.`,
      // Labels stay the same whatever the term, so saved scenarios line up.
      figures: [
        { label: 'Future cost', value: cost, format: 'currency', meta: `In ${term}` },
        {
          label: 'Buying power of the same rands',
          value: buys,
          format: 'currency',
          tone: buys < v.amount ? 'warn' : 'neutral',
        },
        {
          label: 'Buying power lost',
          value: Math.max(0, lost),
          format: 'percent',
          meta:
            lost < 0
              ? `Prices fall, so the same rands buy ${percentText(Math.round(-lost))} more`
              : undefined,
        },
      ],
      tables: [table],
      notes: [
        `Inflation of ${percentText(v.inflation)} a year, compounded yearly, held constant for the whole period.`,
      ],
    };
  },
};
