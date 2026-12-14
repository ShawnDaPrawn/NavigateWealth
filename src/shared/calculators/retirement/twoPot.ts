/**
 * A withdrawal from the savings pot of a retirement fund: the tax on it now,
 * and what the money would have been worth at retirement.
 */
import { marginalRate, normalTax } from '../../tax/incomeTax.ts';
import { TAX_YEAR } from '../../tax/taxYear.ts';
import type { CalculatorDefinition } from '../types.ts';
import {
  futureValue,
  inflationProblem,
  isNumber,
  netReturnProblem,
  percentText,
  presentValue,
  rands,
  rate,
} from '../maths.ts';

export interface TwoPotValues {
  [key: string]: number;
  withdrawal: number;
  taxableIncome: number;
  age: number;
  yearsToRetirement: number;
  annualReturn: number;
  annualFees: number;
  inflation: number;
}

const TWO_POT = TAX_YEAR.twoPot;

export const twoPotCalculator: CalculatorDefinition<TwoPotValues> = {
  id: 'two-pot',
  title: 'Two-pot withdrawal',
  area: 'retirement',
  summary: 'Shows the tax on a savings-pot withdrawal and what it costs at retirement.',
  answers: 'What do I actually get if I withdraw from my savings pot, and what does it cost me?',
  needs: [
    'The amount to withdraw from the savings pot',
    'Taxable income for the year and age',
    'Years to retirement',
  ],
  gives: [
    'Tax on the withdrawal and the cash in hand',
    'What the money would be worth at retirement',
    'The rate of tax on the withdrawal',
  ],
  fields: [
    {
      key: 'withdrawal',
      label: 'Withdrawal from the savings pot',
      kind: 'currency',
      help: `At least ${rands(TWO_POT.minWithdrawal)}, once in a tax year.`,
    },
    {
      key: 'taxableIncome',
      label: 'Taxable income for the year, before the withdrawal',
      kind: 'currency',
    },
    { key: 'age', label: 'Age at the end of the tax year', kind: 'number' },
    { key: 'yearsToRetirement', label: 'Years to retirement', kind: 'number', unit: 'years' },
    { key: 'annualReturn', label: 'Return a year', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Fees a year', kind: 'percent', assumption: true },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  handOffs: [
    {
      to: 'retirement',
      label: 'Check whether retirement is on track',
      carry: (v) => {
        const retirementAge = v.age + v.yearsToRetirement;
        return v.yearsToRetirement >= 1 && retirementAge <= 100
          ? {
              currentAge: v.age,
              retirementAge,
              preRetirementReturn: v.annualReturn,
              annualFees: v.annualFees,
              inflation: v.inflation,
            }
          : null;
      },
    },
  ],
  defaults: {
    withdrawal: 30000,
    taxableIncome: 480000,
    age: 40,
    yearsToRetirement: 25,
    annualReturn: 10,
    annualFees: 1,
    inflation: 5,
  },
  problem(v) {
    if (!isNumber(v.withdrawal) || v.withdrawal < TWO_POT.minWithdrawal) {
      return `Enter a withdrawal of ${rands(TWO_POT.minWithdrawal)} or more.`;
    }
    if (!isNumber(v.taxableIncome) || v.taxableIncome < 0) {
      return 'Enter a taxable income of zero or more.';
    }
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    if (!isNumber(v.yearsToRetirement) || v.yearsToRetirement < 0 || v.yearsToRetirement > 60) {
      return 'Enter between 0 and 60 years to retirement.';
    }
    return netReturnProblem(v.annualReturn, v.annualFees) ?? inflationProblem(v.inflation);
  },
  compute(v) {
    const age = Math.round(v.age);
    const years = Math.round(v.yearsToRetirement);
    const tax = normalTax(v.taxableIncome + v.withdrawal, age) - normalTax(v.taxableIncome, age);
    const cash = v.withdrawal - tax;
    const atRetirement = futureValue(v.withdrawal, rate(v.annualReturn - v.annualFees), years);
    const atRetirementReal = presentValue(atRetirement, rate(v.inflation), years);
    const taxShare = (tax / v.withdrawal) * 100;
    const marginal = marginalRate(v.taxableIncome + v.withdrawal) * 100;

    return {
      headline: `Of a ${rands(v.withdrawal)} withdrawal, ${rands(tax)} goes to tax and ${rands(cash)} is paid out. Left in the fund it would be worth ${rands(atRetirementReal)} in today's money at retirement.`,
      figures: [
        { label: 'Cash in hand', value: cash, format: 'currency' },
        { label: 'Tax on the withdrawal', value: tax, format: 'currency', tone: 'warn' },
        { label: 'Tax as a share of the withdrawal', value: taxShare, format: 'percent' },
        {
          label: 'Worth at retirement if left alone',
          value: atRetirementReal,
          format: 'currency',
          tone: 'bad',
          meta: `In today's money. ${rands(atRetirement)} in the money of the day.`,
        },
        {
          label: 'Given up at retirement for each R100 in hand',
          value: cash > 0 ? (atRetirementReal / cash) * 100 : 0,
          format: 'currency',
          meta: "In today's money",
        },
      ],
      tables: [
        {
          title: 'How it is worked out',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Withdrawal', v.withdrawal],
            [
              'Tax for the year with the withdrawal',
              normalTax(v.taxableIncome + v.withdrawal, age),
            ],
            ['Tax for the year without it', normalTax(v.taxableIncome, age)],
            ['Tax on the withdrawal', tax],
            ['Cash in hand', cash],
            [`Left in the fund for ${years} ${years === 1 ? 'year' : 'years'}`, atRetirement],
            ["The same, in today's money", atRetirementReal],
          ],
        },
      ],
      notes: [
        `Tax tables for the ${TAX_YEAR.label} tax year. A savings-pot withdrawal is added to the year's income and taxed at the member's own rates, here up to ${percentText(marginal)}. The fund withholds the tax on a SARS directive, and takes off any tax the member owes SARS.`,
        `One withdrawal can be made in a tax year, of at least ${rands(TWO_POT.minWithdrawal)}. Funds charge a fee for each withdrawal, which is not counted here.`,
        `Left alone the money is taken to earn ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees a year, with inflation at ${percentText(v.inflation)}.`,
        `What is left in the savings pot at retirement can be taken as cash, the first ${rands(TAX_YEAR.retirementLumpSums.retirementTable[1].threshold)} of retirement lump sums free of tax.`,
      ],
    };
  },
};
