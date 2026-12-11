/**
 * Medical tax credits for the year: the scheme fees credit and the additional
 * credit for contributions and expenses the scheme did not cover. The same
 * two functions the Tax Planning FNA uses.
 */
import { additionalMedicalCredit, medicalSchemeCredit, normalTax } from '../../tax/incomeTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface MedicalCreditsValues {
  [key: string]: number | boolean;
  age: number;
  hasDisability: boolean;
  members: number;
  monthlyContribution: number;
  outOfPocket: number;
  taxableIncome: number;
}

const M = TAX_YEAR.medical;

function headlineFor(c: {
  total: number;
  saved: number;
  lost: number;
  schemeCredit: number;
  additional: number;
}): string {
  if (c.total === 0) return 'No medical tax credit is due on these figures.';
  if (c.saved === 0) {
    return `Medical tax credits come to ${rands(c.total)}, but at this income there is no tax to set them against, so they save nothing.`;
  }
  if (c.lost > 0) {
    return `Medical tax credits come to ${rands(c.total)}, but the year's tax is ${rands(c.saved)}: that is what they save, and the other ${rands(c.lost)} is lost.`;
  }
  return c.additional > 0
    ? `Medical tax credits take ${rands(c.total)} off the year's tax: ${rands(c.schemeCredit)} for the scheme and ${rands(c.additional)} for the additional expenses.`
    : `Medical tax credits take ${rands(c.total)} off the year's tax, all of it the scheme fees credit.`;
}

