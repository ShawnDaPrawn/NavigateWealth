/**
 * A living annuity at a chosen drawdown rate: the income it starts at, how
 * long that income keeps pace with inflation, and what is left.
 */
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import {
  inflationProblem,
  isNumber,
  netReturnProblem,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';
import { runDrawdown } from './drawdown';

export interface LivingAnnuityValues {
  [key: string]: number;
  capital: number;
  age: number;
  drawdownRate: number;
  annualReturn: number;
  annualFees: number;
  inflation: number;
}

const BAND = TAX_YEAR.livingAnnuity;
const MIN = BAND.minDrawdown * 100;
const MAX = BAND.maxDrawdown * 100;

export const livingAnnuityCalculator: CalculatorDefinition<LivingAnnuityValues> = {
  id: 'living-annuity',
  title: 'Living annuity drawdown',
  area: 'retirement',
  summary: `Tests how long capital lasts at a chosen drawdown rate within the ${percentText(MIN)} to ${percentText(MAX)} band.`,
  answers: 'How much can I draw without running my capital down?',
  needs: ['Capital invested in the living annuity', 'Age and the drawdown rate', 'Return and fees'],
  gives: [
    'Starting income a month',
    'The age to which income keeps pace with inflation',
    'Capital and income year by year',
  ],
  fields: [
    { key: 'capital', label: 'Capital in the living annuity', kind: 'currency' },
    { key: 'age', label: 'Age now', kind: 'number' },
    {
      key: 'drawdownRate',
      label: 'Drawdown rate in the first year',
      kind: 'percent',
      help: `Between ${percentText(MIN)} and ${percentText(MAX)} of the capital. The income then rises with inflation.`,
    },
    { key: 'annualReturn', label: 'Return a year', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Fees a year', kind: 'percent', assumption: true },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  handOffs: [
    {
      to: 'annuity-comparison',
      label: 'Compare this with a life annuity',
      carry: (v) => ({
        capital: v.capital,
        age: v.age,
        drawdownRate: v.drawdownRate,
        annualReturn: v.annualReturn,
        annualFees: v.annualFees,
        inflation: v.inflation,
      }),
    },
  ],
  defaults: {
    capital: 5000000,
    age: 65,
    drawdownRate: 5,
    annualReturn: 9,
    annualFees: 1.5,
    inflation: 5,
  },
  problem(v) {
    if (!isNumber(v.capital) || v.capital <= 0) return 'Enter the capital in the living annuity.';
    if (!isNumber(v.age) || v.age < 40 || v.age > 99) return 'Enter an age between 40 and 99.';
    return (
      percentProblem(v.drawdownRate, 'a drawdown rate', MIN, MAX) ??
      netReturnProblem(v.annualReturn, v.annualFees) ??
      inflationProblem(v.inflation)
    );
  },
  compute(v) {
    const age = Math.round(v.age);
    const netReturn = rate(v.annualReturn - v.annualFees);
    const run = runDrawdown({
      capital: v.capital,
      drawdownRate: rate(v.drawdownRate),
      netReturn,
      inflation: rate(v.inflation),
      age,
    });
    const first = run.years[0];
    const last = run.years[run.years.length - 1];
    const at = (target: number) => run.years.find((year) => year.age === target);
    const in20 = at(age + 20);
    const realCapital = (year: { age: number; capital: number }) =>
      year.capital / Math.pow(1 + rate(v.inflation), year.age - age);
    const sustainable = run.cappedFromAge === null;
    const realReturn = (1 + netReturn) / (1 + rate(v.inflation)) - 1;

    const notes = [
      `The income starts at ${percentText(v.drawdownRate)} of the capital and rises with inflation of ${percentText(v.inflation)} a year. The capital earns ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees, which is ${percentText(realReturn * 100)} a year after inflation.`,
      `The law holds the income between ${percentText(MIN)} and ${percentText(MAX)} of the capital, set once a year. When the income asked for passes ${percentText(MAX)}, it can only be ${percentText(MAX)} of what is left, and it falls from then on.`,
      'Returns are taken as the same every year. Poor returns in the first years of retirement do more damage than the average suggests.',
      'The income is taxed as income. What is left at death goes to the nominated beneficiaries.',
      `Once the capital is ${rands(BAND.commutationThreshold)} or less it can be taken as cash.`,
    ];
    if (realReturn < rate(v.drawdownRate)) {
      notes.push(
        `The drawdown of ${percentText(v.drawdownRate)} is more than the return after inflation and fees of ${percentText(realReturn * 100)}, so the capital shrinks in real terms from the first year.`,
      );
    }

    return {
      headline: sustainable
        ? `At ${percentText(v.drawdownRate)} the annuity starts at ${rands(first.income / 12)} a month, and the income keeps pace with inflation to age ${last.age}.`
        : `At ${percentText(v.drawdownRate)} the annuity starts at ${rands(first.income / 12)} a month. The income keeps pace with inflation until age ${run.cappedFromAge}, when it reaches the ${percentText(MAX)} ceiling and starts to fall.`,
      figures: [
        { label: 'Income a month to start', value: first.income / 12, format: 'currency' },
        // One label whether the income lasts or not, so saved scenarios line up.
        sustainable
          ? {
              label: 'Income keeps pace with inflation to age',
              value: last.age,
              format: 'number',
              tone: 'ok',
              meta: 'The end of this projection',
            }
          : {
              label: 'Income keeps pace with inflation to age',
              value: run.cappedFromAge as number,
              format: 'number',
              tone: (run.cappedFromAge as number) - age < 20 ? 'bad' : 'warn',
              meta: `Then it falls. ${(run.cappedFromAge as number) - age} years from now`,
            },
        ...(in20
          ? [
              {
                label: 'Capital after 20 years',
                value: realCapital(in20),
                format: 'currency' as const,
                meta: `At age ${in20.age}, in today's money`,
              },
              {
                label: 'Income a month after 20 years',
                value: in20.realIncome / 12,
                format: 'currency' as const,
                meta: `At age ${in20.age}, in today's money`,
              },
            ]
          : []),
        ...(run.halvedAtAge !== null
          ? [
              {
                label: 'Income halves in real terms by age',
                value: run.halvedAtAge,
                format: 'number' as const,
                tone: 'bad' as const,
              },
            ]
          : []),
      ],
      tables: [
        {
          title: 'Year by year',
          columns: [
            { label: 'Age', format: 'number' },
            { label: 'Capital at the start', format: 'currency' },
            { label: 'Drawdown', format: 'percent' },
            { label: 'Income a month', format: 'currency' },
            { label: "In today's money", format: 'currency' },
          ],
          rows: run.years.map((year) => [
            year.age,
            year.capital,
            year.rate * 100,
            year.income / 12,
            year.realIncome / 12,
          ]),
        },
      ],
      notes,
    };
  },
};
