/**
 * Leaving a job: cashing out the retirement fund against preserving it.
 */
import { withdrawalLumpSumTax } from '../../tax/lumpSumTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import {
  durationText,
  futureValue,
  inflationProblem,
  isNumber,
  netReturnProblem,
  percentText,
  presentValue,
  rands,
  rate,
} from '../maths';

export interface PreservationValues {
  [key: string]: number;
  cashAmount: number;
  earlierLumpSums: number;
  yearsToRetirement: number;
  annualReturn: number;
  annualFees: number;
  inflation: number;
}

const L = TAX_YEAR.retirementLumpSums;

export const preservationCalculator: CalculatorDefinition<PreservationValues> = {
  id: 'preservation',
  title: 'Preserve or cash out',
  area: 'retirement',
  summary: 'Compares preserving a fund on changing jobs with cashing it out after tax.',
  answers: 'I am changing jobs. Should I take my pension money or move it?',
  needs: [
    'The amount that can be taken in cash',
    'Lump sums taken from retirement funds before',
    'Years to retirement',
  ],
  gives: [
    'Tax on cashing out and the cash in hand',
    'What the same money is worth at retirement if preserved',
    'What each R100 taken now costs at retirement',
  ],
  fields: [
    {
      key: 'cashAmount',
      label: 'Vested amount that can be taken in cash',
      kind: 'currency',
      help: 'The vested part of the fund. A savings pot withdrawal is taxed as income, not on this table, and the retirement part must stay invested.',
    },
    {
      key: 'earlierLumpSums',
      label: 'Taxable lump sums taken before',
      kind: 'currency',
      help: 'Earlier withdrawals and retirement lump sums. They push this one into higher bands.',
    },
    { key: 'yearsToRetirement', label: 'Years to retirement', kind: 'number', unit: 'years' },
    { key: 'annualReturn', label: 'Return a year', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Fees a year', kind: 'percent', assumption: true },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  defaults: {
    cashAmount: 800000,
    earlierLumpSums: 0,
    yearsToRetirement: 25,
    annualReturn: 10,
    annualFees: 1,
    inflation: 5,
  },
  problem(v) {
    if (!isNumber(v.cashAmount) || v.cashAmount <= 0) {
      return 'Enter the amount that can be taken in cash.';
    }
    if (!isNumber(v.earlierLumpSums) || v.earlierLumpSums < 0) {
      return 'Enter earlier lump sums of zero or more.';
    }
    if (!isNumber(v.yearsToRetirement) || v.yearsToRetirement < 1 || v.yearsToRetirement > 60) {
      return 'Enter between 1 and 60 years to retirement.';
    }
    return netReturnProblem(v.annualReturn, v.annualFees) ?? inflationProblem(v.inflation);
  },
  compute(v) {
    const years = Math.round(v.yearsToRetirement);
    const net = rate(v.annualReturn - v.annualFees);
    const tax = withdrawalLumpSumTax(v.cashAmount, v.earlierLumpSums);
    const cash = v.cashAmount - tax;
    const preserved = futureValue(v.cashAmount, net, years);
    const preservedReal = presentValue(preserved, rate(v.inflation), years);
    const cashInvestedReal = presentValue(futureValue(cash, net, years), rate(v.inflation), years);
    const taxFreeAtRetirement = L.retirementTable[1].threshold;
    const term = durationText(years * 12);

    return {
      headline: `Cashing out ${rands(v.cashAmount)} costs ${rands(tax)} in tax and leaves ${rands(cash)}. Preserved, the full amount grows to ${rands(preservedReal)} in today's money over ${term}.`,
      figures: [
        { label: 'Cash in hand', value: cash, format: 'currency' },
        { label: 'Tax on cashing out', value: tax, format: 'currency', tone: 'warn' },
        {
          label: 'Tax as a share of the amount',
          value: (tax / v.cashAmount) * 100,
          format: 'percent',
        },
        {
          label: 'Worth at retirement if preserved',
          value: preservedReal,
          format: 'currency',
          tone: 'ok',
          meta: `In today's money. ${rands(preserved)} in the money of the day.`,
        },
        {
          label: 'Given up at retirement for each R100 in hand',
          value: cash > 0 ? (preservedReal / cash) * 100 : 0,
          format: 'currency',
          meta: "In today's money",
        },
      ],
      tables: [
        {
          title: 'The two choices',
          columns: [
            { label: 'Item' },
            { label: 'Cash out', format: 'currency' },
            { label: 'Preserve', format: 'currency' },
          ],
          rows: [
            ['Amount', v.cashAmount, v.cashAmount],
            ['Tax now', tax, 0],
            ['Available now', cash, 0],
            [`At retirement in ${term}, in today's money`, cashInvestedReal, preservedReal],
          ],
        },
      ],
      notes: [
        `Withdrawal lump sum table for the ${TAX_YEAR.label} tax year: the first ${rands(L.withdrawalTable[1].threshold)} of withdrawals in a lifetime is tax free, then ${percentText(L.withdrawalTable[1].rate * 100)}, ${percentText(L.withdrawalTable[2].rate * 100)} and ${percentText(L.withdrawalTable[3].rate * 100)}.`,
        `A transfer to a preservation fund, a new employer's fund or a retirement annuity is not taxed. A preservation fund allows one withdrawal of the vested part before retirement.`,
        "A savings pot withdrawal is taxed as income at the member's own rate, not on this table, and does not count against these bands. The two-pot calculator works that out.",
        `Cashing out also uses up the ${rands(taxFreeAtRetirement)} that is tax free on retirement lump sums: every rand withdrawn now counts against it later.`,
        `The "cash out" column at retirement assumes all the cash is invested at the same return, with no tax on its growth. Spent, it is worth nothing at retirement. Returns are ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees a year, with inflation at ${percentText(v.inflation)}.`,
      ],
    };
  },
};
