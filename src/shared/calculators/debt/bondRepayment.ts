import type { CalculatorDefinition, CalculatorFigure } from '../types.ts';
import {
  durationText,
  isNumber,
  loanInstalment,
  percentText,
  rands,
  rate,
  runOffLoan,
} from '../maths.ts';

export interface BondRepaymentValues {
  [key: string]: number;
  loanAmount: number;
  interestRate: number;
  termYears: number;
  extraMonthly: number;
}

/** A home loan's instalment and interest, and what paying extra saves. */
export const bondRepaymentCalculator: CalculatorDefinition<BondRepaymentValues> = {
  id: 'bond-repayment',
  title: 'Bond repayment',
  area: 'debt',
  summary:
    "Works out a home loan's monthly instalment and total interest, and the time and interest an extra monthly payment saves.",
  answers: 'What will the bond cost, and what do I save by paying extra?',
  needs: ['Loan amount', 'Interest rate', 'Term in years', 'Any extra monthly payment'],
  gives: [
    'Monthly instalment',
    'Total interest over the term',
    'Time and interest saved by paying extra',
  ],
  fields: [
    { key: 'loanAmount', label: 'Loan amount', kind: 'currency' },
    { key: 'interestRate', label: 'Interest rate', kind: 'percent' },
    { key: 'termYears', label: 'Term', kind: 'number', unit: 'years' },
    {
      key: 'extraMonthly',
      label: 'Extra paid each month',
      kind: 'currency',
      help: 'Paid on top of the instalment, for the life of the loan.',
    },
  ],
  handOffs: [
    {
      to: 'life-cover',
      label: 'Work out the life cover that would clear this bond',
      carry: (v) => (v.loanAmount > 0 ? { debts: v.loanAmount } : null),
    },
    {
      to: 'bond-or-invest',
      label: 'Compare paying extra with investing it',
      carry: (v) => ({
        loanBalance: v.loanAmount,
        interestRate: v.interestRate,
        yearsLeft: v.termYears,
        ...(v.extraMonthly > 0 ? { extraMonthly: v.extraMonthly } : {}),
      }),
    },
  ],
  defaults: { loanAmount: 1500000, interestRate: 10.5, termYears: 20, extraMonthly: 0 },
  problem(v) {
    if (!isNumber(v.loanAmount) || v.loanAmount <= 0) return 'Enter the loan amount.';
    if (!isNumber(v.interestRate) || v.interestRate < 0 || v.interestRate > 50) {
      return 'Enter an interest rate between 0% and 50%.';
    }
    if (!isNumber(v.termYears) || v.termYears < 1 || v.termYears > 40) {
      return 'Enter a term between 1 and 40 years.';
    }
    return null;
  },
  compute(v) {
    const months = Math.round(v.termYears * 12);
    const annual = rate(v.interestRate);
    const instalment = loanInstalment(v.loanAmount, annual, months);
    const totalInterest = instalment * months - v.loanAmount;
    const extra = Math.max(0, v.extraMonthly || 0);

    const figures: CalculatorFigure[] = [
      { label: 'Monthly instalment', value: instalment, format: 'currency' },
      { label: 'Total interest', value: totalInterest, format: 'currency' },
      {
        label: 'Total repaid',
        value: instalment * months,
        format: 'currency',
        meta: `Over ${durationText(months)}`,
      },
    ];
    const notes = [
      `Interest at ${percentText(v.interestRate)} a year, compounded monthly, fixed for the whole term.`,
      'Instalments are paid at the end of each month. Monthly service fees and bond insurance are not included.',
    ];
    let headline = `The instalment is ${rands(instalment)} a month, and the loan costs ${rands(totalInterest)} in interest over ${durationText(months)}.`;

    if (extra > 0) {
      const faster = runOffLoan(v.loanAmount, annual, instalment + extra);
      const interestSaved = Math.max(0, totalInterest - faster.totalInterest);
      const monthsSaved = Math.max(0, months - faster.months);
      figures.push(
        {
          label: 'Paid off in',
          value: faster.months,
          format: 'months',
          meta: `${durationText(monthsSaved)} sooner`,
          tone: 'ok',
        },
        { label: 'Interest saved', value: interestSaved, format: 'currency', tone: 'ok' },
      );
      headline += ` Paying ${rands(extra)} extra a month clears it ${durationText(monthsSaved)} sooner and saves ${rands(interestSaved)} in interest.`;
      notes.push('The extra payment is made every month from the first instalment.');
    }

    return {
      headline,
      figures,
      tables: [],
      notes,
    };
  },
};
