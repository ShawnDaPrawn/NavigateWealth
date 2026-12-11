/**
 * The cash a family needs in the weeks after a death, before the estate or
 * the life cover pays anything out.
 */
import type { CalculatorDefinition } from '../types';
import { isNumber, rands } from '../maths';

export interface FuneralCoverValues {
  [key: string]: number;
  funeral: number;
  memorial: number;
  gathering: number;
  monthlyExpenses: number;
  monthsToBridge: number;
  funeralCover: number;
  accessibleCash: number;
}

const COSTS = 'Costs straight after the death';
const BRIDGE = 'Living costs until the estate pays out';
const IN_PLACE = 'What is in place';

export const funeralCoverCalculator: CalculatorDefinition<FuneralCoverValues> = {
  id: 'funeral-cover',
  title: 'Funeral and final expenses',
  area: 'risk',
  summary: 'Estimates the cash a family needs straight after a death.',
  answers: 'How much cash will my family need in the first weeks?',
  needs: [
    'What the funeral, the memorial and the gathering cost',
    'Monthly household expenses',
    'Funeral cover and cash the family can reach',
  ],
  gives: [
    'Cash needed straight away',
    'The shortfall after funeral cover and cash',
    'The need, item by item',
  ],
  fields: [
    {
      key: 'funeral',
      label: 'Funeral, burial or cremation',
      kind: 'currency',
      group: COSTS,
    },
    { key: 'memorial', label: 'Tombstone or memorial', kind: 'currency', group: COSTS },
    {
      key: 'gathering',
      label: 'Catering, transport and family travel',
      kind: 'currency',
      group: COSTS,
    },
    {
      key: 'monthlyExpenses',
      label: 'Household expenses a month',
      kind: 'currency',
      group: BRIDGE,
    },
    {
      key: 'monthsToBridge',
      label: 'Months to cover',
      kind: 'number',
      unit: 'months',
      group: BRIDGE,
      help: 'Bank accounts are frozen until an executor is appointed, which takes weeks or months.',
    },
    { key: 'funeralCover', label: 'Funeral cover', kind: 'currency', group: IN_PLACE },
    {
      key: 'accessibleCash',
      label: "Cash in the family's own names",
      kind: 'currency',
      group: IN_PLACE,
      help: "Not money in the client's own accounts.",
    },
  ],
  defaults: {
    funeral: 45000,
    memorial: 20000,
    gathering: 25000,
    monthlyExpenses: 35000,
    monthsToBridge: 3,
    funeralCover: 50000,
    accessibleCash: 30000,
  },
  problem(v) {
    const amounts = [
      v.funeral,
      v.memorial,
      v.gathering,
      v.monthlyExpenses,
      v.funeralCover,
      v.accessibleCash,
    ];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (!isNumber(v.monthsToBridge) || v.monthsToBridge < 0 || v.monthsToBridge > 24) {
      return 'Enter between 0 and 24 months.';
    }
    if (v.funeral + v.memorial + v.gathering + v.monthlyExpenses * v.monthsToBridge <= 0) {
      return 'Enter the funeral costs or the household expenses.';
    }
    return null;
  },
  compute(v) {
    const months = Math.round(v.monthsToBridge);
    const ceremony = v.funeral + v.memorial + v.gathering;
    const living = v.monthlyExpenses * months;
    const need = ceremony + living;
    const inPlace = v.funeralCover + v.accessibleCash;
    const shortfall = Math.max(0, need - inPlace);
    const surplus = Math.max(0, inPlace - need);
    const when =
      months === 0
        ? 'for the funeral'
        : `in the first ${months === 1 ? 'month' : `${months} months`}`;

    return {
      headline:
        shortfall > 0
          ? `The family needs ${rands(need)} in cash ${when} and can reach ${rands(inPlace)}: ${rands(shortfall)} short.`
          : `The family needs ${rands(need)} in cash ${when} and can reach ${rands(inPlace)}, which covers it.`,
      figures: [
        // One label whatever the answer, so saved scenarios line up.
        {
          label: 'Cash shortfall',
          value: shortfall,
          format: 'currency',
          tone: shortfall > 0 ? 'bad' : 'ok',
          meta: shortfall > 0 ? undefined : `${rands(surplus)} to spare`,
        },
        { label: 'Cash needed', value: need, format: 'currency' },
        { label: 'Funeral and memorial', value: ceremony, format: 'currency' },
        {
          label: 'Living costs to bridge',
          value: living,
          format: 'currency',
          meta: `${months} ${months === 1 ? 'month' : 'months'} of expenses`,
        },
        { label: 'Cover and cash in place', value: inPlace, format: 'currency' },
      ],
      tables: [
        {
          title: 'The cash needed',
          columns: [{ label: 'Item' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Funeral, burial or cremation', v.funeral],
            ['Tombstone or memorial', v.memorial],
            ['Catering, transport and family travel', v.gathering],
            [`Household expenses for ${months} ${months === 1 ? 'month' : 'months'}`, living],
            ['Cash needed', need],
            ['Less: funeral cover', -v.funeralCover],
            ["Less: cash in the family's own names", -v.accessibleCash],
            shortfall > 0 ? ['Shortfall', shortfall] : ['Cash to spare', surplus],
          ],
        },
      ],
      notes: [
        'Funeral cover pays within days, without waiting for the estate. Life cover with a named beneficiary usually pays within weeks; cover paid to the estate waits for the executor.',
        "The client's own bank accounts are frozen at death and released only once an executor is appointed, so they are not counted.",
        "Costs are in today's money. They rise each year, so cover that increases yearly keeps pace.",
      ],
    };
  },
};
