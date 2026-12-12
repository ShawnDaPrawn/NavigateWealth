/**
 * The tax on a cash lump sum at retirement, and the pension that cash would
 * otherwise have bought.
 */
import { retirementLumpSumTax, taxFreeRetirementLumpSumLeft } from '../../tax/lumpSumTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, percentProblem, percentText, rands, rate } from '../maths';

export interface RetirementLumpSumValues {
  [key: string]: number;
  fundValue: number;
  lumpSum: number;
  earlierLumpSums: number;
  annuityRate: number;
}

const L = TAX_YEAR.retirementLumpSums;

export const retirementLumpSumCalculator: CalculatorDefinition<RetirementLumpSumValues> = {
  id: 'retirement-lump-sum',
  title: 'Retirement lump sum',
  area: 'retirement',
  summary: 'Works out the tax on a retirement lump sum and compares cash against a higher pension.',
  answers: 'How much should I take in cash when I retire?',
  needs: [
    'The value of the fund at retirement',
    'The cash lump sum being considered',
    'Taxable lump sums taken from retirement funds before',
  ],
  gives: [
    'Tax on the lump sum and the cash in hand',
    'The pension the cash would have bought',
    'The largest lump sum that is tax free',
  ],
  fields: [
    { key: 'fundValue', label: 'Value of the fund at retirement', kind: 'currency' },
    {
      key: 'lumpSum',
      label: 'Cash lump sum',
      kind: 'currency',
      help: 'Usually up to a third of the fund. The rest buys a pension.',
    },
    {
      key: 'earlierLumpSums',
      label: 'Taxable lump sums taken before',
      kind: 'currency',
      help: 'Earlier retirement, withdrawal and severance lump sums. They use up the tax-free band.',
    },
    {
      key: 'annuityRate',
      label: 'Pension a year for each R100 of capital',
      kind: 'percent',
      assumption: true,
      help: 'A life annuity quote, or the drawdown rate of a living annuity.',
    },
  ],
  handOffs: [
    {
      to: 'living-annuity',
      label: 'Draw an income from what is left after the lump sum',
      carry: (v) => (v.fundValue > v.lumpSum ? { capital: v.fundValue - v.lumpSum } : null),
    },
    {
      to: 'annuity-comparison',
      label: 'Compare a living and a life annuity on what is left',
      carry: (v) => (v.fundValue > v.lumpSum ? { capital: v.fundValue - v.lumpSum } : null),
    },
  ],
  defaults: { fundValue: 6000000, lumpSum: 2000000, earlierLumpSums: 0, annuityRate: 6 },
  problem(v) {
    if (!isNumber(v.fundValue) || v.fundValue <= 0) return 'Enter the value of the fund.';
    if (!isNumber(v.lumpSum) || v.lumpSum < 0) return 'Enter a lump sum of zero or more.';
    if (v.lumpSum > v.fundValue) return 'The lump sum cannot be more than the fund.';
    if (!isNumber(v.earlierLumpSums) || v.earlierLumpSums < 0) {
      return 'Enter earlier lump sums of zero or more.';
    }
    return percentProblem(v.annuityRate, 'a pension rate', 1, 25);
  },
  compute(v) {
    const tax = retirementLumpSumTax(v.lumpSum, v.earlierLumpSums);
    const cash = v.lumpSum - tax;
    const taxFree = taxFreeRetirementLumpSumLeft(v.earlierLumpSums);
    const toPension = v.fundValue - v.lumpSum;
    const pension = (toPension * rate(v.annuityRate)) / 12;
    const pensionForgone = (v.lumpSum * rate(v.annuityRate)) / 12;
    const third = v.fundValue * L.maxCashShare;
    const overThird = v.lumpSum > third + 0.5 && v.fundValue > L.deMinimis;

    // The lump sum band by band, after what earlier lump sums used up.
    const from = v.earlierLumpSums;
    const to = v.earlierLumpSums + v.lumpSum;
    const bandRows: Array<[string, number, number, number]> = [];
    L.retirementTable.forEach((bracket, index) => {
      const top = L.retirementTable[index + 1]?.threshold ?? Number.POSITIVE_INFINITY;
      const inBand = Math.max(0, Math.min(to, top) - Math.max(from, bracket.threshold));
      if (inBand <= 0) return;
      const label =
        index === 0
          ? `Up to ${rands(top)}`
          : Number.isFinite(top)
            ? `${rands(bracket.threshold)} to ${rands(top)}`
            : `Above ${rands(bracket.threshold)}`;
      bandRows.push([label, bracket.rate * 100, inBand, inBand * bracket.rate]);
    });

    const notes = [
      `Retirement lump sum table for the ${TAX_YEAR.label} tax year. The first ${rands(L.retirementTable[1].threshold)} of retirement lump sums in a lifetime is tax free; earlier taxable lump sums, withdrawals before retirement included, count against it.`,
      `At most a third of a pension fund, a retirement annuity or the newer part of a provident fund can be taken in cash; the rest must buy a pension. A fund of ${rands(L.deMinimis)} or less can be taken wholly in cash.`,
      `The pension is ${percentText(v.annuityRate)} of the capital a year, before tax. Pension income is taxed as income each year; the lump sum is taxed once, on its own table.`,
    ];
    if (overThird) {
      notes.push(
        `This lump sum is more than a third of the fund (${rands(third)}). That is allowed only from the part of a provident fund built up before 1 March 2021.`,
      );
    }
    if (taxFree > 0 && v.lumpSum > taxFree) {
      notes.push(`A lump sum of ${rands(taxFree)} would be free of tax.`);
    }

    return {
      headline:
        tax === 0
          ? `A lump sum of ${rands(v.lumpSum)} is tax free. The other ${rands(toPension)} buys a pension of about ${rands(pension)} a month.`
          : `Tax on a lump sum of ${rands(v.lumpSum)} is ${rands(tax)}, leaving ${rands(cash)} in hand. The other ${rands(toPension)} buys a pension of about ${rands(pension)} a month.`,
      figures: [
        {
          label: 'Tax on the lump sum',
          value: tax,
          format: 'currency',
          tone: tax > 0 ? 'warn' : 'ok',
        },
        { label: 'Cash in hand', value: cash, format: 'currency', tone: 'ok' },
        {
          label: 'Tax as a share of the lump sum',
          value: v.lumpSum > 0 ? (tax / v.lumpSum) * 100 : 0,
          format: 'percent',
        },
        { label: 'Pension a month from the rest', value: pension, format: 'currency' },
        {
          label: 'Pension a month given up for the cash',
          value: pensionForgone,
          format: 'currency',
          meta: 'Before tax',
        },
        { label: 'Lump sum still tax free', value: taxFree, format: 'currency' },
      ],
      tables:
        bandRows.length > 0
          ? [
              {
                title: 'Tax by band',
                columns: [
                  { label: 'Lump sums in a lifetime' },
                  { label: 'Rate', format: 'percent' },
                  { label: 'Of this lump sum', format: 'currency' },
                  { label: 'Tax', format: 'currency' },
                ],
                rows: bandRows,
              },
            ]
          : [],
      notes,
    };
  },
};
