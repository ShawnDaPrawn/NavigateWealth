/**
 * A return before and after fees, tax and inflation, in either direction.
 */
import type { CalculatorDefinition } from '../types';
import {
  durationText,
  futureValue,
  inflationProblem,
  isNumber,
  percentProblem,
  percentText,
  rands,
  rate,
  realRate,
} from '../maths';

export interface RealReturnValues {
  [key: string]: number | string;
  mode: string;
  returnPercent: number;
  inflation: number;
  fees: number;
  taxRate: number;
  amount: number;
}

/** The return after fees and tax, then after inflation. All decimals. */
export function realReturnFrom(
  nominal: number,
  inflation: number,
  fees: number,
  taxRate: number,
): { net: number; real: number } {
  // Tax is on a gain only: a loss earns no tax relief.
  const gross = nominal - fees;
  const net = gross > 0 ? gross * (1 - taxRate) : gross;
  return { net, real: realRate(net, inflation) };
}

/** The return before fees and tax that leaves `real` after them and inflation. */
export function nominalReturnFor(
  real: number,
  inflation: number,
  fees: number,
  taxRate: number,
): number {
  const net = (1 + real) * (1 + inflation) - 1;
  return (net > 0 ? net / (1 - taxRate) : net) + fees;
}

const TERMS = [5, 10, 20, 30];

export const realReturnCalculator: CalculatorDefinition<RealReturnValues> = {
  id: 'real-return',
  title: 'Real return',
  area: 'utilities',
  summary: 'Converts a return to its value after inflation, and back.',
  answers: 'What is my return really worth after inflation, fees and tax?',
  needs: [
    'A return, before or after inflation',
    'Inflation',
    'Fees and the tax rate on the return',
  ],
  gives: [
    'The return after fees, tax and inflation, or the return needed to earn it',
    "What an amount grows to, and what that buys in today's money",
  ],
  fields: [
    {
      key: 'mode',
      label: 'Work out',
      kind: 'select',
      options: [
        { value: 'real', label: 'The return after inflation' },
        { value: 'nominal', label: 'The return needed before inflation' },
      ],
    },
    {
      key: 'returnPercent',
      label: 'Return',
      kind: 'percent',
      help: 'Before fees, tax and inflation, or the return wanted after all three.',
    },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
    { key: 'fees', label: 'Total yearly fees', kind: 'percent', assumption: true },
    {
      key: 'taxRate',
      label: 'Tax on the return',
      kind: 'percent',
      assumption: true,
      help: "The share of each year's return lost to tax. 0 in a retirement fund or tax-free account.",
    },
    { key: 'amount', label: 'Amount to illustrate', kind: 'currency' },
  ],
  defaults: {
    mode: 'real',
    returnPercent: 10,
    inflation: 5,
    fees: 1,
    taxRate: 0,
    amount: 100000,
  },
  problem(v) {
    if (v.mode !== 'real' && v.mode !== 'nominal') return 'Choose what to work out.';
    if (!isNumber(v.amount) || v.amount <= 0) return 'Enter an amount to illustrate.';
    return (
      percentProblem(v.returnPercent, 'a return', -50, 100) ??
      inflationProblem(v.inflation) ??
      percentProblem(v.fees, 'yearly fees', 0, 10) ??
      percentProblem(v.taxRate, 'a tax rate', 0, 45)
    );
  },
  compute(v) {
    const inflation = rate(v.inflation);
    const fees = rate(v.fees);
    const tax = rate(v.taxRate);
    const fromNominal = v.mode !== 'nominal';
    const nominal = fromNominal
      ? rate(v.returnPercent)
      : nominalReturnFor(rate(v.returnPercent), inflation, fees, tax);
    const { net, real } = realReturnFrom(nominal, inflation, fees, tax);

    return {
      headline: fromNominal
        ? `A return of ${percentText(nominal * 100)} a year is ${percentText(net * 100)} after fees and tax, and ${percentText(real * 100)} after inflation of ${percentText(v.inflation)}.`
        : `To earn ${percentText(v.returnPercent)} a year after inflation of ${percentText(v.inflation)}, fees and tax, an investment must return ${percentText(nominal * 100)} a year before them.`,
      figures: [
        {
          label: 'Return before fees and tax',
          value: nominal * 100,
          format: 'percent',
          tone: fromNominal ? 'neutral' : 'ok',
        },
        { label: 'After fees and tax', value: net * 100, format: 'percent' },
        {
          label: 'After inflation as well',
          value: real * 100,
          format: 'percent',
          tone: fromNominal ? (real >= 0 ? 'ok' : 'bad') : 'neutral',
        },
        {
          label: 'Taken by fees and tax',
          value: (nominal - net) * 100,
          format: 'percent',
          meta: 'Percentage points a year',
        },
      ],
      tables: [
        {
          title: `What ${rands(v.amount)} becomes`,
          columns: [
            { label: 'After' },
            { label: 'Before fees and tax', format: 'currency' },
            { label: 'After fees and tax', format: 'currency' },
            { label: "In today's money", format: 'currency' },
          ],
          rows: TERMS.map((years) => [
            `${durationText(years * 12)}`,
            futureValue(v.amount, nominal, years),
            futureValue(v.amount, net, years),
            futureValue(v.amount, real, years),
          ]),
        },
      ],
      notes: [
        'The return after inflation is (1 + return) ÷ (1 + inflation) − 1, not the one less the other: 10% with 5% inflation is 4.76%, not 5%.',
        `Fees of ${percentText(v.fees)} come off the return first, and tax of ${percentText(v.taxRate)} is taken from what is left each year.`,
        "Today's money is what the amount at the end would buy at today's prices.",
      ],
    };
  },
};
