/**
 * Tax on a year's investment income: the interest exemption, dividends tax on
 * local dividends and the partial exemption on foreign dividends.
 */
import { interestExemptionForAge, normalTax } from '../../tax/incomeTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition, CalculatorTable } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface InvestmentIncomeTaxValues {
  [key: string]: number;
  age: number;
  interest: number;
  localDividends: number;
  foreignDividends: number;
  taxableIncome: number;
}

export const investmentIncomeTaxCalculator: CalculatorDefinition<InvestmentIncomeTaxValues> = {
  id: 'investment-income-tax',
  title: 'Interest and dividends tax',
  area: 'tax',
  summary: 'Applies the interest exemption and dividends tax to investment income.',
  answers: 'How much of my interest and dividends goes to tax?',
  needs: [
    'Interest and dividends earned in the year',
    'Other taxable income',
    'Age at the end of the tax year',
  ],
  gives: [
    'Tax on interest after the exemption',
    'Dividends tax',
    'Investment income kept after tax',
    'How much of the interest exemption is unused',
  ],
  fields: [
    { key: 'age', label: 'Age at the end of the tax year', kind: 'number' },
    {
      key: 'interest',
      label: 'Interest earned this year',
      kind: 'currency',
      help: 'From South African banks, bonds and money market funds, outside a tax-free account.',
    },
    {
      key: 'localDividends',
      label: 'Dividends from South African companies',
      kind: 'currency',
      help: 'Before dividends tax is withheld.',
    },
    { key: 'foreignDividends', label: 'Foreign dividends', kind: 'currency' },
    {
      key: 'taxableIncome',
      label: 'Other taxable income this year',
      kind: 'currency',
      help: 'Salary and other income. It sets the rate the interest is taxed at.',
    },
  ],
  defaults: {
    age: 45,
    interest: 60000,
    localDividends: 40000,
    foreignDividends: 0,
    taxableIncome: 600000,
  },
  problem(v) {
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    const amounts = [v.interest, v.localDividends, v.foreignDividends, v.taxableIncome];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (v.interest + v.localDividends + v.foreignDividends <= 0) {
      return 'Enter the interest or the dividends earned.';
    }
    return null;
  },
  compute(v) {
    const age = Math.round(v.age);
    const exemptionLimit = interestExemptionForAge(age);
    const exempt = Math.min(v.interest, exemptionLimit);
    const taxableInterest = v.interest - exempt;
    const unused = exemptionLimit - exempt;

    const taxableForeign = v.foreignDividends * (1 - TAX_YEAR.foreignDividendExemptRatio);
    const base = normalTax(v.taxableIncome, age);
    const withInterest = normalTax(v.taxableIncome + taxableInterest, age);
    const withForeign = normalTax(v.taxableIncome + taxableInterest + taxableForeign, age);
    // Each tax is shown in whole rands, and the totals are built from those
    // rands, so the table adds up as shown.
    const interestTax = Math.round(withInterest - base);
    const foreignTax = Math.round(withForeign - withInterest);
    const dividendsTax = Math.round(v.localDividends * TAX_YEAR.dividendsTaxRate);
    const foreignExempt = Math.round(v.foreignDividends - taxableForeign);

    const income = v.interest + v.localDividends + v.foreignDividends;
    const tax = interestTax + foreignTax + dividendsTax;
    const kept = income - tax;

    const table: CalculatorTable = {
      title: 'By type of income',
      columns: [
        { label: 'Income' },
        { label: 'Earned', format: 'currency' },
        { label: 'Exempt', format: 'currency' },
        { label: 'Tax', format: 'currency' },
        { label: 'Kept', format: 'currency' },
      ],
      rows: [['Interest', v.interest, exempt, interestTax, v.interest - interestTax]],
    };
    if (v.localDividends > 0) {
      table.rows.push([
        'Local dividends',
        v.localDividends,
        0,
        dividendsTax,
        v.localDividends - dividendsTax,
      ]);
    }
    if (v.foreignDividends > 0) {
      table.rows.push([
        'Foreign dividends',
        v.foreignDividends,
        foreignExempt,
        foreignTax,
        v.foreignDividends - foreignTax,
      ]);
    }
    table.rows.push(['Total', income, exempt + foreignExempt, tax, kept]);

    const notes = [
      `Figures for the ${TAX_YEAR.label} tax year. The first ${rands(exemptionLimit)} of local interest is exempt at this age (${rands(TAX_YEAR.interestExemption.under65)} under 65, ${rands(TAX_YEAR.interestExemption.from65)} from 65).`,
      'Interest above the exemption is added to taxable income and taxed at the rates that income reaches.',
      `Dividends tax of ${percentText(TAX_YEAR.dividendsTaxRate * 100)} is withheld from local dividends before they are paid. They are not taxed again.`,
    ];
    if (v.foreignDividends > 0) {
      notes.push(
        `25/45 of a foreign dividend is exempt and the rest is taxed as income, which caps the tax on it at ${percentText(TAX_YEAR.dividendsTaxRate * 100)}. Foreign tax already withheld can be claimed as a credit and is not deducted here.`,
      );
    }
    notes.push(
      'Interest and dividends earned inside a tax-free savings account or a retirement fund are not taxed and should be left out. Distributions from property companies (REITs) are taxed as income, not as dividends.',
    );

    return {
      headline: `Of ${rands(income)} of interest and dividends, ${rands(tax)} goes to tax and ${rands(kept)} is kept.${unused > 0 ? ` ${rands(unused)} of the interest exemption is unused.` : ''}`,
      figures: [
        {
          label: 'Tax on interest',
          value: interestTax,
          format: 'currency',
          meta: `${rands(exempt)} of interest is exempt`,
        },
        {
          label: 'Dividends tax',
          value: dividendsTax + foreignTax,
          format: 'currency',
          meta: v.foreignDividends > 0 ? 'Local and foreign dividends' : 'Withheld before payment',
        },
        { label: 'Total tax', value: tax, format: 'currency', tone: 'warn' },
        {
          label: 'Kept after tax',
          value: kept,
          format: 'currency',
          meta: `${percentText((kept / income) * 100)} of the income`,
          tone: 'ok',
        },
        {
          label: 'Interest exemption unused',
          value: unused,
          format: 'currency',
          meta:
            taxableInterest > 0
              ? `${rands(taxableInterest)} of interest is taxed`
              : 'Interest that could still be earned tax-free',
        },
      ],
      tables: [table],
      notes,
    };
  },
};
