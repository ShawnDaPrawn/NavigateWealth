/**
 * A tax-free savings account projected against its yearly and lifetime
 * contribution limits.
 */
import { TAX_YEAR } from '../../tax/taxYear.ts';
import type { CalculatorDefinition, CalculatorTable } from '../types.ts';
import {
  durationText,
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

export interface TaxFreeSavingsValues {
  [key: string]: number;
  currentValue: number;
  contributedToDate: number;
  contributedThisYear: number;
  monthlyContribution: number;
  contributionEscalation: number;
  years: number;
  annualReturn: number;
  annualFees: number;
  inflation: number;
}

const T = TAX_YEAR.taxFreeSavings;

export const taxFreeSavingsCalculator: CalculatorDefinition<TaxFreeSavingsValues> = {
  id: 'tfsa',
  title: 'Tax-free savings',
  area: 'investment',
  summary: 'Projects a tax-free savings account and tracks the annual and lifetime limits.',
  answers: 'How much can I still put in, and what will it be worth?',
  needs: [
    'What the account is worth and what has been paid in so far',
    'What has been paid in this tax year',
    'The monthly contribution planned',
  ],
  gives: [
    'Room left this tax year and in a lifetime',
    'When the lifetime limit is reached',
    'Value at the end of the term',
    'Any penalty for paying in too much',
  ],
  fields: [
    { key: 'currentValue', label: 'Value of the account now', kind: 'currency' },
    {
      key: 'contributedToDate',
      label: 'Paid in so far, all years',
      kind: 'currency',
      help: 'Contributions only, not growth. Money taken out does not give the room back.',
    },
    {
      key: 'contributedThisYear',
      label: 'Of which this tax year',
      kind: 'currency',
    },
    { key: 'monthlyContribution', label: 'Monthly contribution planned', kind: 'currency' },
    {
      key: 'contributionEscalation',
      label: 'Yearly contribution increase',
      kind: 'percent',
      assumption: true,
    },
    { key: 'years', label: 'Term', kind: 'number', unit: 'years' },
    { key: 'annualReturn', label: 'Return before fees', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Total yearly fees', kind: 'percent', assumption: true },
    { key: 'inflation', label: 'Inflation', kind: 'percent', assumption: true },
  ],
  handOffs: [
    {
      to: 'wrapper-comparison',
      label: 'Compare this with the other investment wrappers',
      carry: (v) =>
        v.monthlyContribution > 0
          ? {
              monthlyContribution: v.monthlyContribution,
              contributionEscalation: v.contributionEscalation ?? 0,
              contributedToDate: v.contributedToDate,
              contributedThisYear: v.contributedThisYear,
              years: v.years,
              annualReturn: v.annualReturn,
              annualFees: v.annualFees,
            }
          : null,
    },
  ],
  defaults: {
    currentValue: 120000,
    contributedToDate: 100000,
    contributedThisYear: 0,
    monthlyContribution: 3800,
    contributionEscalation: 0,
    years: 20,
    annualReturn: 10,
    annualFees: 1,
    inflation: 5,
  },
  problem(v) {
    const amounts = [
      v.currentValue,
      v.contributedToDate,
      v.contributedThisYear,
      v.monthlyContribution,
    ];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (v.contributedThisYear > v.contributedToDate) {
      return 'What was paid in this tax year cannot be more than what was paid in over all years.';
    }
    if (!isNumber(v.years) || v.years < 1 || v.years > 60) return 'Enter between 1 and 60 years.';
    return (
      netReturnProblem(v.annualReturn, v.annualFees) ??
      escalationProblem(v.contributionEscalation ?? 0, 'a yearly contribution increase') ??
      inflationProblem(v.inflation)
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    const monthly = monthlyEffectiveRate(rate(v.annualReturn - v.annualFees));
    const planned = v.monthlyContribution * 12;
    const lifetimeRoom = Math.max(0, T.lifetimeLimit - v.contributedToDate);
    // The lifetime limit can leave less room than the year's own.
    const roomThisYear = Math.min(Math.max(0, T.annualLimit - v.contributedThisYear), lifetimeRoom);
    // A full year of the plan against the yearly limit. How much of the plan
    // still falls in this tax year depends on the months left, which are not known here.
    const paidOverLimit = Math.max(0, v.contributedThisYear - T.annualLimit);
    const overFullYear = Math.max(0, planned - T.annualLimit);
    const monthsOfRoom =
      v.monthlyContribution > 0 ? Math.floor(roomThisYear / v.monthlyContribution) : 0;
    const runsOutThisYear = overFullYear === 0 && planned > roomThisYear && roomThisYear > 0;
    const term = durationText(years * 12);
    const overLifetime = Math.max(0, v.contributedToDate - T.lifetimeLimit);

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Year', format: 'number' },
        { label: 'Paid in', format: 'currency' },
        { label: 'Paid in, all years', format: 'currency' },
        { label: 'Value at the end of the year', format: 'currency' },
      ],
      rows: [],
    };
    const escalation = rate(v.contributionEscalation ?? 0);
    let contribution = v.monthlyContribution;
    let value = v.currentValue;
    let contributed = v.contributedToDate;
    let limitReachedIn: number | null = contributed >= T.lifetimeLimit ? 0 : null;
    for (let year = 1; year <= years; year++) {
      const yearRoom = year === 1 ? roomThisYear : T.annualLimit;
      const paid = Math.max(
        0,
        Math.min(contribution * 12, yearRoom, T.lifetimeLimit - contributed),
      );
      // Month by month: the planned amount at each month's end until the room
      // runs out, then what is left of it, then nothing.
      let room = paid;
      for (let month = 0; month < 12; month++) {
        const payment = Math.min(contribution, room);
        value = value * (1 + monthly) + payment;
        room -= payment;
      }
      contributed += paid;
      contribution *= 1 + escalation;
      if (limitReachedIn === null && contributed >= T.lifetimeLimit - 0.005) limitReachedIn = year;
      table.rows.push([year, paid, contributed, value]);
    }
    const realValue = presentValue(value, rate(v.inflation), years);
    const growth = value - v.currentValue - (contributed - v.contributedToDate);

    const notes = [
      `Limits for the ${TAX_YEAR.label} tax year: ${rands(T.annualLimit)} a year and ${rands(T.lifetimeLimit)} in a lifetime, across all of a person's tax-free accounts. The projection pays in the planned amount up to both limits and nothing above them.`,
      `Interest, dividends and capital gains in the account are free of tax. Anything paid in above a limit is taxed at ${percentText(T.excessPenaltyRate * 100)} of the excess.`,
      'Unused room in a year is lost: it does not carry forward. A withdrawal does not give the room back.',
      `The account earns ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees a year, with inflation at ${percentText(v.inflation)}.`,
    ];
    if (escalation !== 0) {
      notes.push(
        `The planned monthly contribution changes by ${percentText(v.contributionEscalation)} each year. Payments stop at the annual and lifetime limits.`,
      );
    }
    const excessWarning = `${rands(paidOverLimit)} already paid above this year's limit. Potential penalty of ${rands(paidOverLimit * T.excessPenaltyRate)}.`;
    if (paidOverLimit > 0) notes.push(excessWarning);
    if (overFullYear > 0) {
      notes.push(
        `At ${rands(v.monthlyContribution)} a month, a full tax year's contributions are ${rands(overFullYear)} more than the yearly limit, a penalty of ${rands(overFullYear * T.excessPenaltyRate)}. ${rands(T.annualLimit / 12)} a month uses a full year's limit.`,
      );
    } else if (runsOutThisYear) {
      notes.push(
        `${rands(roomThisYear)} of room is left this tax year: ${durationText(monthsOfRoom)} at ${rands(v.monthlyContribution)} a month. Anything paid in above it before the tax year ends is taxed at ${percentText(T.excessPenaltyRate * 100)}.`,
      );
    }
    if (overLifetime > 0) {
      notes.push(
        `${rands(overLifetime)} more than the lifetime limit has already been paid in. Nothing more can be added.`,
      );
    }

    return {
      headline:
        limitReachedIn !== null && limitReachedIn > 0
          ? `The account grows to ${rands(value)} in ${term}, ${rands(realValue)} in today's money. The lifetime limit of ${rands(T.lifetimeLimit)} is reached in year ${limitReachedIn}, after which it grows without new money.`
          : `The account grows to ${rands(value)} in ${term}, ${rands(realValue)} in today's money.`,
      // Labels stay the same whatever the term, so saved scenarios line up.
      figures: [
        { label: 'Value at the end', value, format: 'currency', tone: 'ok', meta: `In ${term}` },
        { label: "In today's money", value: realValue, format: 'currency' },
        {
          label: 'Room left this tax year',
          value: roomThisYear,
          format: 'currency',
          tone: paidOverLimit > 0 || overFullYear > 0 || runsOutThisYear ? 'warn' : 'neutral',
          meta:
            paidOverLimit > 0
              ? excessWarning
              : overFullYear > 0
                ? `A full year of the plan is ${rands(overFullYear)} over the limit`
                : runsOutThisYear
                  ? `Used up in ${durationText(monthsOfRoom)} at this saving`
                  : `${rands(roomThisYear / 12)} a month over a full year`,
        },
        { label: 'Room left in a lifetime', value: lifetimeRoom, format: 'currency' },
        ...(limitReachedIn !== null && limitReachedIn > 0
          ? [
              {
                label: 'Lifetime limit reached in year',
                value: limitReachedIn,
                format: 'number' as const,
              },
            ]
          : []),
        { label: 'Tax-free growth over the term', value: growth, format: 'currency' },
      ],
      tables: [table],
      notes,
    };
  },
};
