/**
 * The home loan an income supports, the price that goes with it, and the
 * cash needed on the day.
 */
import { transferDutyOn, transferDutyThreshold } from '../../tax/transferDuty';
import { figureValue, type CalculatorDefinition } from '../types';
import {
  durationText,
  isNumber,
  loanFromInstalment,
  loanInstalment,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';

export interface BondAffordabilityValues {
  [key: string]: number;
  grossIncome: number;
  netIncome: number;
  livingExpenses: number;
  otherDebt: number;
  deposit: number;
  interestRate: number;
  termYears: number;
  repaymentShare: number;
}

/** The rise in the interest rate, in percentage points, the result is tested against. */
const STRESS_POINTS = 2;

export const bondAffordabilityCalculator: CalculatorDefinition<BondAffordabilityValues> = {
  id: 'bond-affordability',
  title: 'Bond affordability',
  area: 'debt',
  summary: 'Works out the home loan an income supports, with transfer and bond costs.',
  answers: 'How much home can I afford?',
  needs: [
    'Income a month, before and after tax',
    'Living expenses and other debt repayments',
    'Deposit, interest rate and term',
  ],
  gives: [
    'The instalment the income supports, and which limit sets it',
    'The loan and the purchase price that go with it',
    'Transfer duty, and the instalment if rates rise',
  ],
  fields: [
    { key: 'grossIncome', label: 'Income a month, before tax', kind: 'currency' },
    { key: 'netIncome', label: 'Income a month, after tax', kind: 'currency' },
    {
      key: 'livingExpenses',
      label: 'Living expenses a month',
      kind: 'currency',
      help: 'Everything except rent and debt repayments.',
    },
    {
      key: 'otherDebt',
      label: 'Other debt repayments a month',
      kind: 'currency',
      help: 'Vehicle finance, cards, accounts and loans that carry on after the purchase.',
    },
    { key: 'deposit', label: 'Deposit', kind: 'currency' },
    { key: 'interestRate', label: 'Interest rate', kind: 'percent' },
    { key: 'termYears', label: 'Term', kind: 'number', unit: 'years' },
    {
      key: 'repaymentShare',
      label: 'Most of the income before tax an instalment may take',
      kind: 'percent',
      assumption: true,
    },
  ],
  handOffs: [
    {
      to: 'bond-repayment',
      label: 'See what this loan costs, and what paying extra saves',
      carry: (v, result) => {
        const loanAmount = figureValue(result, 'Home loan');
        return loanAmount && loanAmount > 0
          ? { loanAmount, interestRate: v.interestRate, termYears: v.termYears }
          : null;
      },
    },
    {
      to: 'rent-or-buy',
      label: 'Compare buying at this price with renting',
      carry: (v, result) => {
        const price = figureValue(result, 'Purchase price');
        return price && price > v.deposit
          ? { price, deposit: v.deposit, interestRate: v.interestRate, termYears: v.termYears }
          : null;
      },
    },
  ],
  defaults: {
    grossIncome: 80000,
    netIncome: 56000,
    livingExpenses: 22000,
    otherDebt: 6000,
    deposit: 200000,
    interestRate: 10.75,
    termYears: 20,
    repaymentShare: 30,
  },
  problem(v) {
    if (!isNumber(v.grossIncome) || v.grossIncome <= 0) return 'Enter the income before tax.';
    if (!isNumber(v.netIncome) || v.netIncome <= 0) return 'Enter the income after tax.';
    if (v.netIncome > v.grossIncome) {
      return 'Income after tax cannot be more than income before tax.';
    }
    const amounts = [v.livingExpenses, v.otherDebt, v.deposit];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (!isNumber(v.termYears) || v.termYears < 1 || v.termYears > 40) {
      return 'Enter a term between 1 and 40 years.';
    }
    return (
      percentProblem(v.interestRate, 'an interest rate', 0, 50) ??
      percentProblem(v.repaymentShare, 'a share of income', 1, 60)
    );
  },
  compute(v) {
    const months = Math.round(v.termYears * 12);
    const annual = rate(v.interestRate);
    const byShare = v.grossIncome * rate(v.repaymentShare);
    const bySurplus = Math.max(0, v.netIncome - v.livingExpenses - v.otherDebt);
    const instalment = Math.min(byShare, bySurplus);
    const surplusBinds = bySurplus < byShare;
    const loan = loanFromInstalment(instalment, annual, months);
    const price = loan + v.deposit;
    const duty = transferDutyOn(price);
    const stressed = loanInstalment(loan, annual + STRESS_POINTS / 100, months);
    const leftAfter = v.netIncome - v.livingExpenses - v.otherDebt - instalment;

    const notes = [
      `Two limits are applied and the lower one is used: ${percentText(v.repaymentShare)} of income before tax, and what is left of income after tax once living expenses and other debt are paid.`,
      `The loan is what that instalment repays over ${durationText(Math.round(v.termYears) * 12)} at ${percentText(v.interestRate)}, compounded monthly.`,
      `Transfer duty is on the purchase price: nothing up to ${rands(transferDutyThreshold())}, then a rising scale. None is paid where the seller charges VAT, as a developer does.`,
      "The conveyancers' fees for the transfer and for registering the bond are paid on top, with deeds office fees. There is no fixed tariff, so ask for a quote.",
      'A bank makes its own assessment from bank statements, a credit record and its own view of expenses, and may lend less.',
    ];
    if (instalment <= 0) {
      notes.push(
        'Living expenses and other debt take all of the income after tax, so nothing is left for an instalment.',
      );
    }

    return {
      headline:
        instalment <= 0
          ? 'On these figures the income supports no home loan: expenses and other debt take all of it.'
          : `The income supports an instalment of ${rands(instalment)} a month: a loan of ${rands(loan)} and, with the deposit, a purchase price of ${rands(price)}.`,
      figures: [
        {
          label: 'Purchase price',
          value: price,
          format: 'currency',
          tone: instalment > 0 ? 'ok' : 'bad',
        },
        { label: 'Home loan', value: loan, format: 'currency' },
        {
          label: 'Instalment a month',
          value: instalment,
          format: 'currency',
          meta: surplusBinds
            ? 'Set by what is left after expenses'
            : `Set by ${percentText(v.repaymentShare)} of income before tax`,
        },
        {
          label: 'Transfer duty',
          value: duty,
          format: 'currency',
          meta: 'Paid in cash with the deposit',
        },
        {
          label: `Instalment if rates rise ${STRESS_POINTS} points`,
          value: stressed,
          format: 'currency',
          tone: stressed - instalment > leftAfter ? 'warn' : 'neutral',
          meta: `${rands(stressed - instalment)} more a month`,
        },
        {
          label: 'Left each month after the instalment',
          value: leftAfter,
          format: 'currency',
        },
      ],
      tables: [
        {
          title: 'The two limits',
          columns: [{ label: 'Limit' }, { label: 'Instalment a month', format: 'currency' }],
          rows: [
            [`${percentText(v.repaymentShare)} of income before tax`, byShare],
            ['Income after tax, less expenses and other debt', bySurplus],
            ['The lower of the two', instalment],
          ],
        },
        {
          title: 'Cash needed on the day',
          columns: [{ label: 'Item' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Deposit', v.deposit],
            ['Transfer duty', duty],
            ['Deposit and duty together', v.deposit + duty],
          ],
        },
      ],
      notes,
    };
  },
};
