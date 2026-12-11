/**
 * A plan for paying off up to four debts: the minimum on each, and everything
 * else at one debt at a time.
 */
import type { CalculatorDefinition, CalculatorField } from '../types';
import { durationText, isNumber, percentProblem, percentText, rands, rate } from '../maths';

export interface DebtPayoffValues {
  [key: string]: number | string;
  method: string;
  extraMonthly: number;
  balance1: number;
  rate1: number;
  payment1: number;
  balance2: number;
  rate2: number;
  payment2: number;
  balance3: number;
  rate3: number;
  payment3: number;
  balance4: number;
  rate4: number;
  payment4: number;
}

export interface Debt {
  name: string;
  balance: number;
  /** Yearly interest rate as a decimal. */
  rate: number;
  payment: number;
}

export interface DebtOutcome {
  name: string;
  /** Month in which it is cleared, or null when it never is. */
  clearedIn: number | null;
  interest: number;
}

export interface PayoffPlan {
  /** Months until every debt is cleared, or null when one never is. */
  months: number | null;
  interest: number;
  debts: DebtOutcome[];
}

export type PayoffOrder = 'avalanche' | 'snowball' | 'none';

const LIMIT_MONTHS = 1200;
const SLOTS = [1, 2, 3, 4] as const;

/**
 * Runs the debts down month by month. Each gets its minimum; with an order,
 * the extra and every minimum freed by a cleared debt go to the debt at the
 * front of that order. With `none` each debt is paid its own minimum only.
 */
export function payOffDebts(debts: Debt[], extraMonthly: number, order: PayoffOrder): PayoffPlan {
  const balances = debts.map((debt) => debt.balance);
  const interest = debts.map(() => 0);
  const clearedIn: Array<number | null> = debts.map((debt) => (debt.balance <= 0 ? 0 : null));
  const budget = debts.reduce((sum, debt) => sum + debt.payment, 0) + extraMonthly;
  const rank = debts
    .map((_, index) => index)
    .sort((a, b) =>
      order === 'snowball'
        ? debts[a].balance - debts[b].balance || debts[b].rate - debts[a].rate
        : debts[b].rate - debts[a].rate || debts[a].balance - debts[b].balance,
    );

  let month = 0;
  while (balances.some((balance) => balance > 0.005) && month < LIMIT_MONTHS) {
    month++;
    let spare = order === 'none' ? 0 : budget;
    debts.forEach((debt, index) => {
      if (balances[index] <= 0.005) return;
      const charged = (balances[index] * debt.rate) / 12;
      interest[index] += charged;
      balances[index] += charged;
      const paid = Math.min(debt.payment, balances[index]);
      balances[index] -= paid;
      spare -= paid;
    });
    if (order !== 'none') {
      for (const index of rank) {
        if (spare <= 0.005) break;
        if (balances[index] <= 0.005) continue;
        const paid = Math.min(spare, balances[index]);
        balances[index] -= paid;
        spare -= paid;
      }
    }
    balances.forEach((balance, index) => {
      if (balance <= 0.005 && clearedIn[index] === null) clearedIn[index] = month;
    });
  }

  const done = balances.every((balance) => balance <= 0.005);
  return {
    months: done ? month : null,
    interest: interest.reduce((sum, value) => sum + value, 0),
    debts: debts.map((debt, index) => ({
      name: debt.name,
      clearedIn: clearedIn[index],
      interest: interest[index],
    })),
  };
}

function debtsFrom(v: DebtPayoffValues): Debt[] {
  return SLOTS.map((slot) => ({
    name: `Debt ${slot}`,
    balance: v[`balance${slot}`],
    rate: rate(v[`rate${slot}`]),
    payment: v[`payment${slot}`],
  })).filter((debt) => debt.balance > 0);
}

