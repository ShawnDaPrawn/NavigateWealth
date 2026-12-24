/**
 * Starting to save now against starting some years later, to the same date.
 */
import { growingAnnuityFactor } from '../../fna-calculations/retirement.ts';
import type { CalculatorDefinition, CalculatorTable } from '../types.ts';
import {
  escalationProblem,
  inflationProblem,
  isNumber,
  monthlyEffectiveRate,
  netReturnProblem,
  percentText,
  presentValue,
  rands,
  rate,
} from '../maths.ts';

export interface CostOfDelayValues {
  [key: string]: number;
  monthlyContribution: number;
  years: number;
  delayYears: number;
  annualReturn: number;
  annualFees: number;
  contributionEscalation: number;
  inflation: number;
}

export const costOfDelayCalculator: CalculatorDefinition<CostOfDelayValues> = {
  id: 'cost-of-delay',
  title: 'Cost of delay',
  area: 'retirement',
  summary: 'Compares starting to save now with starting some years later.',
  answers: 'What does it cost me to put this off for a few years?',
  needs: [
    'The monthly amount that would be saved',
    'Years until the money is needed, and how long the start is put off',
    'Return and fees',
  ],
  gives: [
    'What is saved by starting now and by starting later',
    'The cost of waiting',
    'The monthly saving that would catch up',
  ],
  fields: [
    { key: 'monthlyContribution', label: 'Saving a month', kind: 'currency' },
    { key: 'years', label: 'Years until the money is needed', kind: 'number', unit: 'years' },
    { key: 'delayYears', label: 'Years the start is put off', kind: 'number', unit: 'years' },
    { key: 'annualReturn', label: 'Return a year', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Fees a year', kind: 'percent', assumption: true },
    {
      key: 'contributionEscalation',
      label: 'Yearly increase in the saving',
      kind: 'percent',
      assumption: true,
    },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  defaults: {
    monthlyContribution: 3000,
    years: 30,
    delayYears: 5,
    annualReturn: 10,
    annualFees: 1,
    contributionEscalation: 6,
    inflation: 5,
  },
  problem(v) {
    if (!isNumber(v.monthlyContribution) || v.monthlyContribution <= 0) {
      return 'Enter the monthly saving.';
    }
    if (!isNumber(v.years) || v.years < 2 || v.years > 60) return 'Enter between 2 and 60 years.';
    if (!isNumber(v.delayYears) || v.delayYears < 1 || v.delayYears >= v.years) {
      return 'Enter a delay of at least 1 year, shorter than the years until the money is needed.';
    }
    return (
      netReturnProblem(v.annualReturn, v.annualFees) ??
      escalationProblem(v.contributionEscalation, 'a yearly increase in the saving') ??
      inflationProblem(v.inflation)
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    const delay = Math.round(v.delayYears);
    const monthly = monthlyEffectiveRate(rate(v.annualReturn) - rate(v.annualFees));
    const escalation = rate(v.contributionEscalation);
    const monthlyEscalation = monthlyEffectiveRate(escalation);
    const inflation = rate(v.inflation);
    const real = (amount: number) => presentValue(amount, inflation, years);

    // Keep the retirement planner's monthly increases, including during the
    // wait. Starting later drops the missed payments from the same schedule.
    const paymentAfter = (wait: number) => v.monthlyContribution * Math.pow(1 + escalation, wait);
    const valueAfter = (wait: number) =>
      paymentAfter(wait) * growingAnnuityFactor(monthly, monthlyEscalation, (years - wait) * 12);
    const now = valueAfter(0);
    const laterStart = paymentAfter(delay);
    const later = valueAfter(delay);
    const cost = now - later;
    const catchUp = later > 0 ? laterStart * (now / later) : 0;
    const skipped = v.monthlyContribution * growingAnnuityFactor(0, monthlyEscalation, delay * 12);

    const table: CalculatorTable = {
      title: 'The cost of each year of delay',
      columns: [
        { label: 'Start after', format: 'years' },
        { label: "Value at the end, in today's money", format: 'currency' },
        { label: 'Given up', format: 'currency' },
        { label: 'Saving a month to catch up', format: 'currency' },
      ],
      rows: [],
    };
    for (let wait = 0; wait < years && wait <= Math.max(delay, 10); wait++) {
      const value = valueAfter(wait);
      table.rows.push([wait, real(value), real(now - value), paymentAfter(wait) * (now / value)]);
    }

    return {
      headline: `Starting now builds ${rands(real(now))} in today's money over ${years} years. Starting ${delay} ${delay === 1 ? 'year' : 'years'} later builds ${rands(real(later))}: waiting costs ${rands(real(cost))}, for ${rands(skipped)} of saving skipped.`,
      figures: [
        { label: 'Cost of waiting', value: real(cost), format: 'currency', tone: 'bad' },
        { label: 'Starting now', value: real(now), format: 'currency', tone: 'ok' },
        {
          label: 'Starting later',
          value: real(later),
          format: 'currency',
          meta: `In ${delay} ${delay === 1 ? 'year' : 'years'}`,
        },
        {
          label: 'Saving a month to catch up',
          value: catchUp,
          format: 'currency',
          tone: 'warn',
          meta: `Instead of ${rands(laterStart)} a month from year ${delay + 1}`,
        },
        {
          label: 'Share of the final amount lost',
          value: (cost / now) * 100,
          format: 'percent',
        },
      ],
      tables: [table],
      notes: [
        "Values at the end are in today's money.",
        `Savings earn ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees a year. Inflation is ${percentText(v.inflation)}.`,
        `Each month the payment changes by the monthly equivalent of ${percentText(v.contributionEscalation)} a year. Starting later skips the first ${delay * 12} payments and starts with ${rands(laterStart)}.`,
        'The cost of waiting includes what the skipped payments would have earned. The skipped payments themselves are shown at their original amounts.',
      ],
    };
  },
};
