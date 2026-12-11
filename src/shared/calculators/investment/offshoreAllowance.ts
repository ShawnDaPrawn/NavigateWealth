/**
 * The two offshore allowances an adult has in a calendar year, what has been
 * used, and how a planned transfer fits into what is left.
 */
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, rands } from '../maths';

export interface OffshoreAllowanceValues {
  [key: string]: number;
  discretionaryUsed: number;
  foreignInvestmentUsed: number;
  plannedTransfer: number;
  adults: number;
}

const X = TAX_YEAR.exchangeControl;
const USED = 'Used so far this calendar year';

export const offshoreAllowanceCalculator: CalculatorDefinition<OffshoreAllowanceValues> = {
  id: 'offshore-allowance',
  title: 'Offshore allowance',
  area: 'investment',
  summary: 'Tracks the discretionary and foreign investment allowances used in a year.',
  answers: 'How much more can I move offshore this year, and what do I need to do it?',
  needs: [
    'What has gone abroad this calendar year, with and without tax clearance',
    'The amount to be transferred now',
    'How many adults are transferring',
  ],
  gives: [
    'What is left of each allowance',
    'How the planned transfer splits between them',
    'Anything that needs Reserve Bank approval',
  ],
  fields: [
    {
      key: 'discretionaryUsed',
      label: 'Without tax clearance',
      kind: 'currency',
      group: USED,
      help: 'Travel, gifts, card spending abroad and investment under the discretionary allowance, for everyone counted below.',
    },
    {
      key: 'foreignInvestmentUsed',
      label: 'With a tax compliance PIN',
      kind: 'currency',
      group: USED,
    },
    { key: 'plannedTransfer', label: 'Amount to transfer now', kind: 'currency' },
    {
      key: 'adults',
      label: 'Adults transferring',
      kind: 'number',
      help: 'Each adult has both allowances. 2 for a couple who each transfer in their own name.',
    },
  ],
  defaults: {
    discretionaryUsed: 250000,
    foreignInvestmentUsed: 0,
    plannedTransfer: 3000000,
    adults: 1,
  },
  problem(v) {
    const amounts = [v.discretionaryUsed, v.foreignInvestmentUsed, v.plannedTransfer];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (!isNumber(v.adults) || v.adults < 1 || v.adults > 6) return 'Enter between 1 and 6 adults.';
    return null;
  },
  compute(v) {
    const adults = Math.round(v.adults);
    const discretionary = X.singleDiscretionaryAllowance * adults;
    const foreignInvestment = X.foreignInvestmentAllowance * adults;
    const discretionaryLeft = Math.max(0, discretionary - v.discretionaryUsed);
    const foreignLeft = Math.max(0, foreignInvestment - v.foreignInvestmentUsed);
    const underDiscretionary = Math.min(v.plannedTransfer, discretionaryLeft);
    const underForeign = Math.min(v.plannedTransfer - underDiscretionary, foreignLeft);
    const needsApproval = v.plannedTransfer - underDiscretionary - underForeign;
    const who = adults === 1 ? 'An adult' : `${adults} adults together`;

    return {
      headline:
        v.plannedTransfer === 0
          ? `${rands(discretionaryLeft)} can still go abroad this year without tax clearance and ${rands(foreignLeft)} with it.`
          : needsApproval > 0
            ? `Of the ${rands(v.plannedTransfer)} transfer, ${rands(underDiscretionary)} fits the discretionary allowance and ${rands(underForeign)} the foreign investment allowance. The other ${rands(needsApproval)} needs Reserve Bank approval.`
            : underForeign > 0
              ? `Of the ${rands(v.plannedTransfer)} transfer, ${rands(underDiscretionary)} fits the discretionary allowance and ${rands(underForeign)} needs a tax compliance PIN under the foreign investment allowance.`
              : `The ${rands(v.plannedTransfer)} transfer fits the discretionary allowance: no tax clearance is needed.`,
      figures: [
        { label: 'Discretionary allowance left', value: discretionaryLeft, format: 'currency' },
        { label: 'Foreign investment allowance left', value: foreignLeft, format: 'currency' },
        {
          label: 'Transfer without tax clearance',
          value: underDiscretionary,
          format: 'currency',
          tone: 'ok',
        },
        {
          label: 'Transfer needing a tax compliance PIN',
          value: underForeign,
          format: 'currency',
          tone: underForeign > 0 ? 'warn' : 'neutral',
        },
        {
          label: 'Transfer needing Reserve Bank approval',
          value: needsApproval,
          format: 'currency',
          tone: needsApproval > 0 ? 'bad' : 'neutral',
        },
      ],
      tables: [
        {
          title: 'The allowances this calendar year',
          columns: [
            { label: 'Allowance' },
            { label: 'Limit', format: 'currency' },
            { label: 'Used', format: 'currency' },
            { label: 'This transfer', format: 'currency' },
            { label: 'Left after it', format: 'currency' },
          ],
          rows: [
            [
              'Single discretionary',
              discretionary,
              v.discretionaryUsed,
              underDiscretionary,
              discretionaryLeft - underDiscretionary,
            ],
            [
              'Foreign investment',
              foreignInvestment,
              v.foreignInvestmentUsed,
              underForeign,
              foreignLeft - underForeign,
            ],
          ],
        },
      ],
      notes: [
        `${who} can send ${rands(discretionary)} abroad in a calendar year under the single discretionary allowance, for any purpose and without tax clearance, and a further ${rands(foreignInvestment)} under the foreign investment allowance with a tax compliance PIN from SARS.`,
        'Both run from 1 January to 31 December, not the tax year, and what is not used does not carry forward.',
        'The discretionary allowance covers travel, gifts, maintenance and card spending abroad as well as investment, so those reduce what can be invested under it.',
        'Above the foreign investment allowance, the bank applies to the Reserve Bank with the SARS clearance before any money moves.',
        "An allowance belongs to one person: a transfer must come from that person's own money and go to an account in that person's name.",
      ],
    };
  },
};
