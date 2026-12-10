/**
 * Severe illness cover need, on the Risk Planning FNA's engine: a multiple of
 * gross income that rises with the income.
 */
import {
  SEVERE_ILLNESS_COVER,
  calculateSevereIllnessCover,
  normaliseRiskInput,
} from '../../fna-calculations/riskPlanning';
import type { CalculatorDefinition } from '../types';
import { isNumber, rands } from '../maths';

export interface SevereIllnessValues {
  [key: string]: number;
  grossMonthlyIncome: number;
  existingCover: number;
}

export const severeIllnessCalculator: CalculatorDefinition<SevereIllnessValues> = {
  id: 'severe-illness',
  title: 'Severe illness cover need',
  area: 'risk',
  summary: 'Estimates the cover needed for treatment, recovery time and lifestyle changes.',
  answers: 'How much severe illness cover should I have?',
  needs: ['Gross monthly income', 'Severe illness cover in place'],
  gives: ['Cover needed', 'The shortfall after cover in place', 'The income band used'],
  fields: [
    { key: 'grossMonthlyIncome', label: 'Gross income a month', kind: 'currency' },
    { key: 'existingCover', label: 'Severe illness cover in place', kind: 'currency' },
  ],
  defaults: { grossMonthlyIncome: 60000, existingCover: 500000 },
  problem(v) {
    if (!isNumber(v.grossMonthlyIncome) || v.grossMonthlyIncome <= 0) {
      return 'Enter the gross income.';
    }
    if (!isNumber(v.existingCover) || v.existingCover < 0) return 'Enter cover of zero or more.';
    return null;
  },
  compute(v) {
    const illness = calculateSevereIllnessCover(
      normaliseRiskInput({
        grossMonthlyIncome: v.grossMonthlyIncome,
        existingCover: { severeIllness: { personal: v.existingCover, group: 0 } },
      }),
    );
    const surplus = Math.max(0, illness.existingCover.total - illness.grossNeed);
    const years = illness.incomeMultiple;

    return {
      headline:
        illness.netShortfall > 0
          ? `Cover of ${rands(illness.grossNeed)} is needed, ${years} years of gross income, and ${rands(illness.existingCover.total)} is in place: a shortfall of ${rands(illness.netShortfall)}.`
          : `Cover of ${rands(illness.grossNeed)} is needed, ${years} years of gross income, and ${rands(illness.existingCover.total)} is in place.`,
      figures: [
        // One label whatever the answer, so saved scenarios line up.
        {
          label: 'Cover shortfall',
          value: Math.max(0, illness.netShortfall),
          format: 'currency',
          tone: illness.netShortfall > 0 ? 'bad' : 'ok',
          meta: illness.netShortfall > 0 ? undefined : `${rands(surplus)} more cover than the need`,
        },
        { label: 'Cover needed', value: illness.grossNeed, format: 'currency' },
        { label: 'Cover in place', value: illness.existingCover.total, format: 'currency' },
        { label: 'Gross income a year', value: illness.grossAnnualIncome, format: 'currency' },
        { label: 'Years of income covered', value: years, format: 'years' },
      ],
      tables: [
        {
          title: 'Cover by income',
          columns: [
            { label: 'Gross income a year' },
            { label: 'Years of income', format: 'number' },
          ],
          rows: SEVERE_ILLNESS_COVER.BANDS.map((band) => [
            band.maxIncome === Infinity
              ? `Above ${rands(band.minIncome)}`
              : band.minIncome === 0
                ? `Up to ${rands(band.maxIncome)}`
                : `Above ${rands(band.minIncome)}, up to ${rands(band.maxIncome)}`,
            band.multiple,
          ]),
        },
      ],
      notes: [
        'The same method as the Risk Planning analysis: a multiple of gross income that rises with income, because treatment choices, time off work and changes at home cost more at a higher standard of living.',
        'Severe illness cover pays a lump sum on diagnosis of a listed condition, such as cancer, a heart attack or a stroke, whether or not the client can still work.',
        'A medical scheme pays the hospital and the doctors. This cover is for what the scheme does not: co-payments, treatment outside the scheme rules, lost income and help at home.',
        'Where the benefit is an accelerator on a life policy, a claim reduces the life cover by the same amount.',
      ],
    };
  },
};
