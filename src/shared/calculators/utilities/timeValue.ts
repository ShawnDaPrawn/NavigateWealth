/**
 * The time value of money: any one of the amount now, the amount later, the
 * monthly payment, the yearly rate and the term, worked out from the others.
 */
import type { CalculatorDefinition, CalculatorTable } from '../types';
import {
  durationText,
  futureValue,
  futureValueOfMonthlyPayments,
  isNumber,
  monthlyEffectiveRate,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';

export interface TimeValueValues {
  [key: string]: number | string;
  solveFor: string;
  presentValue: number;
  futureValue: number;
  payment: number;
  annualRate: number;
  years: number;
}

export type TimeValueUnknown = 'futureValue' | 'presentValue' | 'payment' | 'annualRate' | 'years';

const UNKNOWNS: TimeValueUnknown[] = [
  'futureValue',
  'presentValue',
  'payment',
  'annualRate',
  'years',
];
const MAX_YEARS = 100;

/** What `present` and a payment at the end of every month grow to. */
export function valueAfter(
  present: number,
  payment: number,
  annualRate: number,
  years: number,
): number {
  return (
    futureValue(present, annualRate, years) +
    futureValueOfMonthlyPayments(payment, monthlyEffectiveRate(annualRate), Math.round(years * 12))
  );
}

/** What one rand a month grows to: the factor a payment is multiplied by. */
function paymentFactor(annualRate: number, years: number): number {
  return futureValueOfMonthlyPayments(1, monthlyEffectiveRate(annualRate), Math.round(years * 12));
}

export type TimeValueSolution =
  { solved: number; problem?: undefined } | { solved?: undefined; problem: string };

/** The missing value, or the reason there is none. Rates are decimals. */
export function solveTimeValue(
  unknown: TimeValueUnknown,
  known: { present: number; future: number; payment: number; annualRate: number; years: number },
): TimeValueSolution {
  const { present, future, payment, annualRate, years } = known;
  switch (unknown) {
    case 'futureValue':
      return { solved: valueAfter(present, payment, annualRate, years) };
    case 'presentValue': {
      const solved =
        (future - payment * paymentFactor(annualRate, years)) / Math.pow(1 + annualRate, years);
      return solved < -0.005
        ? { problem: 'The payments alone come to more than the amount at the end.' }
        : { solved: Math.max(0, solved) };
    }
    case 'payment': {
      const factor = paymentFactor(annualRate, years);
      const solved = (future - futureValue(present, annualRate, years)) / factor;
      return solved < -0.005
        ? { problem: 'The amount now grows to more than the amount at the end with no payment.' }
        : { solved: Math.max(0, solved) };
    }
    case 'annualRate': {
      const at = (candidate: number) => valueAfter(present, payment, candidate, years);
      let low = -0.99;
      let high = 10;
      if (at(low) > future || at(high) < future) {
        return { problem: 'No yearly rate between −99% and 1,000% gives that amount at the end.' };
      }
      for (let i = 0; i < 200; i++) {
        const mid = (low + high) / 2;
        if (at(mid) < future) low = mid;
        else high = mid;
      }
      return { solved: (low + high) / 2 };
    }
    case 'years': {
      if (present >= future) {
        return { problem: 'The amount now is already as much as the amount at the end.' };
      }
      const monthly = monthlyEffectiveRate(annualRate);
      let balance = present;
      for (let month = 1; month <= MAX_YEARS * 12; month++) {
        const next = balance * (1 + monthly) + payment;
        if (next >= future - 0.005) {
          // Part of the last month, in proportion.
          const part = next > balance ? (future - balance) / (next - balance) : 1;
          return { solved: (month - 1 + Math.min(1, Math.max(0, part))) / 12 };
        }
        if (next <= balance && payment <= 0) break;
        balance = next;
      }
      return { problem: `The amount at the end is not reached within ${MAX_YEARS} years.` };
    }
  }
}

function unknownOf(v: TimeValueValues): TimeValueUnknown {
  return UNKNOWNS.find((unknown) => unknown === v.solveFor) ?? 'futureValue';
}

function solveFrom(v: TimeValueValues): TimeValueSolution {
  return solveTimeValue(unknownOf(v), {
    present: v.presentValue,
    future: v.futureValue,
    payment: v.payment,
    annualRate: rate(v.annualRate),
    years: v.years,
  });
}

const shown = (key: TimeValueUnknown) => (v: TimeValueValues) => v.solveFor !== key;

export const timeValueCalculator: CalculatorDefinition<TimeValueValues> = {
  id: 'time-value',
  title: 'Present and future value',
  area: 'utilities',
  summary: 'Solves for present value, future value, payment, rate or term.',
  answers: 'What is the missing figure: the amount, the payment, the rate or the term?',
  needs: [
    'Which figure to work out',
    'The other four: amount now, amount at the end, payment, rate and term',
  ],
  gives: [
    'The missing figure',
    'How much is paid in and how much is growth',
    'The balance year by year',
  ],
  fields: [
    {
      key: 'solveFor',
      label: 'Work out',
      kind: 'select',
      options: [
        { value: 'futureValue', label: 'The amount at the end' },
        { value: 'presentValue', label: 'The amount needed now' },
        { value: 'payment', label: 'The monthly payment' },
        { value: 'annualRate', label: 'The yearly rate' },
        { value: 'years', label: 'The term' },
      ],
    },
    { key: 'presentValue', label: 'Amount now', kind: 'currency', visible: shown('presentValue') },
    {
      key: 'futureValue',
      label: 'Amount at the end',
      kind: 'currency',
      visible: shown('futureValue'),
    },
    {
      key: 'payment',
      label: 'Paid in each month',
      kind: 'currency',
      visible: shown('payment'),
      help: 'At the end of each month. 0 for a single amount.',
    },
    {
      key: 'annualRate',
      label: 'Yearly rate',
      kind: 'percent',
      visible: shown('annualRate'),
      help: 'The effective rate for a year, after anything that comes off it.',
    },
    { key: 'years', label: 'Term', kind: 'number', unit: 'years', visible: shown('years') },
  ],
  defaults: {
    solveFor: 'futureValue',
    presentValue: 100000,
    futureValue: 1000000,
    payment: 2000,
    annualRate: 9,
    years: 15,
  },
  problem(v) {
    const unknown = UNKNOWNS.find((candidate) => candidate === v.solveFor);
    if (!unknown) return 'Choose the figure to work out.';
    if (unknown !== 'presentValue' && (!isNumber(v.presentValue) || v.presentValue < 0)) {
      return 'Enter an amount now of zero or more.';
    }
    if (unknown !== 'futureValue' && (!isNumber(v.futureValue) || v.futureValue <= 0)) {
      return 'Enter the amount at the end.';
    }
    if (unknown !== 'payment' && (!isNumber(v.payment) || v.payment < 0)) {
      return 'Enter a monthly payment of zero or more.';
    }
    if (unknown !== 'annualRate') {
      const rateProblem = percentProblem(v.annualRate, 'a yearly rate', -50, 100);
      if (rateProblem) return rateProblem;
    }
    if (unknown !== 'years' && (!isNumber(v.years) || v.years <= 0 || v.years > MAX_YEARS)) {
      return `Enter a term of up to ${MAX_YEARS} years.`;
    }
    if (unknown === 'futureValue' && v.presentValue + v.payment <= 0) {
      return 'Enter an amount now or a monthly payment.';
    }
    return solveFrom(v).problem ?? null;
  },
  compute(v) {
    const unknown = unknownOf(v);
    const solved = solveFrom(v).solved ?? 0;
    const present = unknown === 'presentValue' ? solved : v.presentValue;
    const payment = unknown === 'payment' ? solved : v.payment;
    const annual = unknown === 'annualRate' ? solved : rate(v.annualRate);
    // A solved term runs to the month in which the amount is first reached:
    // payments land at month end, so the month before falls short of it.
    const months = unknown === 'years' ? Math.ceil(solved * 12 - 1e-9) : Math.round(v.years * 12);
    const years = unknown === 'years' ? months / 12 : v.years;
    const end =
      unknown === 'futureValue'
        ? solved
        : unknown === 'years'
          ? valueAfter(present, payment, annual, years)
          : v.futureValue;
    const paidIn = present + payment * months;
    const termText = durationText(months);
    const rateText = percentText(annual * 100);

    const headlines: Record<TimeValueUnknown, string> = {
      futureValue: `${rands(present)} now and ${rands(payment)} a month grow to ${rands(end)} in ${termText} at ${rateText} a year.`,
      presentValue: `${rands(present)} is needed now to reach ${rands(end)} in ${termText} at ${rateText} a year, with ${rands(payment)} paid in each month.`,
      payment: `${rands(payment)} a month reaches ${rands(end)} in ${termText} at ${rateText} a year, starting from ${rands(present)}.`,
      annualRate: `A rate of ${rateText} a year turns ${rands(present)} now and ${rands(payment)} a month into ${rands(end)} in ${termText}.`,
      years: `${rands(present)} now and ${rands(payment)} a month reach ${rands(v.futureValue)} in ${termText} at ${rateText} a year, and stand at ${rands(end)} by then.`,
    };

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Year', format: 'number' },
        { label: 'Paid in so far', format: 'currency' },
        { label: 'Balance', format: 'currency' },
      ],
      rows: [],
    };
    const wholeYears = Math.min(Math.floor(months / 12), 60);
    for (let year = 1; year <= wholeYears; year++) {
      table.rows.push([
        year,
        present + payment * 12 * year,
        valueAfter(present, payment, annual, year),
      ]);
    }

    return {
      headline: headlines[unknown],
      figures: [
        unknown === 'annualRate'
          ? {
              label: 'Yearly rate',
              value: annual * 100,
              format: 'percent',
              tone: 'ok',
              meta: `${percentText(annual * 100)} to two decimals`,
            }
          : unknown === 'years'
            ? { label: 'Term', value: months, format: 'months', tone: 'ok' }
            : {
                label:
                  unknown === 'futureValue'
                    ? 'Amount at the end'
                    : unknown === 'presentValue'
                      ? 'Amount needed now'
                      : 'Monthly payment',
                value: solved,
                format: 'currency',
                tone: 'ok',
              },
        { label: 'Paid in over the term', value: paidIn, format: 'currency' },
        { label: 'Growth', value: end - paidIn, format: 'currency' },
        ...(unknown === 'futureValue'
          ? []
          : [{ label: 'Amount at the end', value: end, format: 'currency' as const }]),
      ],
      tables: wholeYears > 0 ? [table] : [],
      notes: [
        'The rate is the effective rate for a year, converted to its monthly equivalent. Payments are made at the end of each month, and the amount now is invested on day one.',
        "Amounts are in the money of the day. To work in today's money, enter a rate after inflation.",
        ...(unknown === 'years'
          ? [
              'The term is counted in whole months, to the month in which the amount at the end is first reached.',
            ]
          : []),
      ],
    };
  },
};
