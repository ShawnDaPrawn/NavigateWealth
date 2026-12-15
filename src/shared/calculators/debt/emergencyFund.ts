/**
 * An emergency fund: the target, what is still short, and how long the
 * monthly saving takes to close the gap.
 */
import { figureValue, type CalculatorDefinition } from '../types.ts';
import { durationText, isNumber, percentProblem, percentText, rands, rate } from '../maths.ts';

export interface EmergencyFundValues {
  [key: string]: number;
  monthlyExpenses: number;
  monthsOfCover: number;
  saved: number;
  monthlySaving: number;
  interestRate: number;
}

const LIMIT_MONTHS = 1200;

/** Months of saving until `target` is reached, or null when it never is. */
export function monthsToReach(
  target: number,
  saved: number,
  monthlySaving: number,
  annualRate: number,
): number | null {
  if (saved >= target) return 0;
  const monthly = annualRate / 12;
  let balance = saved;
  for (let month = 1; month <= LIMIT_MONTHS; month++) {
    balance = balance * (1 + monthly) + monthlySaving;
    if (balance >= target - 0.005) return month;
  }
  return null;
}

export const emergencyFundCalculator: CalculatorDefinition<EmergencyFundValues> = {
  id: 'emergency-fund',
  title: 'Emergency fund',
  area: 'debt',
  summary: 'Sets an emergency fund target from monthly expenses and how long to build it.',
  answers: 'How much should I keep aside, and how long will it take to build?',
  needs: [
    'Essential expenses a month',
    'Months of expenses to keep',
    'What is already set aside and the monthly saving',
  ],
  gives: [
    'The target and what is still short',
    'How long the saving takes to reach it',
    'The same for three, six, nine and twelve months of cover',
  ],
  fields: [
    {
      key: 'monthlyExpenses',
      label: 'Essential expenses a month',
      kind: 'currency',
      help: 'What must be paid whatever happens: housing, food, transport, insurance and debt.',
    },
    { key: 'monthsOfCover', label: 'Months of expenses to keep', kind: 'number', unit: 'months' },
    { key: 'saved', label: 'Already set aside', kind: 'currency' },
    { key: 'monthlySaving', label: 'Saved each month', kind: 'currency' },
    {
      key: 'interestRate',
      label: 'Interest on the savings',
      kind: 'percent',
      assumption: true,
    },
  ],
  handOffs: [
    {
      to: 'savings-goal',
      label: 'Plan the saving that reaches this target by a set date',
      carry: (v, result) => {
        const target = figureValue(result, 'Target');
        return target && target > v.saved ? { goalToday: target, alreadySaved: v.saved } : null;
      },
    },
  ],
  defaults: {
    monthlyExpenses: 30000,
    monthsOfCover: 6,
    saved: 40000,
    monthlySaving: 3000,
    interestRate: 7,
  },
  problem(v) {
    if (!isNumber(v.monthlyExpenses) || v.monthlyExpenses <= 0) {
      return 'Enter the essential expenses a month.';
    }
    if (!isNumber(v.monthsOfCover) || v.monthsOfCover < 1 || v.monthsOfCover > 36) {
      return 'Enter between 1 and 36 months of expenses.';
    }
    if (!isNumber(v.saved) || v.saved < 0 || !isNumber(v.monthlySaving) || v.monthlySaving < 0) {
      return 'Enter amounts of zero or more.';
    }
    return percentProblem(v.interestRate, 'an interest rate', 0, 30);
  },
  compute(v) {
    const annual = rate(v.interestRate);
    // Whole months, so the target and the words describe the same cover.
    const cover = Math.round(v.monthsOfCover);
    const target = v.monthlyExpenses * cover;
    const gap = Math.max(0, target - v.saved);
    const months = monthsToReach(target, v.saved, v.monthlySaving, annual);
    const coveredNow = v.saved / v.monthlyExpenses;

    const timeText = (reached: number | null) =>
      reached === null ? 'Not reached' : reached === 0 ? 'Reached' : durationText(reached);

    return {
      headline:
        gap <= 0
          ? `The ${rands(v.saved)} set aside already covers ${durationText(cover)} of expenses, a target of ${rands(target)}.`
          : months === null
            ? v.monthlySaving > 0
              ? `The target is ${rands(target)} and ${rands(gap)} is still short. Saving ${rands(v.monthlySaving)} a month does not reach it within 100 years.`
              : `The target is ${rands(target)} and ${rands(gap)} is still short. Without a monthly saving it is not reached.`
            : `The target is ${rands(target)} and ${rands(gap)} is still short. Saving ${rands(v.monthlySaving)} a month reaches it in ${durationText(months)}.`,
      figures: [
        { label: 'Target', value: target, format: 'currency' },
        {
          label: 'Still short',
          value: gap,
          format: 'currency',
          tone: gap > 0 ? 'warn' : 'ok',
        },
        ...(months !== null && months > 0
          ? [{ label: 'Time to reach it', value: months, format: 'months' as const }]
          : []),
        {
          label: 'What is set aside covers',
          value: Math.floor(coveredNow),
          format: 'months',
          meta: `${coveredNow.toFixed(1)} months of expenses`,
        },
      ],
      tables: [
        {
          title: 'Other targets',
          columns: [
            { label: 'Months of expenses' },
            { label: 'Target', format: 'currency' },
            { label: 'Still short', format: 'currency' },
            { label: 'Time to reach it' },
          ],
          rows: [3, 6, 9, 12].map((cover) => {
            const coverTarget = v.monthlyExpenses * cover;
            return [
              `${durationText(cover)}`,
              coverTarget,
              Math.max(0, coverTarget - v.saved),
              timeText(monthsToReach(coverTarget, v.saved, v.monthlySaving, annual)),
            ];
          }),
        },
      ],
      notes: [
        `The savings earn ${percentText(v.interestRate)} a year, added monthly, and the saving is made at the end of each month.`,
        'Three months of expenses suits a household with two steady incomes. Six or more suits a single income, commission or self-employment, where income can stop without notice.',
        'An emergency fund is kept where it can be reached within a day or two without loss: a savings or money market account, not an investment that can fall in value.',
        "The target is in today's money. As expenses rise, so does the amount to keep.",
      ],
    };
  },
};
