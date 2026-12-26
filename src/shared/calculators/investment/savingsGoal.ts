import { figureValue, type CalculatorDefinition } from '../types.ts';
import {
  durationText,
  escalationProblem,
  futureValue,
  futureValueOfMonthlyPayments,
  inflationProblem,
  isNumber,
  monthlyEffectiveRate,
  netReturnProblem,
  percentText,
  rands,
  rate,
} from '../maths.ts';

export interface SavingsGoalValues {
  [key: string]: number;
  goalToday: number;
  years: number;
  alreadySaved: number;
  contributionEscalation: number;
  annualReturn: number;
  annualFees: number;
  inflation: number;
}

/** The monthly saving that reaches a goal priced in today's money. */
export const savingsGoalCalculator: CalculatorDefinition<SavingsGoalValues> = {
  id: 'savings-goal',
  title: 'Savings goal',
  area: 'investment',
  summary: 'Works out the monthly saving needed to reach a goal by a set date.',
  answers: 'How much must I save each month to reach this goal?',
  needs: ["What the goal costs in today's money", 'Years until it is needed', 'Savings so far'],
  gives: [
    'Monthly saving needed',
    'What the goal will cost by then',
    'How far existing savings go',
  ],
  fields: [
    {
      key: 'goalToday',
      label: 'Cost of the goal today',
      kind: 'currency',
      help: 'Inflation is added to reach the cost on the date it is needed.',
    },
    { key: 'years', label: 'Needed in', kind: 'number', unit: 'years' },
    { key: 'alreadySaved', label: 'Already saved for it', kind: 'currency' },
    {
      key: 'contributionEscalation',
      label: 'Yearly contribution increase',
      kind: 'percent',
      assumption: true,
    },
    { key: 'annualReturn', label: 'Return before fees', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Total yearly fees', kind: 'percent', assumption: true },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  handOffs: [
    {
      to: 'tfsa',
      label: 'See this saving in a tax-free savings account',
      carry: (v, result) => {
        const monthly = figureValue(result, 'Monthly saving needed');
        return monthly && monthly > 0
          ? {
              monthlyContribution: Math.round(monthly),
              contributionEscalation: v.contributionEscalation,
              years: v.years,
              annualReturn: v.annualReturn,
              annualFees: v.annualFees,
              inflation: v.inflation,
            }
          : null;
      },
    },
    {
      to: 'savings-growth',
      label: 'Project this saving year by year',
      carry: (v, result) => {
        const monthlyContribution = figureValue(result, 'Monthly saving needed');
        return monthlyContribution === undefined
          ? null
          : {
              lumpSum: v.alreadySaved,
              monthlyContribution,
              years: v.years,
              contributionEscalation: v.contributionEscalation,
              annualReturn: v.annualReturn,
              annualFees: v.annualFees,
              inflation: v.inflation,
            };
      },
    },
  ],
  defaults: {
    goalToday: 500000,
    years: 10,
    alreadySaved: 50000,
    contributionEscalation: 6,
    annualReturn: 10,
    annualFees: 1.5,
    inflation: 5,
  },
  problem(v) {
    if (!isNumber(v.goalToday) || v.goalToday <= 0) return 'Enter what the goal costs today.';
    if (!isNumber(v.years) || v.years < 1 || v.years > 60) {
      return 'Enter a number of years between 1 and 60.';
    }
    return (
      netReturnProblem(v.annualReturn, v.annualFees) ??
      escalationProblem(v.contributionEscalation, 'a yearly contribution increase') ??
      inflationProblem(v.inflation)
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    const months = years * 12;
    const netReturn = rate(v.annualReturn) - rate(v.annualFees);
    const monthly = monthlyEffectiveRate(netReturn);

    const goalThen = futureValue(v.goalToday, rate(v.inflation), years);
    const fromSavings = futureValue(Math.max(0, v.alreadySaved), netReturn, years);
    const gap = Math.max(0, goalThen - fromSavings);
    // The future value is proportional to the payment, so one unit gives the factor.
    const factor = futureValueOfMonthlyPayments(1, monthly, months, rate(v.contributionEscalation));
    const needed = factor > 0 ? gap / factor : 0;
    const covered = goalThen > 0 ? Math.min(1, fromSavings / goalThen) : 1;

    return {
      headline:
        gap <= 0
          ? `Existing savings are projected to cover the goal of ${rands(goalThen)} in ${durationText(years * 12)}. No further saving is needed.`
          : `Saving ${rands(needed)} a month, increasing each year, reaches the goal of ${rands(goalThen)} in ${durationText(years * 12)}.`,
      figures: [
        {
          label: 'Monthly saving needed',
          value: needed,
          format: 'currency',
          meta: 'Starting amount',
          tone: gap <= 0 ? 'ok' : 'neutral',
        },
        {
          label: 'Cost of the goal then',
          value: goalThen,
          format: 'currency',
          meta: `In ${durationText(years * 12)}`,
        },
        {
          label: 'From existing savings',
          value: fromSavings,
          format: 'currency',
          meta: `${Math.round(covered * 100)}% of the goal`,
        },
        { label: 'Still to fund', value: gap, format: 'currency', tone: gap > 0 ? 'warn' : 'ok' },
      ],
      tables: [],
      notes: [
        `The goal's cost rises with inflation of ${percentText(v.inflation)} a year.`,
        `Return of ${percentText(v.annualReturn)} a year less fees of ${percentText(v.annualFees)}, compounded monthly.`,
        `The monthly saving is paid at the end of each month and increases by ${percentText(v.contributionEscalation)} once a year.`,
        'Returns are not guaranteed. Tax on investment returns is not deducted.',
      ],
    };
  },
};
