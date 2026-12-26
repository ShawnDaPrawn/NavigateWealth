/**
 * The two provisional tax payments for an individual, from an estimate of the
 * year's taxable income, and how far the estimate can be out before the
 * under-estimation penalty applies.
 */
import { medicalSchemeCredit, normalTax, taxThreshold } from '../../tax/incomeTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface ProvisionalTaxValues {
  [key: string]: number | boolean;
  age: number;
  taxableIncome: number;
  medicalMembers: number;
  employeesTaxFirstHalf: number;
  employeesTaxYear: number;
  basicAmount: number;
  firstPaid: boolean;
  firstPaymentMade: number;
}

const P = TAX_YEAR.provisionalTax;

export const provisionalTaxCalculator: CalculatorDefinition<ProvisionalTaxValues> = {
  id: 'provisional-tax',
  title: 'Provisional tax',
  area: 'tax',
  summary: 'Estimates the two provisional tax payments for the year.',
  answers: 'What must I pay at the end of August and the end of February?',
  needs: [
    "An estimate of the year's taxable income",
    'PAYE an employer withholds, if any',
    'Taxable income on the last assessment',
  ],
  gives: [
    'First and second provisional payments',
    'Tax for the year on the estimate',
    'How far the estimate can be out before a penalty applies',
  ],
  fields: [
    {
      key: 'age',
      label: 'Age at the end of the tax year',
      kind: 'number',
      help: `On ${TAX_YEAR.endsOn}.`,
    },
    {
      key: 'taxableIncome',
      label: 'Estimated taxable income for the year',
      kind: 'currency',
      help: 'All income after deductions, with the taxable part of any capital gain.',
    },
    {
      key: 'medicalMembers',
      label: 'People on the medical scheme',
      kind: 'number',
      help: 'The taxpayer and dependants. 0 if the taxpayer pays for no scheme.',
    },
    {
      key: 'employeesTaxFirstHalf',
      label: 'PAYE withheld, March to August',
      kind: 'currency',
      group: 'Tax already withheld by an employer',
    },
    {
      key: 'employeesTaxYear',
      label: 'PAYE withheld for the full year',
      kind: 'currency',
      group: 'Tax already withheld by an employer',
    },
    {
      key: 'basicAmount',
      label: 'Taxable income on the last assessment',
      kind: 'currency',
      help: 'The basic amount, without any capital gain or lump sum. 0 if there is no assessment yet.',
    },
    {
      key: 'firstPaid',
      label: 'The first payment has been made',
      kind: 'toggle',
      help: 'For the second payment: what was paid in August is taken off, not a payment worked out again on this estimate.',
    },
    {
      key: 'firstPaymentMade',
      label: 'First payment made',
      kind: 'currency',
      visible: (v) => v.firstPaid === true,
    },
  ],
  defaults: {
    age: 45,
    taxableIncome: 900000,
    medicalMembers: 0,
    employeesTaxFirstHalf: 60000,
    employeesTaxYear: 120000,
    basicAmount: 0,
    firstPaid: false,
    firstPaymentMade: 0,
  },
  problem(v) {
    if (!isNumber(v.age) || v.age < 16 || v.age > 110) return 'Enter an age between 16 and 110.';
    if (!isNumber(v.taxableIncome) || v.taxableIncome <= 0) {
      return "Enter an estimate of the year's taxable income.";
    }
    if (!isNumber(v.medicalMembers) || v.medicalMembers < 0 || v.medicalMembers > 20) {
      return 'Enter between 0 and 20 people on the medical scheme.';
    }
    if (!isNumber(v.employeesTaxFirstHalf) || v.employeesTaxFirstHalf < 0) {
      return 'Enter PAYE of zero or more.';
    }
    if (!isNumber(v.employeesTaxYear) || v.employeesTaxYear < 0) {
      return 'Enter PAYE of zero or more.';
    }
    if (v.employeesTaxFirstHalf > v.employeesTaxYear) {
      return 'PAYE for the first six months cannot be more than PAYE for the year.';
    }
    if (!isNumber(v.basicAmount) || v.basicAmount < 0) {
      return 'Enter a last assessed taxable income of zero or more.';
    }
    if (v.firstPaid === true && (!isNumber(v.firstPaymentMade) || v.firstPaymentMade < 0)) {
      return 'Enter the first payment made, zero or more.';
    }
    return null;
  },
  compute(v) {
    const age = Math.round(v.age);
    const credits = medicalSchemeCredit(Math.round(v.medicalMembers));
    // Every step is in whole rands, so the table adds up as shown.
    const tax = Math.round(normalTax(v.taxableIncome, age, credits));
    const half = Math.round(tax / 2);
    const payeFirstHalf = Math.round(v.employeesTaxFirstHalf);
    const payeYear = Math.round(v.employeesTaxYear);
    // Once the first payment is made, the second takes off what was paid,
    // not a first payment worked out again on a later estimate.
    const paid = v.firstPaid === true;
    const first = paid ? Math.round(v.firstPaymentMade) : Math.max(0, half - payeFirstHalf);
    const second = Math.max(0, tax - payeYear - first);
    const provisional = first + second;
    const overpaid = Math.max(0, payeYear + first - tax);

    // Only extend the uninterrupted range into the 80% band when the
    // estimate is protected all the way to the threshold by either test.
    const atLeastBasic = v.basicAmount > 0 && v.taxableIncome >= v.basicAmount;
    const standardCover = v.taxableIncome / P.accuracy.standard;
    const reachesLargeTest = atLeastBasic || standardCover >= P.largeTaxpayerAbove;
    const coversUpTo = reachesLargeTest
      ? Math.max(P.largeTaxpayerAbove, v.taxableIncome / P.accuracy.large)
      : standardCover;

    const notes = [
      `Tax tables, rebates and medical credits for the ${TAX_YEAR.label} tax year.`,
      'The first payment is half the tax on the estimate for the full year, less PAYE for the first six months. The second is the tax for the full year, less PAYE for the year and the first payment.',
      'The first payment is due by the end of August and the second by the end of February, or the last business day before it. A third, voluntary payment by the end of September avoids interest on any shortfall.',
      `A second estimate under ${percentText(P.accuracy.standard * 100)} of the actual taxable income, and under the basic amount, attracts a penalty of ${percentText(P.underestimationPenaltyRate * 100)} of the tax short-paid. Above an actual taxable income of ${rands(P.largeTaxpayerAbove)} the estimate must reach ${percentText(P.accuracy.large * 100)} of it, and the basic amount no longer protects.`,
      `A late payment attracts a ${percentText(P.latePaymentPenaltyRate * 100)} penalty, and interest runs on it.`,
    ];
    if (atLeastBasic && v.taxableIncome <= P.largeTaxpayerAbove) {
      notes.push(
        `The estimate is at least the basic amount of ${rands(v.basicAmount)}, so no under-estimation penalty applies unless the actual taxable income passes ${rands(P.largeTaxpayerAbove)}.`,
      );
    }
    if (v.taxableIncome <= taxThreshold(age)) {
      notes.push(
        `The estimate is under the tax threshold of ${rands(taxThreshold(age))} for this age, so no provisional tax is payable.`,
      );
    }
    notes.push(
      `Someone who carries on no business pays no provisional tax where interest, dividends, rent and remuneration from an unregistered employer together are ${rands(P.passiveIncomeExemption)} or less in the year.`,
    );
    if (overpaid > 0) {
      notes.push(
        `PAYE and the first payment already come to ${rands(overpaid)} more than the tax on the estimate. It is refunded on assessment.`,
      );
    }

    return {
      headline:
        tax === 0
          ? `On an estimated taxable income of ${rands(v.taxableIncome)}, no tax is payable for the year, so no provisional payment is needed.`
          : provisional === 0
            ? `On an estimated taxable income of ${rands(v.taxableIncome)}, PAYE covers the year's tax of ${rands(tax)} and no provisional payment is needed.`
            : paid
              ? `On an estimated taxable income of ${rands(v.taxableIncome)}, with ${rands(first)} paid in August, the second payment is ${rands(second)}.`
              : `On an estimated taxable income of ${rands(v.taxableIncome)}, the first payment is ${rands(first)} and the second is ${rands(second)}.`,
      figures: [
        {
          label: 'First payment, end of August',
          value: first,
          format: 'currency',
          tone: paid ? 'neutral' : 'warn',
          meta: paid ? 'Already paid' : undefined,
        },
        {
          label: 'Second payment, end of February',
          value: second,
          format: 'currency',
          tone: 'warn',
        },
        { label: 'Tax for the year on the estimate', value: tax, format: 'currency' },
        { label: 'PAYE for the year', value: payeYear, format: 'currency' },
        {
          label: 'Actual income the estimate covers',
          value: coversUpTo,
          format: 'currency',
          meta:
            atLeastBasic && coversUpTo === P.largeTaxpayerAbove
              ? 'The estimate meets the basic amount'
              : `The estimate is ${percentText((reachesLargeTest ? P.accuracy.large : P.accuracy.standard) * 100)} of this`,
        },
      ],
      tables: [
        {
          title: 'How the payments are worked out',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ...(paid
              ? []
              : ([
                  ['Tax for the year on the estimate', tax],
                  ['Half of it', half],
                  ['Less: PAYE, March to August', -payeFirstHalf],
                  ['First payment', first],
                ] as [string, number][])),
            ['Tax for the year on the estimate', tax],
            ['Less: PAYE for the year', -payeYear],
            [paid ? 'Less: first payment made' : 'Less: first payment', -first],
            ['Second payment', second],
          ],
        },
      ],
      notes,
    };
  },
};
