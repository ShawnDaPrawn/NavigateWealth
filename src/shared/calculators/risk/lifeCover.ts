/**
 * Life cover need, on the Risk Planning FNA's engine: the capital that clears
 * debt and estate costs and replaces the income the family depends on, less
 * what is already in place.
 */
import {
  LIFE_COVER,
  RISK_ASSUMPTION_DEFAULTS,
  calculateLifeCover,
  normaliseRiskInput,
} from '../../fna-calculations/riskPlanning.ts';
import type { CalculatorDefinition } from '../types.ts';
import {
  durationText,
  escalationProblem,
  isNumber,
  percentProblem,
  percentText,
  rands,
} from '../maths.ts';

export interface LifeCoverValues {
  [key: string]: number;
  netMonthlyIncome: number;
  householdExpenses: number;
  spouseNetIncome: number;
  yearsOfSupport: number;
  monthlyEducation: number;
  assets: number;
  debts: number;
  liquidAssets: number;
  existingCover: number;
  investmentReturn: number;
  incomeEscalation: number;
  educationInflation: number;
  incomeReplacementRatio: number;
}

const FAMILY = 'Income and family';
const CAPITAL = 'Capital on death';
const usesRatio = (v: LifeCoverValues) => !(v.householdExpenses > 0);

export const lifeCoverCalculator: CalculatorDefinition<LifeCoverValues> = {
  id: 'life-cover',
  title: 'Life cover need',
  area: 'risk',
  summary: 'Adds up debt, income replacement, education and estate costs, less existing cover.',
  answers: 'How much life cover does my family need?',
  needs: [
    'Take-home income and what the household spends',
    'How long the family depends on the income, and education costs',
    'Debts, assets and life cover in place',
  ],
  gives: [
    'Capital the family needs',
    'The shortfall after cover in place',
    'How the need is built up',
  ],
  fields: [
    { key: 'netMonthlyIncome', label: 'Take-home income a month', kind: 'currency', group: FAMILY },
    {
      key: 'householdExpenses',
      label: 'Household spending a month',
      kind: 'currency',
      group: FAMILY,
      help: 'Leave at 0 to work from a share of the income instead.',
    },
    {
      key: 'spouseNetIncome',
      label: "Spouse's take-home income a month",
      kind: 'currency',
      group: FAMILY,
    },
    {
      key: 'yearsOfSupport',
      label: 'Years the family depends on the income',
      kind: 'number',
      unit: 'years',
      group: FAMILY,
      help: 'Until the youngest dependant is independent. 0 if no one depends on it.',
    },
    {
      key: 'monthlyEducation',
      label: 'School and study fees a month',
      kind: 'currency',
      group: FAMILY,
      help: 'For all the children together, over the same years.',
    },
    { key: 'assets', label: 'Assets owned', kind: 'currency', group: CAPITAL },
    { key: 'debts', label: 'Debts to clear', kind: 'currency', group: CAPITAL },
    {
      key: 'liquidAssets',
      label: 'Cash and investments the family can use',
      kind: 'currency',
      group: CAPITAL,
      help: 'Not property, and not retirement funds.',
    },
    { key: 'existingCover', label: 'Life cover in place', kind: 'currency', group: CAPITAL },
    { key: 'investmentReturn', label: 'Return on the capital', kind: 'percent', assumption: true },
    {
      key: 'incomeEscalation',
      label: 'Yearly increase in the income needed',
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'educationInflation',
      label: 'Yearly increase in education costs',
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'incomeReplacementRatio',
      label: 'Share of the income the family still needs',
      kind: 'percent',
      assumption: true,
      visible: usesRatio,
    },
  ],
  handOffs: [
    {
      to: 'estate-duty',
      label: 'Estimate the estate duty on what is owned',
      carry: (v) => (v.assets > 0 ? { assets: v.assets, liabilities: v.debts } : null),
    },
  ],
  defaults: {
    netMonthlyIncome: 45000,
    householdExpenses: 40000,
    spouseNetIncome: 15000,
    yearsOfSupport: 18,
    monthlyEducation: 6000,
    assets: 3500000,
    debts: 1800000,
    liquidAssets: 300000,
    existingCover: 1500000,
    investmentReturn: RISK_ASSUMPTION_DEFAULTS.INVESTMENT_RETURN,
    incomeEscalation: RISK_ASSUMPTION_DEFAULTS.INCOME_ESCALATION,
    educationInflation: RISK_ASSUMPTION_DEFAULTS.EDUCATION_INFLATION,
    incomeReplacementRatio: RISK_ASSUMPTION_DEFAULTS.INCOME_REPLACEMENT_RATIO,
  },
  problem(v) {
    if (!isNumber(v.netMonthlyIncome) || v.netMonthlyIncome <= 0) {
      return 'Enter the take-home income.';
    }
    const amounts = [
      v.householdExpenses,
      v.spouseNetIncome,
      v.monthlyEducation,
      v.assets,
      v.debts,
      v.liquidAssets,
      v.existingCover,
    ];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (!isNumber(v.yearsOfSupport) || v.yearsOfSupport < 0 || v.yearsOfSupport > 60) {
      return 'Enter between 0 and 60 years.';
    }
    return (
      percentProblem(v.investmentReturn, 'a return', 0, 30) ??
      escalationProblem(v.incomeEscalation, 'a yearly increase in income') ??
      escalationProblem(v.educationInflation, 'a yearly increase in education costs') ??
      (usesRatio(v)
        ? percentProblem(v.incomeReplacementRatio, 'a share of the income', 0, 100)
        : null)
    );
  },
  compute(v) {
    const years = Math.round(v.yearsOfSupport);
    const life = calculateLifeCover(
      normaliseRiskInput({
        netMonthlyIncome: v.netMonthlyIncome,
        grossMonthlyIncome: v.netMonthlyIncome,
        spouseAverageMonthlyIncome: v.spouseNetIncome,
        totalHouseholdMonthlyExpenditure: v.householdExpenses,
        dependants:
          years > 0
            ? [
                {
                  id: 'family',
                  relationship: 'Family',
                  dependencyTerm: years,
                  monthlyEducationCost: v.monthlyEducation,
                },
              ]
            : [],
        totalCurrentAssets: v.assets,
        totalOutstandingDebts: v.debts,
        liquidAssetsAvailable: v.liquidAssets,
        existingCover: { life: { personal: v.existingCover, group: 0 } },
        investmentReturnAssumption: v.investmentReturn,
        incomeEscalationAssumption: v.incomeEscalation,
        educationInflationAssumption: v.educationInflation,
        incomeReplacementRatio: v.incomeReplacementRatio,
      }),
    );
    const income = life.incomeReplacementCapital;
    // The engine keeps cents; the calculator shows whole rands. Each row is
    // rounded once and the totals are built from the rows as shown, so the
    // table adds up to the rand.
    const debts = Math.round(life.immediateCapital.outstandingDebt);
    const funeral = Math.round(life.immediateCapital.funeralFinalExpenses);
    const estateCosts = Math.round(life.immediateCapital.estateCosts);
    const incomeCapital = Math.round(income.total);
    const educationCapital = Math.round(life.educationCapital.total);
    const totalCapital = debts + funeral + estateCosts + incomeCapital + educationCapital;
    const liquidOffset = Math.min(totalCapital, Math.round(life.liquidAssetsOffset ?? 0));
    const need = Math.max(0, totalCapital - liquidOffset);
    const cover = Math.round(life.existingCover.total);
    const shortfall = Math.max(0, need - cover);
    const surplus = Math.max(0, cover - need);
    const annualNeed = Math.round(income.annualIncomeNeed ?? 0);

    const notes = [
      'The capital needs method used in our risk planning: the present value of what the family needs, less what it already has.',
      income.basis === 'household-expenditure'
        ? `The income to replace is household spending less the spouse's income, ${rands(annualNeed)} a year, and never more than the take-home income of the person covered.`
        : income.basis === 'income-replacement-ratio'
          ? `With no household spending given, the income to replace is ${percentText(v.incomeReplacementRatio)} of take-home income: ${rands(annualNeed)} a year.`
          : 'With no one depending on the income, cover is needed only for debts, the funeral and estate costs.',
      ...(years > 0
        ? [
            `The capital is assumed to earn ${percentText(v.investmentReturn)} a year and to be drawn down over the ${durationText(years * 12)}, with the income rising ${percentText(v.incomeEscalation)} a year. A lower return needs more capital.`,
          ]
        : []),
      `Estate costs are the executor's tariff of 3.5% plus VAT, on assets owned less debts, and ${rands(LIFE_COVER.FUNERAL_FINAL_EXPENSES)} is allowed for the funeral and final expenses.`,
      'Retirement fund death benefits are paid out by the fund trustees and are not counted here.',
    ];

    return {
      headline:
        shortfall > 0
          ? `The family needs ${rands(need)} of capital and ${rands(cover)} of cover is in place: a shortfall of ${rands(shortfall)}.`
          : `The family needs ${rands(need)} of capital and ${rands(cover)} of cover is in place, ${rands(surplus)} more than the need.`,
      figures: [
        // One label whatever the answer, so saved scenarios line up.
        {
          label: 'Cover shortfall',
          value: shortfall,
          format: 'currency',
          tone: shortfall > 0 ? 'bad' : 'ok',
          meta: shortfall > 0 ? undefined : `${rands(surplus)} more cover than the need`,
        },
        { label: 'Capital the family needs', value: need, format: 'currency' },
        { label: 'Life cover in place', value: cover, format: 'currency' },
        {
          label: 'Income to replace, a year',
          value: annualNeed,
          format: 'currency',
          meta: years > 0 ? `For ${years} ${years === 1 ? 'year' : 'years'}` : undefined,
        },
      ],
      tables: [
        {
          title: 'How the need is built up',
          columns: [{ label: 'Item' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Debts to clear', debts],
            ['Funeral and final expenses', funeral],
            ['Estate costs', estateCosts],
            ['Capital to replace the income', incomeCapital],
            ['Capital for education', educationCapital],
            ['Total capital needed', totalCapital],
            ['Less: cash and investments', -liquidOffset],
            ['Capital the family needs', need],
            ['Less: life cover in place', -cover],
            shortfall > 0 ? ['Shortfall', shortfall] : ['Cover above the need', surplus],
          ],
        },
      ],
      notes,
    };
  },
};
