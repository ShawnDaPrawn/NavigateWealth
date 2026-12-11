/**
 * Donations tax on a gift, after the yearly exemption, at 20% and at 25% once
 * the donor's lifetime donations pass the higher-rate mark.
 */
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, percentText, rands } from '../maths';

export interface DonationsTaxValues {
  [key: string]: number | string | boolean;
  donor: string;
  casualGift: boolean;
  donation: number;
  earlierThisYear: number;
  lifetimeTaxable: number;
}

const D = TAX_YEAR.donationsTax;
const individual = (v: DonationsTaxValues) => v.donor === 'individual';

export const donationsTaxCalculator: CalculatorDefinition<DonationsTaxValues> = {
  id: 'donations-tax',
  title: 'Donations tax',
  area: 'tax',
  summary: 'Works out donations tax after the annual exemption.',
  answers: 'How much can I give away, and what does the tax come to?',
  needs: [
    'The amount being donated',
    'Donations already made this tax year',
    'Taxable donations made since 1 March 2018, for a large donor',
  ],
  gives: [
    'Exemption used and what is left of it',
    'Donations tax',
    'What the gift costs the donor in all',
  ],
  fields: [
    {
      key: 'donor',
      label: 'Who is donating',
      kind: 'select',
      options: [
        { value: 'individual', label: 'An individual' },
        { value: 'entity', label: 'A company or a trust' },
      ],
    },
    {
      key: 'casualGift',
      label: 'This is a casual gift',
      kind: 'toggle',
      help: 'A company or a trust has an exemption only for casual gifts. Any other donation is taxed in full.',
      visible: (v) => !individual(v),
    },
    { key: 'donation', label: 'This donation', kind: 'currency' },
    {
      key: 'earlierThisYear',
      label: 'Other donations this tax year',
      kind: 'currency',
      help: 'They use the exemption first. Leave out gifts to a spouse or a public benefit organisation.',
    },
    {
      key: 'lifetimeTaxable',
      label: 'Taxable donations since 1 March 2018',
      kind: 'currency',
      help: `Before this tax year. Only matters near ${rands(D.higherRateAbove)}.`,
    },
  ],
  defaults: {
    donor: 'individual',
    casualGift: false,
    donation: 500000,
    earlierThisYear: 0,
    lifetimeTaxable: 0,
  },
  problem(v) {
    if (!isNumber(v.donation) || v.donation <= 0) return 'Enter the amount being donated.';
    if (!isNumber(v.earlierThisYear) || v.earlierThisYear < 0) {
      return 'Enter other donations of zero or more.';
    }
    if (!isNumber(v.lifetimeTaxable) || v.lifetimeTaxable < 0) {
      return 'Enter earlier taxable donations of zero or more.';
    }
    return null;
  },
  compute(v) {
    const exemption = individual(v)
      ? D.annualExemption
      : v.casualGift === true
        ? D.casualGiftExemption
        : 0;
    const exemptionLeft = Math.max(0, exemption - v.earlierThisYear);
    const exempt = Math.min(v.donation, exemptionLeft);
    const taxable = v.donation - exempt;

    // Earlier donations this year above the exemption were already taxable.
    const before = v.lifetimeTaxable + Math.max(0, v.earlierThisYear - exemption);
    const roomAtLowerRate = Math.max(0, D.higherRateAbove - before);
    const atLowerRate = Math.min(taxable, roomAtLowerRate);
    const atHigherRate = taxable - atLowerRate;
    const tax = atLowerRate * D.rate + atHigherRate * D.higherRate;
    const stillExempt = exemptionLeft - exempt;

    const notes = [
      `Rates and exemptions for the ${TAX_YEAR.label} tax year.`,
      individual(v)
        ? `An individual can donate ${rands(exemption)} in a tax year free of donations tax. A married couple each have the exemption.`
        : `A company or a trust has no general exemption: only casual gifts of up to ${rands(D.casualGiftExemption)} in a tax year are free of donations tax.`,
      `The rate is ${percentText(D.rate * 100)}, and ${percentText(D.higherRate * 100)} on taxable donations above ${rands(D.higherRateAbove)} in total since 1 March 2018.`,
      'Donations between spouses and to approved public benefit organisations are exempt and are not counted here.',
      'The donor pays the tax, by the end of the month after the donation. If the donor does not pay, the person who received the gift is also liable.',
    ];

    return {
      headline:
        tax === 0
          ? `The donation of ${rands(v.donation)} is inside the exemption, so no donations tax is payable.${stillExempt > 0 ? ` ${rands(stillExempt)} of the exemption is left for this tax year.` : ''}`
          : `Donations tax on ${rands(v.donation)} is ${rands(tax)}, so the gift costs the donor ${rands(v.donation + tax)} in all.`,
      figures: [
        { label: 'Donations tax', value: tax, format: 'currency', tone: tax > 0 ? 'warn' : 'ok' },
        { label: 'Covered by the exemption', value: exempt, format: 'currency' },
        { label: 'Taxable donation', value: taxable, format: 'currency' },
        { label: 'Cost to the donor', value: v.donation + tax, format: 'currency' },
        {
          label: 'Exemption left this tax year',
          value: stillExempt,
          format: 'currency',
        },
      ],
      tables: [
        {
          title: 'How the tax is worked out',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['This donation', v.donation],
            ['Less: exemption', -exempt],
            ['Taxable donation', taxable],
            [`Tax at ${percentText(D.rate * 100)}`, atLowerRate * D.rate],
            ...(atHigherRate > 0
              ? [
                  [
                    `Tax at ${percentText(D.higherRate * 100)} on ${rands(atHigherRate)}`,
                    atHigherRate * D.higherRate,
                  ] as [string, number],
                ]
              : []),
            ['Donations tax', tax],
          ],
        },
      ],
      notes,
    };
  },
};