const debtFields: Array<CalculatorField<DebtPayoffValues>> = SLOTS.flatMap((slot) => {
  const group = `Debt ${slot}`;
  const used = (v: DebtPayoffValues) => v[`balance${slot}`] > 0;
  return [
    {
      key: `balance${slot}`,
      label: 'Owed',
      kind: 'currency' as const,
      group,
      help: slot > 1 ? '0 where there is no such debt.' : undefined,
    },
    { key: `rate${slot}`, label: 'Interest rate', kind: 'percent' as const, group, visible: used },
    {
      key: `payment${slot}`,
      label: 'Minimum payment a month',
      kind: 'currency' as const,
      group,
      visible: used,
    },
  ];
});

export const debtPayoffCalculator: CalculatorDefinition<DebtPayoffValues> = {
  id: 'debt-payoff',
  title: 'Debt payoff plan',
  area: 'debt',
  summary: 'Orders debts for repayment and shows when each is cleared.',
  answers: 'Which debt do I pay first, and when will I be free of them?',
  needs: [
    'Up to four debts: what is owed, the rate and the minimum payment',
    'Anything extra available each month',
    'Which debt to attack first',
  ],
  gives: [
    'When every debt is cleared',
    'The interest paid, against paying the minimums only',
    'The order, and the month each debt is cleared',
  ],
  fields: [
    {
      key: 'method',
      label: 'Pay off first',
      kind: 'select',
      options: [
        { value: 'avalanche', label: 'The highest interest rate' },
        { value: 'snowball', label: 'The smallest balance' },
      ],
    },
    {
      key: 'extraMonthly',
      label: 'Extra each month, on top of the minimums',
      kind: 'currency',
    },
    ...debtFields,
  ],
  defaults: {
    method: 'avalanche',
    extraMonthly: 2000,
    balance1: 12000,
    rate1: 18,
    payment1: 600,
    balance2: 45000,
    rate2: 24,
    payment2: 1500,
    balance3: 120000,
    rate3: 17,
    payment3: 3200,
    balance4: 0,
    rate4: 0,
    payment4: 0,
  },
  problem(v) {
    if (v.method !== 'avalanche' && v.method !== 'snowball')
      return 'Choose which debt to pay first.';
    if (!isNumber(v.extraMonthly) || v.extraMonthly < 0) {
      return 'Enter an extra amount of zero or more.';
    }
    let any = false;
    for (const slot of SLOTS) {
      const balance = v[`balance${slot}`];
      const percent = v[`rate${slot}`];
      const payment = v[`payment${slot}`];
      if (!isNumber(balance) || balance < 0) return `Enter what is owed on debt ${slot}, or 0.`;
      if (balance === 0) continue;
      any = true;
      if (!isNumber(percent)) return `Enter the interest rate on debt ${slot}.`;
      const rateProblem = percentProblem(percent, `an interest rate on debt ${slot}`, 0, 60);
      if (rateProblem) return rateProblem;
      if (!isNumber(payment) || payment <= 0) return `Enter the minimum payment on debt ${slot}.`;
      if (payment <= (balance * rate(percent)) / 12) {
        return `The minimum payment on debt ${slot} does not cover its interest of ${rands((balance * rate(percent)) / 12)} a month, so it would never be paid off.`;
      }
      // Each debt gets at least its own minimum in every plan, so if the
      // minimum clears it within the limit, every plan does.
      const alone = payOffDebts(
        [{ name: `Debt ${slot}`, balance, rate: rate(percent), payment }],
        0,
        'none',
      );
      if (alone.months === null) {
        return `At its minimum payment, debt ${slot} would take more than 100 years to pay off. Enter a larger minimum payment.`;
      }
    }
    return any ? null : 'Enter at least one debt.';
  },
  compute(v) {
    const debts = debtsFrom(v);
    const method: PayoffOrder = v.method === 'snowball' ? 'snowball' : 'avalanche';
    const other: PayoffOrder = method === 'snowball' ? 'avalanche' : 'snowball';
    const plan = payOffDebts(debts, v.extraMonthly, method);
    const alternative = payOffDebts(debts, v.extraMonthly, other);
    const minimums = payOffDebts(debts, 0, 'none');
    const owed = debts.reduce((sum, debt) => sum + debt.balance, 0);
    const budget = debts.reduce((sum, debt) => sum + debt.payment, 0) + v.extraMonthly;
    const months = plan.months ?? LIMIT_MONTHS;
    const saved = minimums.interest - plan.interest;
    const sooner = (minimums.months ?? LIMIT_MONTHS) - months;
    const methodName = method === 'avalanche' ? 'highest rate first' : 'smallest balance first';
    const otherName = other === 'avalanche' ? 'highest rate first' : 'smallest balance first';
    const order = [...plan.debts].sort(
      (a, b) => (a.clearedIn ?? LIMIT_MONTHS) - (b.clearedIn ?? LIMIT_MONTHS),
    );

    return {
      headline: `Paying ${rands(budget)} a month, ${methodName}, clears ${rands(owed)} of debt in ${durationText(months)} at a cost of ${rands(plan.interest)} in interest${saved > 0.5 ? `: ${rands(saved)} less than paying the minimums only, and ${durationText(sooner)} sooner` : ''}.`,
      figures: [
        { label: 'Free of debt in', value: months, format: 'months', tone: 'ok' },
        { label: 'Interest paid', value: plan.interest, format: 'currency' },
        {
          label: 'Interest saved against minimums only',
          value: saved,
          format: 'currency',
          tone: 'ok',
          meta: `Minimums only take ${durationText(minimums.months ?? LIMIT_MONTHS)}`,
        },
        { label: 'Paid each month', value: budget, format: 'currency' },
        {
          label: 'Interest in the other order',
          value: alternative.interest,
          format: 'currency',
          meta: `${otherName === 'highest rate first' ? 'Highest rate first' : 'Smallest balance first'}, done in ${durationText(alternative.months ?? LIMIT_MONTHS)}`,
        },
      ],
      tables: [
        {
          title: 'The order the debts are cleared',
          columns: [
            { label: 'Debt' },
            { label: 'Owed', format: 'currency' },
            { label: 'Rate' },
            { label: 'Cleared in' },
            { label: 'Interest paid', format: 'currency' },
          ],
          rows: order.map((outcome) => {
            const debt = debts.find((candidate) => candidate.name === outcome.name);
            return [
              outcome.name,
              debt?.balance ?? 0,
              percentText((debt?.rate ?? 0) * 100),
              outcome.clearedIn === null ? 'Not cleared' : durationText(outcome.clearedIn),
              outcome.interest,
            ];
          }),
        },
        {
          title: 'Three ways to pay',
          columns: [
            { label: 'Approach' },
            { label: 'Free of debt in' },
            { label: 'Interest paid', format: 'currency' },
          ],
          rows: [
            ['Minimums only', durationText(minimums.months ?? LIMIT_MONTHS), minimums.interest],
            [
              'Highest rate first',
              durationText(
                (method === 'avalanche' ? plan.months : alternative.months) ?? LIMIT_MONTHS,
              ),
              method === 'avalanche' ? plan.interest : alternative.interest,
            ],
            [
              'Smallest balance first',
              durationText(
                (method === 'snowball' ? plan.months : alternative.months) ?? LIMIT_MONTHS,
              ),
              method === 'snowball' ? plan.interest : alternative.interest,
            ],
          ],
        },
      ],
      notes: [
        `The same ${rands(budget)} is paid every month until the last debt is gone: the minimums and the extra. When a debt is cleared, what it was costing moves to the next one in line.`,
        'Highest rate first costs the least interest. Smallest balance first clears a debt sooner, which some people find easier to keep up, and usually costs a little more.',
        'Interest is charged monthly at a fixed rate and payments are made at the end of the month. Monthly fees and credit insurance on the accounts are not included.',
        'Minimums only means each debt keeps its own minimum payment until it is cleared, and nothing moves across.',
      ],
    };
  },
};
