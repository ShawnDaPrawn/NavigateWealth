/**
 * The same capital in a living annuity, a life annuity and a blend of the
 * two: the income each pays through retirement and what each leaves behind.
 */
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import {
  escalationProblem,
  inflationProblem,
  isNumber,
  netReturnProblem,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';
import { runDrawdown } from './drawdown';

export interface AnnuityComparisonValues {
  [key: string]: number;
  capital: number;
  age: number;
  lifeAnnuityRate: number;
  lifeAnnuityIncrease: number;
  blendShare: number;
  drawdownRate: number;
  annualReturn: number;
  annualFees: number;
  inflation: number;
}

const BAND = TAX_YEAR.livingAnnuity;
const LIFE = 'Life annuity';
const LIVING = 'Living annuity';

export const annuityComparisonCalculator: CalculatorDefinition<AnnuityComparisonValues> = {
  id: 'annuity-comparison',
  title: 'Living or life annuity',
  area: 'retirement',
  summary: 'Compares the income from a living annuity, a life annuity and a blend of the two.',
  answers: 'Should I buy a guaranteed income, keep the capital invested, or do both?',
  needs: [
    'Capital at retirement and age',
    'A life annuity quote: the starting income and its yearly increase',
    'The drawdown rate, return and fees for a living annuity',
  ],
  gives: [
    'Starting income from each option',
    "Income at later ages, in today's money",
    'Capital left for heirs',
  ],
  fields: [
    { key: 'capital', label: 'Capital at retirement', kind: 'currency' },
    { key: 'age', label: 'Age at retirement', kind: 'number' },
    {
      key: 'lifeAnnuityRate',
      label: 'Starting income as a share of the capital',
      kind: 'percent',
      group: LIFE,
      help: "From an insurer's quote: the first year's income divided by the purchase price.",
    },
    {
      key: 'lifeAnnuityIncrease',
      label: 'Yearly increase in the income',
      kind: 'percent',
      group: LIFE,
    },
    {
      key: 'drawdownRate',
      label: 'Drawdown rate in the first year',
      kind: 'percent',
      group: LIVING,
    },
    {
      key: 'annualReturn',
      label: 'Return a year',
      kind: 'percent',
      group: LIVING,
      assumption: true,
    },
    { key: 'annualFees', label: 'Fees a year', kind: 'percent', group: LIVING, assumption: true },
    {
      key: 'blendShare',
      label: 'Share of the capital in the life annuity, for the blend',
      kind: 'percent',
    },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  defaults: {
    capital: 5000000,
    age: 65,
    lifeAnnuityRate: 7.5,
    lifeAnnuityIncrease: 5,
    blendShare: 50,
    drawdownRate: 5,
    annualReturn: 9,
    annualFees: 1.5,
    inflation: 5,
  },
  problem(v) {
    if (!isNumber(v.capital) || v.capital <= 0) return 'Enter the capital at retirement.';
    if (!isNumber(v.age) || v.age < 40 || v.age > 99) return 'Enter an age between 40 and 99.';
    return (
      percentProblem(v.lifeAnnuityRate, 'a life annuity income', 1, 25) ??
      escalationProblem(v.lifeAnnuityIncrease, 'a yearly increase in the life annuity') ??
      percentProblem(
        v.drawdownRate,
        'a drawdown rate',
        BAND.minDrawdown * 100,
        BAND.maxDrawdown * 100,
      ) ??
      netReturnProblem(v.annualReturn, v.annualFees) ??
      percentProblem(v.blendShare, 'a share', 0, 100) ??
      inflationProblem(v.inflation)
    );
  },
  compute(v) {
    const age = Math.round(v.age);
    const inflation = rate(v.inflation);
    const share = rate(v.blendShare);
    const living = (capital: number) =>
      runDrawdown({
        capital,
        drawdownRate: rate(v.drawdownRate),
        netReturn: rate(v.annualReturn - v.annualFees),
        inflation,
        age,
      });
    const whole = living(v.capital);
    const part = living(v.capital * (1 - share));

    const rows = whole.years.map((year, index) => {
      const deflator = Math.pow(1 + inflation, index);
      const lifeIncome =
        (v.capital * rate(v.lifeAnnuityRate) * Math.pow(1 + rate(v.lifeAnnuityIncrease), index)) /
        deflator;
      const blend = share * lifeIncome + (part.years[index]?.realIncome ?? 0);
      return {
        age: year.age,
        living: year.realIncome,
        life: lifeIncome,
        blend,
        capital: year.capital / deflator,
        blendCapital: (part.years[index]?.capital ?? 0) / deflator,
      };
    });
    const first = rows[0];
    // The first age from which the life annuity pays more in every later year.
    const lastBehind = rows.reduce(
      (last, row, index) => (row.life > row.living ? last : index),
      -1,
    );
    const aheadFrom = rows[lastBehind + 1];
    const at85 = rows.find((row) => row.age === Math.max(85, age + 10)) ?? rows[rows.length - 1];

    const notes = [
      "Every figure after the first year is in today's money.",
      `A life annuity pays for life whatever happens to markets, and stops at death (or at the death of a spouse, if a joint annuity is bought). The quote used starts at ${percentText(v.lifeAnnuityRate)} of the purchase price and rises ${percentText(v.lifeAnnuityIncrease)} a year.`,
      `A living annuity keeps the capital invested and leaves what is left to beneficiaries, but the income depends on returns and is held to ${percentText(BAND.maxDrawdown * 100)} of the capital. It is taken to earn ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees every year.`,
      `The blend puts ${percentText(v.blendShare)} of the capital in the life annuity and the rest in a living annuity drawn at the same rate.`,
      'All three incomes are taxed as income.',
    ];

    return {
      headline: `In the first year the life annuity pays ${rands(first.life / 12)} a month, the living annuity ${rands(first.living / 12)} and the blend ${rands(first.blend / 12)}. By age ${at85.age} they pay ${rands(at85.life / 12)}, ${rands(at85.living / 12)} and ${rands(at85.blend / 12)} in today's money.`,
      figures: [
        { label: 'Life annuity a month to start', value: first.life / 12, format: 'currency' },
        { label: 'Living annuity a month to start', value: first.living / 12, format: 'currency' },
        { label: 'Blend a month to start', value: first.blend / 12, format: 'currency' },
        ...(aheadFrom
          ? [
              {
                label: 'Life annuity pays more from age',
                value: aheadFrom.age,
                format: 'number' as const,
                meta: lastBehind === -1 ? 'From the start' : 'And in every year after it',
              },
            ]
          : []),
        {
          label: 'Living annuity capital left',
          value: at85.capital,
          format: 'currency',
          meta: `At age ${at85.age}, in today's money. A life annuity leaves none.`,
        },
      ],
      tables: [
        {
          title: "Income a month, in today's money",
          columns: [
            { label: 'Age', format: 'number' },
            { label: 'Life annuity', format: 'currency' },
            { label: 'Living annuity', format: 'currency' },
            { label: 'Blend', format: 'currency' },
            { label: 'Living annuity capital', format: 'currency' },
            { label: 'Blend capital', format: 'currency' },
          ],
          rows: rows.map((row) => [
            row.age,
            row.life / 12,
            row.living / 12,
            row.blend / 12,
            row.capital,
            row.blendCapital,
          ]),
        },
      ],
      notes,
    };
  },
};
