/**
 * What a retirement fund contribution saves in tax this year, and so what it
 * really costs.
 */
import {
  marginalRate,
  medicalSchemeCredit,
  normalTax,
  retirementDeductionLimit,
} from '../../tax/incomeTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface RaTaxBenefitValues {
  [key: string]: number;
  age: number;
  medicalMembers: number;
  taxableIncome: number;
  capitalGain: number;
  existingMonthly: number;
  contributionMonthly: number;
}

const R = TAX_YEAR.retirementFundDeduction;

export const raTaxBenefitCalculator: CalculatorDefinition<RaTaxBenefitValues> = {
  id: 'ra-tax-benefit',
  title: 'Retirement annuity tax benefit',
  area: 'retirement',
  summary: 'Shows the tax deduction, the refund and the real cost of a retirement contribution.',
  answers: 'How much tax do I get back if I put more into a retirement annuity?',
  needs: [
    'Taxable income for the year, before retirement contributions',
    'What is already paid into retirement funds',
    'The new monthly contribution',
  ],
  gives: [
    'Tax saved in the year',
    'What the contribution really costs a month',
    'How much more can still be deducted',
  ],
  fields: [
    {
      key: 'age',
      label: 'Age at the end of the tax year',
      kind: 'number',
      help: `On ${TAX_YEAR.endsOn}.`,
    },
    {
      key: 'taxableIncome',
      label: 'Taxable income for the year',
      kind: 'currency',
      help: 'Before any retirement fund contributions are deducted.',
    },
    {
      key: 'capitalGain',
      label: 'Taxable capital gain included above',
      kind: 'currency',
      help: 'Taxed as income, but not counted towards the deduction limit. Leave at zero if there is none.',
    },
    {
      key: 'existingMonthly',
      label: 'Already paid into retirement funds, a month',
      kind: 'currency',
      help: "The member's and the employer's contributions to a pension or provident fund, and any retirement annuity.",
    },
    { key: 'contributionMonthly', label: 'New contribution a month', kind: 'currency' },
    {
      key: 'medicalMembers',
      label: 'People on the medical scheme',
      kind: 'number',
      assumption: true,
      help: 'The taxpayer and dependants. Leave at zero for no medical scheme credit.',
    },
  ],
  defaults: {
    medicalMembers: 0,
    age: 40,
    taxableIncome: 900000,
    capitalGain: 0,
    existingMonthly: 7500,
    contributionMonthly: 5000,
  },
  problem(v) {
    const members = v.medicalMembers ?? 0;
    if (!Number.isInteger(members) || members < 0 || members > 20) {
      return 'Enter between 0 and 20 people on the medical scheme.';
    }
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    if (!isNumber(v.taxableIncome) || v.taxableIncome <= 0) return 'Enter the taxable income.';
    if (!isNumber(v.capitalGain) || v.capitalGain < 0 || v.capitalGain > v.taxableIncome) {
      return 'Enter a capital gain of zero or more, and no more than the taxable income.';
    }
    if (!isNumber(v.existingMonthly) || v.existingMonthly < 0) {
      return 'Enter existing contributions of zero or more.';
    }
    if (!isNumber(v.contributionMonthly) || v.contributionMonthly <= 0) {
      return 'Enter the new contribution.';
    }
    return null;
  },
  compute(v) {
    const age = Math.round(v.age);
    // Section 11F: the limit is worked on income without the taxable capital
    // gain, though the gain is still taxed.
    const limitBase = v.taxableIncome - v.capitalGain;
    const limit = Math.round(retirementDeductionLimit(limitBase, limitBase));
    const existing = v.existingMonthly * 12;
    const contribution = v.contributionMonthly * 12;
    const existingDeducted = Math.min(existing, limit);
    const room = limit - existingDeducted;
    const deductible = Math.min(contribution, room);
    const carried = contribution - deductible;
    const before = v.taxableIncome - existingDeducted;
    const credit = medicalSchemeCredit(v.medicalMembers ?? 0);
    const taxBefore = normalTax(before, age, credit);
    const taxAfter = normalTax(before - deductible, age, credit);
    const saving = taxBefore - taxAfter;
    const realCost = contribution - saving;
    const roomLeft = room - deductible;
    const marginal = marginalRate(before) * 100;

    const notes = [
      `Tax tables for the ${TAX_YEAR.label} tax year. Contributions to pension, provident and retirement annuity funds together are deductible up to ${percentText(R.rate * 100)} of income, and no more than ${rands(R.annualCap)} a year.`,
      `On this income the limit is ${rands(limit)}, of which ${rands(existingDeducted)} is used by what is already paid in.`,
      ...(v.capitalGain > 0
        ? [
            `The ${rands(v.capitalGain)} taxable capital gain is taxed with the rest of the income, but the limit is worked on the ${rands(limitBase)} without it.`,
          ]
        : []),
      'An employer deducts its own fund contributions before PAYE. A retirement annuity paid privately is claimed on the tax return, so the saving arrives as a refund, or sooner if the employer is given the proof.',
      'The tax is deferred, not cancelled: the first part of the lump sum at retirement is tax free, and the pension is taxed as income.',
    ];
    if (carried > 0) {
      notes.push(
        `${rands(carried)} of the new contribution is above the limit. It is not lost: it carries forward and is deducted in later years, or comes off the taxable lump sum at retirement.`,
      );
    }

    return {
      headline:
        saving > 0
          ? `A contribution of ${rands(v.contributionMonthly)} a month saves ${rands(saving)} in tax this year, so it really costs ${rands(realCost / 12)} a month.`
          : `A contribution of ${rands(v.contributionMonthly)} a month saves no tax this year on these figures.`,
      figures: [
        { label: 'Tax saved in the year', value: saving, format: 'currency', tone: 'ok' },
        { label: 'Real cost a month', value: realCost / 12, format: 'currency' },
        {
          label: 'Tax back on each rand contributed',
          value: (saving / contribution) * 100,
          format: 'percent',
          meta: `Marginal rate ${percentText(marginal)}`,
        },
        { label: 'Deductible this year', value: deductible, format: 'currency' },
        {
          label: 'Room left under the limit',
          value: roomLeft,
          format: 'currency',
          meta:
            roomLeft > 0
              ? `${rands(roomLeft / 12)} a month more could be deducted`
              : 'The limit is fully used',
        },
      ],
      tables: [
        {
          title: 'How the saving is worked out',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Taxable income before contributions', v.taxableIncome],
            ['Deduction limit', limit],
            ['Less: used by what is already paid in', -existingDeducted],
            ['Room for the new contribution', room],
            ['New contribution for the year', contribution],
            ['Deductible this year', deductible],
            ['Tax without the new contribution', taxBefore],
            ['Tax with it', taxAfter],
            ['Tax saved', saving],
            ['Real cost of the contribution', realCost],
          ],
        },
      ],
      notes,
    };
  },
};
