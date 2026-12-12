/**
 * A month's income against its spending, and what is owned against what is
 * owed.
 */
import type { CalculatorDefinition, CalculatorFigure } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface BudgetValues {
  [key: string]: number;
  salary: number;
  otherIncome: number;
  housing: number;
  transport: number;
  household: number;
  insurance: number;
  debtRepayments: number;
  saving: number;
  otherSpending: number;
  property: number;
  investments: number;
  cash: number;
  otherAssets: number;
  homeLoan: number;
  vehicleFinance: number;
  otherDebt: number;
}

const INCOME = 'Income a month, after tax';
const SPENDING = 'Spending a month';
const ASSETS = 'What is owned';
const DEBTS = 'What is owed';

const SPENDING_LINES: Array<{ key: keyof BudgetValues & string; label: string }> = [
  { key: 'housing', label: 'Housing' },
  { key: 'transport', label: 'Transport' },
  { key: 'household', label: 'Food and household' },
  { key: 'insurance', label: 'Insurance and medical' },
  { key: 'debtRepayments', label: 'Debt repayments' },
  { key: 'saving', label: 'Saving and investing' },
  { key: 'otherSpending', label: 'Everything else' },
];

export const budgetCalculator: CalculatorDefinition<BudgetValues> = {
  id: 'budget',
  title: 'Budget and net worth',
  area: 'debt',
  summary: 'Sets income against expenses and assets against liabilities.',
  answers: 'Where does the money go, and what am I worth?',
  needs: [
    'Take-home income a month',
    'Spending a month, by kind',
    'What is owned and what is owed',
  ],
  gives: [
    'What is left over each month, or the shortfall',
    'The share of income saved and the share that repays debt',
    'Net worth, and debt as a share of assets',
  ],
  fields: [
    { key: 'salary', label: 'Salary', kind: 'currency', group: INCOME },
    { key: 'otherIncome', label: 'Other income', kind: 'currency', group: INCOME },
    {
      key: 'housing',
      label: 'Housing',
      kind: 'currency',
      group: SPENDING,
      help: 'Rent or the bond instalment, rates, levies and utilities.',
    },
    {
      key: 'transport',
      label: 'Transport',
      kind: 'currency',
      group: SPENDING,
      help: 'Fuel, maintenance and fares. Vehicle finance goes under debt repayments.',
    },
    { key: 'household', label: 'Food and household', kind: 'currency', group: SPENDING },
    { key: 'insurance', label: 'Insurance and medical', kind: 'currency', group: SPENDING },
    {
      key: 'debtRepayments',
      label: 'Debt repayments',
      kind: 'currency',
      group: SPENDING,
      help: 'Vehicle finance, cards, store accounts and loans. A bond goes under housing.',
    },
    { key: 'saving', label: 'Saving and investing', kind: 'currency', group: SPENDING },
    { key: 'otherSpending', label: 'Everything else', kind: 'currency', group: SPENDING },
    { key: 'property', label: 'Property', kind: 'currency', group: ASSETS },
    {
      key: 'investments',
      label: 'Investments and retirement funds',
      kind: 'currency',
      group: ASSETS,
    },
    { key: 'cash', label: 'Cash and savings', kind: 'currency', group: ASSETS },
    { key: 'otherAssets', label: 'Vehicles and other assets', kind: 'currency', group: ASSETS },
    { key: 'homeLoan', label: 'Home loans', kind: 'currency', group: DEBTS },
    { key: 'vehicleFinance', label: 'Vehicle finance', kind: 'currency', group: DEBTS },
    { key: 'otherDebt', label: 'Cards, accounts and loans', kind: 'currency', group: DEBTS },
  ],
  handOffs: [
    {
      to: 'emergency-fund',
      label: 'Set an emergency fund from this spending',
      carry: (v) => {
        const spending =
          v.housing + v.transport + v.household + v.insurance + v.debtRepayments + v.otherSpending;
        const left = v.salary + v.otherIncome - spending - v.saving;
        return spending > 0
          ? { monthlyExpenses: spending, saved: v.cash, monthlySaving: Math.max(0, left) }
          : null;
      },
    },
  ],
  defaults: {
    salary: 45000,
    otherIncome: 0,
    housing: 14000,
    transport: 4000,
    household: 8000,
    insurance: 5000,
    debtRepayments: 6000,
    saving: 4500,
    otherSpending: 3000,
    property: 2000000,
    investments: 900000,
    cash: 60000,
    otherAssets: 350000,
    homeLoan: 1300000,
    vehicleFinance: 220000,
    otherDebt: 40000,
  },
  problem(v) {
    if (Object.values(v).some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (v.salary + v.otherIncome <= 0) return 'Enter the income a month.';
    return null;
  },
  compute(v) {
    const income = v.salary + v.otherIncome;
    const spending = SPENDING_LINES.reduce((sum, line) => sum + v[line.key], 0);
    const left = income - spending;
    const assets = v.property + v.investments + v.cash + v.otherAssets;
    const debts = v.homeLoan + v.vehicleFinance + v.otherDebt;
    const netWorth = assets - debts;
    const savedShare = (v.saving / income) * 100;
    const debtShare = (v.debtRepayments / income) * 100;
    const living = spending - v.saving;
    const monthsOfCash = living > 0 ? v.cash / living : 0;

    const figures: CalculatorFigure[] = [
      {
        label: 'Left over a month',
        value: left,
        format: 'currency',
        tone: left >= 0 ? 'ok' : 'bad',
        meta:
          left >= 0
            ? `${percentText((left / income) * 100)} of income`
            : `Spending is more than income by ${percentText((-left / income) * 100)} of it`,
      },
      {
        label: 'Net worth',
        value: netWorth,
        format: 'currency',
        tone: netWorth >= 0 ? 'ok' : 'bad',
      },
      { label: 'Share of income saved', value: savedShare, format: 'percent' },
      {
        label: 'Share of income repaying debt',
        value: debtShare,
        format: 'percent',
        meta: 'Not counting a bond under housing',
      },
      {
        label: 'Debt as a share of assets',
        value: assets > 0 ? (debts / assets) * 100 : 0,
        format: 'percent',
        meta: assets > 0 ? undefined : 'No assets entered',
      },
      {
        label: 'Cash covers spending for',
        value: Math.floor(monthsOfCash),
        format: 'months',
        meta:
          living > 0
            ? `${monthsOfCash.toFixed(1)} months at this spending, saving left out`
            : 'No spending entered to cover',
      },
    ];

    return {
      headline:
        left >= 0
          ? `Income of ${rands(income)} a month covers spending of ${rands(spending)} and leaves ${rands(left)}. Net worth is ${rands(netWorth)}.`
          : `Spending of ${rands(spending)} a month is ${rands(-left)} more than the income of ${rands(income)}. Net worth is ${rands(netWorth)}.`,
      figures,
      tables: [
        {
          title: 'Where the income goes',
          columns: [
            { label: 'Spending' },
            { label: 'A month', format: 'currency' },
            { label: 'Share of income', format: 'percent' },
          ],
          rows: [
            ...SPENDING_LINES.map((line) => [
              line.label,
              v[line.key],
              (v[line.key] / income) * 100,
            ]),
            ['Left over', left, (left / income) * 100],
          ],
        },
        {
          title: 'Net worth',
          columns: [{ label: 'Item' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Property', v.property],
            ['Investments and retirement funds', v.investments],
            ['Cash and savings', v.cash],
            ['Vehicles and other assets', v.otherAssets],
            ['Everything owned', assets],
            ['Home loans', -v.homeLoan],
            ['Vehicle finance', -v.vehicleFinance],
            ['Cards, accounts and loans', -v.otherDebt],
            ['Everything owed', -debts],
            ['Net worth', netWorth],
          ],
        },
      ],
      notes: [
        'Income is what reaches the bank account, after tax and deductions. Anything deducted from the payslip, such as a pension contribution or medical aid, is left out of both income and spending.',
        'Saving counts as spending here so that what is left over is money with no purpose yet.',
        'Net worth is everything owned at what it would sell for today, less everything owed.',
      ],
    };
  },
};