export const medicalCreditsCalculator: CalculatorDefinition<MedicalCreditsValues> = {
  id: 'medical-credits',
  title: 'Medical tax credits',
  area: 'tax',
  summary: 'Works out medical scheme and additional medical expense tax credits.',
  answers: 'How much tax do my medical aid and medical bills save me?',
  needs: [
    'Age, and whether anyone in the family has a disability',
    'People on the medical scheme and the monthly contribution',
    'Medical expenses the scheme did not pay',
    'Taxable income for the year',
  ],
  gives: [
    'Medical scheme fees credit',
    'Additional medical expenses credit',
    'Total tax saved in the year and a month',
  ],
  fields: [
    {
      key: 'age',
      label: 'Age at the end of the tax year',
      kind: 'number',
      help: `On ${TAX_YEAR.endsOn}. The additional credit is larger from 65.`,
    },
    {
      key: 'hasDisability',
      label: 'The taxpayer, spouse or a child has a disability',
      kind: 'toggle',
    },
    {
      key: 'members',
      label: 'People on the medical scheme',
      kind: 'number',
      help: 'The taxpayer and dependants.',
    },
    {
      key: 'monthlyContribution',
      label: 'Monthly scheme contribution',
      kind: 'currency',
      help: "What the taxpayer pays, with any part an employer pays on the taxpayer's behalf.",
    },
    {
      key: 'outOfPocket',
      label: 'Medical expenses not paid by the scheme, for the year',
      kind: 'currency',
    },
    { key: 'taxableIncome', label: 'Taxable income for the year', kind: 'currency' },
  ],
  defaults: {
    age: 40,
    hasDisability: false,
    members: 3,
    monthlyContribution: 6000,
    outOfPocket: 30000,
    taxableIncome: 600000,
  },
  problem(v) {
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    if (!isNumber(v.members) || v.members < 0 || v.members > 20) {
      return 'Enter between 0 and 20 people on the medical scheme.';
    }
    if (!isNumber(v.monthlyContribution) || v.monthlyContribution < 0) {
      return 'Enter a contribution of zero or more.';
    }
    if (!isNumber(v.outOfPocket) || v.outOfPocket < 0) return 'Enter expenses of zero or more.';
    if (!isNumber(v.taxableIncome) || v.taxableIncome < 0) {
      return 'Enter a taxable income of zero or more.';
    }
    if (v.members === 0 && v.outOfPocket === 0) {
      return 'Enter the people on the scheme or the expenses paid.';
    }
    if (v.members === 0 && v.monthlyContribution > 0) {
      return 'Enter the people the contribution covers.';
    }
    // The scheme credit is for fees paid: members with no contribution earn none.
    if (v.members > 0 && v.monthlyContribution === 0) {
      return 'Enter the monthly scheme contribution.';
    }
    return null;
  },
  compute(v) {
    const age = Math.round(v.age);
    const members = Math.round(v.members);
    const contributions = v.monthlyContribution * 12;
    const schemeCredit = medicalSchemeCredit(members);
    const older = age >= 65 || v.hasDisability;
    const a = M.additionalCredit;
    const multiple = older ? a.contributionMultipleFrom65OrDisabled : a.contributionMultipleUnder65;
    const creditRate = older ? a.rateFrom65OrDisabled : a.rateUnder65;
    const excessContributions = Math.max(0, contributions - multiple * schemeCredit);
    const incomeThreshold = older ? 0 : a.taxableIncomeThreshold * v.taxableIncome;
    const additional = additionalMedicalCredit({
      age,
      hasDisability: v.hasDisability,
      contributions,
      outOfPocket: v.outOfPocket,
      schemeCredit,
      taxableIncome: v.taxableIncome,
    });
    const total = schemeCredit + additional;
    // A credit takes tax to nothing and no further: the rest of it is lost.
    const saved = Math.min(total, normalTax(v.taxableIncome, age));
    const lost = total - saved;
    const qualifying = Math.max(0, excessContributions + v.outOfPocket - incomeThreshold);

    const notes = [
      `Credits for the ${TAX_YEAR.label} tax year: ${rands(M.schemeCredit.mainMember)} a month for the main member, ${rands(M.schemeCredit.firstDependant)} for the first dependant and ${rands(M.schemeCredit.additionalDependant)} for each further dependant.`,
      older
        ? `From 65, or where the taxpayer, spouse or a child has a disability, the additional credit is ${percentText(creditRate * 100)} of the contributions above ${multiple} times the scheme credit, plus the expenses the scheme did not pay.`
        : `Under 65, the additional credit is ${percentText(creditRate * 100)} of the contributions above ${multiple} times the scheme credit plus the expenses the scheme did not pay, less ${percentText(a.taxableIncomeThreshold * 100)} of taxable income.`,
      'A credit reduces the tax itself, not taxable income. It can reduce tax to nothing but is not paid out, and what is not used is lost.',
      'An employer usually takes the scheme fees credit into account in monthly PAYE. The additional credit is claimed on the tax return, with invoices and proof of payment kept for five years.',
    ];
    if (!older && additional === 0 && v.outOfPocket > 0) {
      const shortfall = incomeThreshold - excessContributions - v.outOfPocket;
      notes.push(
        `No additional credit on these figures: the expenses would have to be ${rands(shortfall)} higher before any of them count.`,
      );
    }

    return {
      headline: headlineFor({ total, saved, lost, schemeCredit, additional }),
      figures: [
        { label: 'Total medical tax credits', value: total, format: 'currency' },
        { label: 'Tax saved in the year', value: saved, format: 'currency', tone: 'ok' },
        { label: 'Tax saved a month', value: saved / 12, format: 'currency' },
        { label: 'Scheme fees credit', value: schemeCredit, format: 'currency' },
        { label: 'Additional medical expenses credit', value: additional, format: 'currency' },
        ...(lost > 0
          ? [
              {
                label: 'Credit that cannot be used',
                value: lost,
                format: 'currency' as const,
                tone: 'warn' as const,
                meta: 'More than the tax for the year',
              },
            ]
          : []),
      ],
      tables: [
        {
          title: 'How the additional credit is worked out',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Scheme contributions for the year', contributions],
            [`Less: ${multiple} times the scheme fees credit`, -(multiple * schemeCredit)],
            ['Contributions that count', excessContributions],
            ['Add: expenses not paid by the scheme', v.outOfPocket],
            ...(older
              ? []
              : [
                  [
                    `Less: ${percentText(a.taxableIncomeThreshold * 100)} of taxable income`,
                    -incomeThreshold,
                  ] as [string, number],
                ]),
            ['Amount the credit is worked on', qualifying],
            [`Additional credit at ${percentText(creditRate * 100)}`, additional],
          ],
        },
      ],
      notes,
    };
  },
};
