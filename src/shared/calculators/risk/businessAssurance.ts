/**
 * Cover a business needs on an owner or a key person: to buy a deceased
 * owner's share, to replace the profit a key person brings in, and to settle
 * the debts an owner has stood surety for.
 */
import type { CalculatorDefinition } from '../types';
import { isNumber, percentProblem, percentText, rands } from '../maths';

export interface BusinessAssuranceValues {
  [key: string]: number;
  businessValue: number;
  ownershipShare: number;
  buyAndSellCover: number;
  profitFromKeyPerson: number;
  yearsToReplace: number;
  recruitmentCost: number;
  keyPersonCover: number;
  guaranteedDebt: number;
  loanAccount: number;
  contingentCover: number;
}

const BUY = 'Buy and sell';
const KEY = 'Key person';
const DEBT = 'Contingent liability';

export const businessAssuranceCalculator: CalculatorDefinition<BusinessAssuranceValues> = {
  id: 'business-assurance',
  title: 'Business assurance',
  area: 'risk',
  summary: 'Sizes buy-and-sell, key person and contingent liability cover for a business.',
  answers: 'What cover does the business need if an owner dies or cannot work?',
  needs: [
    "The value of the business and the owner's share",
    'The profit a key person brings in, and how long a replacement takes',
    'Business debts an owner has guaranteed, and loan accounts',
    'Cover already in place for each',
  ],
  gives: [
    'Buy-and-sell, key person and contingent liability cover needed',
    'The shortfall on each',
    'Total cover to arrange',
  ],
  fields: [
    { key: 'businessValue', label: 'Value of the business', kind: 'currency', group: BUY },
    { key: 'ownershipShare', label: "This owner's share", kind: 'percent', group: BUY },
    { key: 'buyAndSellCover', label: 'Buy-and-sell cover in place', kind: 'currency', group: BUY },
    {
      key: 'profitFromKeyPerson',
      label: 'Yearly profit that depends on the key person',
      kind: 'currency',
      group: KEY,
    },
    {
      key: 'yearsToReplace',
      label: 'Years to replace and train a successor',
      kind: 'number',
      unit: 'years',
      decimals: 1,
      group: KEY,
    },
    { key: 'recruitmentCost', label: 'Cost of recruiting one', kind: 'currency', group: KEY },
    { key: 'keyPersonCover', label: 'Key person cover in place', kind: 'currency', group: KEY },
    {
      key: 'guaranteedDebt',
      label: 'Business debt the owner stands surety for',
      kind: 'currency',
      group: DEBT,
    },
    {
      key: 'loanAccount',
      label: "Owner's loan account in the business",
      kind: 'currency',
      group: DEBT,
      help: 'What the business owes the owner, which the estate will call up.',
    },
    {
      key: 'contingentCover',
      label: 'Contingent liability cover in place',
      kind: 'currency',
      group: DEBT,
    },
  ],
  defaults: {
    businessValue: 12000000,
    ownershipShare: 50,
    buyAndSellCover: 3000000,
    profitFromKeyPerson: 1500000,
    yearsToReplace: 2,
    recruitmentCost: 300000,
    keyPersonCover: 0,
    guaranteedDebt: 2000000,
    loanAccount: 500000,
    contingentCover: 0,
  },
  problem(v) {
    const amounts = [
      v.businessValue,
      v.buyAndSellCover,
      v.profitFromKeyPerson,
      v.recruitmentCost,
      v.keyPersonCover,
      v.guaranteedDebt,
      v.loanAccount,
      v.contingentCover,
    ];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (!isNumber(v.yearsToReplace) || v.yearsToReplace < 0 || v.yearsToReplace > 10) {
      return 'Enter between 0 and 10 years to replace the key person.';
    }
    const share = percentProblem(v.ownershipShare, 'a share', 0, 100);
    if (share) return share;
    if (v.businessValue + v.profitFromKeyPerson + v.guaranteedDebt + v.loanAccount <= 0) {
      return 'Enter the value of the business, the profit at risk or the debt guaranteed.';
    }
    return null;
  },
  compute(v) {
    const buyNeed = v.businessValue * (v.ownershipShare / 100);
    const keyNeed = v.profitFromKeyPerson * v.yearsToReplace + v.recruitmentCost;
    const debtNeed = v.guaranteedDebt + v.loanAccount;
    const lines = [
      { label: 'Buy and sell', need: buyNeed, cover: v.buyAndSellCover },
      { label: 'Key person', need: keyNeed, cover: v.keyPersonCover },
      { label: 'Contingent liability', need: debtNeed, cover: v.contingentCover },
    ].map((line) => ({ ...line, shortfall: Math.max(0, line.need - line.cover) }));
    const totalNeed = lines.reduce((sum, line) => sum + line.need, 0);
    const totalCover = lines.reduce((sum, line) => sum + line.cover, 0);
    const totalShortfall = lines.reduce((sum, line) => sum + line.shortfall, 0);

    return {
      headline:
        totalShortfall > 0
          ? `The business needs ${rands(totalNeed)} of cover on this person and has ${rands(totalCover)}: ${rands(totalShortfall)} is still to arrange.`
          : `The business needs ${rands(totalNeed)} of cover on this person and has ${rands(totalCover)}, which covers each need.`,
      figures: [
        {
          label: 'Cover still to arrange',
          value: totalShortfall,
          format: 'currency',
          tone: totalShortfall > 0 ? 'bad' : 'ok',
        },
        {
          label: 'Buy-and-sell cover needed',
          value: buyNeed,
          format: 'currency',
          meta: `${percentText(v.ownershipShare)} of the business`,
        },
        { label: 'Key person cover needed', value: keyNeed, format: 'currency' },
        { label: 'Contingent liability cover needed', value: debtNeed, format: 'currency' },
      ],
      tables: [
        {
          title: 'Cover by need',
          columns: [
            { label: 'Cover' },
            { label: 'Needed', format: 'currency' },
            { label: 'In place', format: 'currency' },
            { label: 'Shortfall', format: 'currency' },
          ],
          rows: [
            ...lines.map((line) => [line.label, line.need, line.cover, line.shortfall]),
            ['Total', totalNeed, totalCover, totalShortfall],
          ],
        },
      ],
      notes: [
        'Buy and sell: the other owners insure this owner for the value of the share, so they can buy it from the estate at an agreed price and the family is paid in cash. It needs a signed agreement that fixes how the business is valued.',
        'Key person: the business insures the person for the profit it would lose while a successor is found and trained, with the cost of recruiting one.',
        "Contingent liability: cover that settles the debts the owner has guaranteed and repays the owner's loan account, so creditors do not claim against the estate or the remaining owners.",
        'A shortfall on one cover is not offset by more than enough on another: each policy has its own owner and its own purpose.',
        'How the premiums and the proceeds are taxed, and whether the proceeds count for estate duty, depends on who owns each policy and how the agreement is worded.',
      ],
    };
  },
};
