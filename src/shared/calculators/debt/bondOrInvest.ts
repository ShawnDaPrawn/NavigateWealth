/**
 * An extra amount each month: into the home loan, or into an investment?
 * Both are followed to the day the loan would have ended on its own.
 */
import type { CalculatorDefinition, CalculatorTable } from '../types';
import {
  durationText,
  isNumber,
  loanInstalment,
  monthlyEffectiveRate,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';

export interface BondOrInvestValues {
  [key: string]: number;
  loanBalance: number;
  interestRate: number;
  yearsLeft: number;
  extraMonthly: number;
  investmentReturn: number;
}

export interface BondOrInvestYear {
  year: number;
  /** Paying the extra into the loan: what is still owed, and what is invested once it is clear. */
  bondOwed: number;
  bondInvested: number;
  /** Investing the extra: what is still owed, and the investment. */
  investOwed: number;
  investInvested: number;
}

export interface BondOrInvestResult {
  instalment: number;
  /** Months until the loan is clear when the extra goes into it. */
  clearedIn: number;
  interestSaved: number;
  years: BondOrInvestYear[];
  /** Investment at the end, when the extra went into the loan first. */
  bondFirst: number;
  /** Investment at the end, when the extra was invested from the start. */
  investFirst: number;
}

export function compareBondOrInvest(v: BondOrInvestValues): BondOrInvestResult {
  const months = Math.round(v.yearsLeft * 12);
  const loanMonthly = rate(v.interestRate) / 12;
  const investMonthly = monthlyEffectiveRate(rate(v.investmentReturn));
  const instalment = loanInstalment(v.loanBalance, rate(v.interestRate), months);
  const budget = instalment + v.extraMonthly;

  let bondOwed = v.loanBalance;
  let bondInvested = 0;
  let bondInterest = 0;
  let clearedIn = months;
  let investOwed = v.loanBalance;
  let investInvested = 0;
  let investInterest = 0;
  const years: BondOrInvestYear[] = [];

  for (let month = 1; month <= months; month++) {
    // The extra goes into the loan; once it is clear, the whole budget is invested.
    const interestA = bondOwed * loanMonthly;
    bondInterest += interestA;
    const paidA = Math.min(budget, bondOwed + interestA);
    bondOwed = bondOwed + interestA - paidA;
    if (bondOwed <= 0.005 && clearedIn === months) clearedIn = month;
    bondInvested = bondInvested * (1 + investMonthly) + (budget - paidA);

    // The loan runs its course and the extra is invested.
    const interestB = investOwed * loanMonthly;
    investInterest += interestB;
    const paidB = Math.min(instalment, investOwed + interestB);
    investOwed = investOwed + interestB - paidB;
    investInvested = investInvested * (1 + investMonthly) + (budget - paidB);

    if (month % 12 === 0 || month === months) {
      years.push({
        year: Math.ceil(month / 12),
        bondOwed: Math.max(0, bondOwed),
        bondInvested,
        investOwed: Math.max(0, investOwed),
        investInvested,
      });
    }
  }

  return {
    instalment,
    clearedIn,
    interestSaved: investInterest - bondInterest,
    years,
    bondFirst: bondInvested,
    investFirst: investInvested,
  };
}

export const bondOrInvestCalculator: CalculatorDefinition<BondOrInvestValues> = {
  id: 'bond-or-invest',
  title: 'Pay the bond or invest',
  area: 'debt',
  summary: 'Compares paying extra into a home loan with investing the same amount.',
  answers: 'Should my spare money go into the bond or into an investment?',
  needs: [
    'What is owed on the home loan, its rate and the years left',
    'The extra amount available each month',
    'The return expected on an investment, after fees and tax',
  ],
  gives: [
    'What each choice is worth when the loan would have ended',
    'How much sooner the loan is paid off, and the interest saved',
    'Both paths year by year',
  ],
  fields: [
    { key: 'loanBalance', label: 'Owed on the home loan', kind: 'currency' },
    { key: 'interestRate', label: 'Interest rate on the loan', kind: 'percent' },
    { key: 'yearsLeft', label: 'Years left on the loan', kind: 'number', unit: 'years' },
    { key: 'extraMonthly', label: 'Extra available each month', kind: 'currency' },
    {
      key: 'investmentReturn',
      label: 'Investment return, after fees and tax',
      kind: 'percent',
      assumption: true,
      help: 'Interest saved on a bond is free of tax, so compare it with what an investment keeps.',
    },
  ],
  defaults: {
    loanBalance: 1500000,
    interestRate: 10.75,
    yearsLeft: 18,
    extraMonthly: 3000,
    investmentReturn: 9,
  },
  problem(v) {
    if (!isNumber(v.loanBalance) || v.loanBalance <= 0) return 'Enter what is owed on the loan.';
    if (!isNumber(v.yearsLeft) || v.yearsLeft < 1 || v.yearsLeft > 40) {
      return 'Enter between 1 and 40 years left.';
    }
    if (!isNumber(v.extraMonthly) || v.extraMonthly <= 0) {
      return 'Enter the extra amount available each month.';
    }
    return (
      percentProblem(v.interestRate, 'an interest rate', 0, 50) ??
      percentProblem(v.investmentReturn, 'a return', -20, 50)
    );
  },
  compute(v) {
    const months = Math.round(v.yearsLeft * 12);
    const result = compareBondOrInvest(v);
    const difference = result.bondFirst - result.investFirst;
    const bondWins = difference >= 0;
    const sooner = months - result.clearedIn;

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Year', format: 'number' },
        { label: 'Bond first: still owed', format: 'currency' },
        { label: 'Bond first: invested', format: 'currency' },
        { label: 'Invest first: still owed', format: 'currency' },
        { label: 'Invest first: invested', format: 'currency' },
      ],
      rows: result.years.map((year) => [
        year.year,
        year.bondOwed,
        year.bondInvested,
        year.investOwed,
        year.investInvested,
      ]),
    };

    return {
      headline:
        Math.abs(difference) < 1
          ? `Both choices come to the same ${rands(result.bondFirst)} after ${durationText(months)}.`
          : `After ${durationText(months)}, ${bondWins ? 'paying the bond first' : 'investing first'} leaves ${rands(Math.abs(difference))} more: ${rands(bondWins ? result.bondFirst : result.investFirst)} against ${rands(bondWins ? result.investFirst : result.bondFirst)}, with the loan paid off either way.`,
      figures: [
        {
          label: 'Bond first: invested at the end',
          value: result.bondFirst,
          format: 'currency',
          tone: bondWins ? 'ok' : 'neutral',
        },
        {
          label: 'Invest first: invested at the end',
          value: result.investFirst,
          format: 'currency',
          tone: bondWins ? 'neutral' : 'ok',
        },
        {
          label: 'Bond paid off in',
          value: result.clearedIn,
          format: 'months',
          meta: `${durationText(sooner)} sooner, with the extra`,
        },
        { label: 'Interest saved on the bond', value: result.interestSaved, format: 'currency' },
        { label: 'Instalment a month', value: result.instalment, format: 'currency' },
      ],
      tables: [table],
      notes: [
        `The same ${rands(result.instalment + v.extraMonthly)} leaves the bank account every month on both paths: the instalment of ${rands(result.instalment)} and the extra ${rands(v.extraMonthly)}.`,
        'Bond first: the extra goes into the loan until it is paid off, and from then on the instalment and the extra are both invested. Invest first: the loan runs its full term and the extra is invested from the start.',
        `The loan charges ${percentText(v.interestRate)} a year, compounded monthly, and the investment earns ${percentText(v.investmentReturn)} a year after fees and tax, both unchanged throughout.`,
        `Paying into the bond earns the bond's rate with certainty and free of tax. Investing comes out ahead only where its return after fees and tax is higher than ${percentText(v.interestRate)}, and it carries the risk that it will not be.`,
        'Money paid into an access bond can usually be drawn again; an investment outside the bond is separate from the house and the bank.',
      ],
    };
  },
};
