/**
 * Income tax and take-home pay for the tax year, from the shared tax-year
 * table: the Tax Planning FNA works the same income the same way.
 */
import {
  marginalRate,
  medicalSchemeCredit,
  rebatesForAge,
  retirementDeductionLimit,
  taxBeforeRebates,
  taxThreshold,
} from '../../tax/incomeTax.ts';
import { TAX_YEAR } from '../../tax/taxYear.ts';
import { figureValue, type CalculatorDefinition, type CalculatorTable } from '../types.ts';
import { isNumber, percentText, rands } from '../maths.ts';

export interface IncomeTaxValues {
  [key: string]: number;
  age: number;
  monthlySalary: number;
  annualBonus: number;
  otherAnnualIncome: number;
  monthlyRetirementContribution: number;
  medicalMembers: number;
}

function number(value: unknown): number | undefined {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** One row per bracket the income reaches. */
function bracketTable(taxableIncome: number): CalculatorTable {
  const brackets = TAX_YEAR.incomeTax.brackets;
  const table: CalculatorTable = {
    title: 'Tax by bracket',
    columns: [
      { label: 'Taxable income' },
      { label: 'Rate', format: 'percent' },
      { label: 'Income in the bracket', format: 'currency' },
      { label: 'Tax', format: 'currency' },
    ],
    rows: [],
  };
  brackets.forEach((bracket, index) => {
    if (taxableIncome <= bracket.threshold && index > 0) return;
    const next = brackets[index + 1]?.threshold;
    const inBracket = Math.min(taxableIncome, next ?? Number.POSITIVE_INFINITY) - bracket.threshold;
    const label =
      index === 0
        ? `Up to ${rands(next ?? 0)}`
        : next
          ? `${rands(bracket.threshold + 1)} to ${rands(next)}`
          : `Above ${rands(bracket.threshold)}`;
    table.rows.push([label, bracket.rate * 100, inBracket, inBracket * bracket.rate]);
  });
  return table;
}

export const incomeTaxCalculator: CalculatorDefinition<IncomeTaxValues> = {
  id: 'income-tax',
  title: 'Income tax',
  area: 'tax',
  summary: 'Works out income tax and take-home pay for the tax year.',
  answers: 'How much tax will I pay, and what do I take home?',
  needs: [
    'Age at the end of the tax year',
    'Monthly salary, bonus and other income',
    'Retirement fund contributions',
    'Number of people on the medical scheme',
  ],
  gives: [
    'Income tax for the year and a month',
    'Take-home pay',
    'Marginal and average tax rates',
    'The working, line by line and bracket by bracket',
  ],
  fields: [
    {
      key: 'age',
      label: 'Age at the end of the tax year',
      kind: 'number',
      help: `On ${TAX_YEAR.endsOn}. Rebates rise at 65 and at 75.`,
    },
    { key: 'monthlySalary', label: 'Gross monthly salary', kind: 'currency' },
    { key: 'annualBonus', label: 'Bonus and commission for the year', kind: 'currency' },
    {
      key: 'otherAnnualIncome',
      label: 'Other taxable income for the year',
      kind: 'currency',
      help: 'Rental or business income after expenses. Interest and capital gains have their own calculators.',
    },
    {
      key: 'monthlyRetirementContribution',
      label: 'Monthly retirement fund contributions',
      kind: 'currency',
      help: 'What the taxpayer pays into a pension, provident or retirement annuity fund.',
    },
    {
      key: 'medicalMembers',
      label: 'People on the medical scheme',
      kind: 'number',
      help: 'The taxpayer and dependants. 0 if the taxpayer pays for no scheme.',
    },
  ],
  handOffs: [
    {
      to: 'retirement',
      label: 'Check whether this retirement saving is on track',
      carry: (v) =>
        v.monthlySalary > 0 && v.age < 100
          ? {
              currentAge: v.age,
              grossMonthlyIncome: v.monthlySalary,
              monthlyContribution: v.monthlyRetirementContribution,
            }
          : null,
    },
    {
      to: 'ra-tax-benefit',
      label: 'See what a retirement annuity contribution saves',
      carry: (v) => ({
        age: v.age,
        taxableIncome: v.monthlySalary * 12 + v.annualBonus + v.otherAnnualIncome,
        existingMonthly: v.monthlyRetirementContribution,
        medicalMembers: v.medicalMembers,
      }),
    },
    {
      to: 'capital-gains-tax',
      label: 'Work out capital gains tax at this income',
      carry: (v, result) => {
        const taxableIncome = figureValue(result, 'Taxable income');
        return taxableIncome === undefined
          ? null
          : { owner: 'individual', taxableIncome, age: v.age, medicalMembers: v.medicalMembers };
      },
    },
    {
      to: 'wrapper-comparison',
      label: 'Compare investment wrappers at this marginal rate',
      carry: (_v, result) => {
        const marginalRate = figureValue(result, 'Marginal rate');
        return marginalRate === undefined ? null : { marginalRate };
      },
    },
  ],
  defaults: {
    age: 40,
    monthlySalary: 50000,
    annualBonus: 0,
    otherAnnualIncome: 0,
    monthlyRetirementContribution: 5000,
    medicalMembers: 2,
  },
  problem(v) {
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    const amounts = [
      v.monthlySalary,
      v.annualBonus,
      v.otherAnnualIncome,
      v.monthlyRetirementContribution,
    ];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    const income = v.monthlySalary * 12 + v.annualBonus + v.otherAnnualIncome;
    if (income <= 0) return 'Enter a salary or other income.';
    if (v.monthlyRetirementContribution * 12 > income) {
      return 'Retirement contributions cannot be more than the income.';
    }
    if (!isNumber(v.medicalMembers) || v.medicalMembers < 0 || v.medicalMembers > 20) {
      return 'Enter between 0 and 20 people on the medical scheme.';
    }
    return null;
  },
  compute(v) {
    const age = Math.round(v.age);
    const remuneration = v.monthlySalary * 12 + v.annualBonus;
    const gross = remuneration + v.otherAnnualIncome;
    const contributions = v.monthlyRetirementContribution * 12;
    const limit = retirementDeductionLimit(remuneration, gross);
    const deduction = Math.min(contributions, limit, gross);
    const notDeductible = contributions - deduction;
    const taxable = gross - deduction;

    const before = taxBeforeRebates(taxable);
    const rebates = rebatesForAge(age).total;
    const credits = medicalSchemeCredit(Math.round(v.medicalMembers));
    const tax = Math.max(0, before - rebates - credits);
    const uif =
      Math.min(v.monthlySalary, TAX_YEAR.uif.monthlyCeiling) * TAX_YEAR.uif.employeeRate * 12;
    const takeHome = gross - contributions - tax - uif;
    const marginal = tax > 0 ? marginalRate(taxable) : 0;

    const working: CalculatorTable = {
      title: 'How the tax is worked out',
      columns: [{ label: 'Step' }, { label: 'For the year', format: 'currency' }],
      rows: [
        ['Gross income', gross],
        ['Less: retirement fund contributions deducted', -deduction],
        ['Taxable income', taxable],
        ['Tax on the tables', before],
        ['Less: rebates', -Math.min(rebates, before)],
        ['Less: medical scheme credits', -Math.min(credits, Math.max(0, before - rebates))],
        ['Income tax', tax],
        ['Unemployment insurance (UIF)', uif],
        ['Retirement fund contributions', contributions],
        ['Take-home pay', takeHome],
      ],
    };

    const notes = [
      `Tax tables, rebates and credits for the ${TAX_YEAR.label} tax year. Age is taken on ${TAX_YEAR.endsOn}; no tax is payable below ${rands(taxThreshold(age))} of taxable income at this age.`,
      `Retirement fund contributions are deducted up to ${percentText(TAX_YEAR.retirementFundDeduction.rate * 100)} of income, to a limit of ${rands(TAX_YEAR.retirementFundDeduction.annualCap)} a year.`,
      "An employer's contribution to a fund is a taxable benefit and is deducted under the same limit, so it is left out of both sides here.",
      `UIF is ${percentText(TAX_YEAR.uif.employeeRate * 100)} of salary, on salary up to ${rands(TAX_YEAR.uif.monthlyCeiling)} a month.`,
      'Monthly figures are the year divided by twelve, so a bonus is spread across the year. Travel allowances, other fringe benefits and the additional medical expenses credit are not included.',
    ];
    if (notDeductible > 0) {
      notes.splice(
        2,
        0,
        `${rands(notDeductible)} of the contributions is above this year's limit. It carries forward to later years.`,
      );
    }

    return {
      headline:
        tax > 0
          ? `On an income of ${rands(gross)} for the ${TAX_YEAR.label} tax year, income tax is ${rands(tax)}, or ${percentText((tax / gross) * 100)} of income. Take-home pay is about ${rands(takeHome / 12)} a month.`
          : `On an income of ${rands(gross)} for the ${TAX_YEAR.label} tax year, no income tax is payable. Take-home pay is about ${rands(takeHome / 12)} a month.`,
      figures: [
        { label: 'Income tax for the year', value: tax, format: 'currency' },
        {
          label: 'Income tax a month',
          value: tax / 12,
          format: 'currency',
          meta: 'The year divided by twelve',
        },
        {
          label: 'Take-home pay a month',
          value: takeHome / 12,
          format: 'currency',
          meta: 'After tax, UIF and retirement contributions',
          tone: 'ok',
        },
        { label: 'Taxable income', value: taxable, format: 'currency' },
        {
          label: 'Marginal rate',
          value: marginal * 100,
          format: 'percent',
          meta: 'Tax on the next rand earned',
        },
        {
          label: 'Average rate',
          value: (tax / gross) * 100,
          format: 'percent',
          meta: 'Tax as a share of gross income',
        },
      ],
      tables: [working, bracketTable(taxable)],
      notes,
    };
  },
  prefill: {
    source: 'tax',
    map(data) {
      const out: Partial<IncomeTaxValues> = {};
      const age = number(data.age) ?? number(data.ageFromDateOfBirth);
      if (age !== undefined && age > 0) out.age = age;
      const employment = number(data.employmentIncome);
      if (employment !== undefined && employment > 0) out.monthlySalary = employment / 12;
      const variable = number(data.variableIncome);
      if (variable !== undefined && variable > 0) out.annualBonus = variable;
      const other =
        (number(data.businessIncome) ?? 0) -
        (number(data.businessExpenses) ?? 0) +
        (number(data.rentalIncome) ?? 0) -
        (number(data.rentalExpenses) ?? 0) +
        (number(data.foreignIncome) ?? 0);
      if (other > 0) out.otherAnnualIncome = other;
      const ra = number(data.raContributions);
      if (ra !== undefined && ra > 0) out.monthlyRetirementContribution = ra / 12;
      const members = number(data.medicalSchemeMembers);
      if (members !== undefined && Number.isInteger(members) && members >= 0)
        out.medicalMembers = members;
      return out;
    },
  },
};
