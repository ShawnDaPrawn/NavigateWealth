/**
 * The cash an estate must find (debts, costs, tax, duty and cash bequests)
 * against the cash it has, and the life cover that would close a shortfall.
 */
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import { isNumber, percentProblem, percentText, rands } from '../maths';
import { DEFAULT_EXECUTOR_FEE_PERCENT, summariseEstate } from './estateMaths';

export interface EstateLiquidityValues {
  [key: string]: number;
  assets: number;
  liquidAssets: number;
  lifeCoverToEstate: number;
  policiesToBeneficiaries: number;
  liabilities: number;
  capitalGainsTax: number;
  otherCosts: number;
  executorFeePercent: number;
  cashBequests: number;
  toSpouse: number;
  portedAbatement: number;
}

const HAS = 'What the estate has';
const OWES = 'What the estate must pay';

interface Position {
  required: number;
  available: number;
  executorFee: number;
  duty: number;
}

/** The estate's cash position with `extraCover` more life cover paid to it. */
function position(v: EstateLiquidityValues, extraCover = 0): Position {
  const cover = v.lifeCoverToEstate + extraCover;
  const estate = summariseEstate({
    assets: v.assets + cover,
    policiesToBeneficiaries: v.policiesToBeneficiaries,
    liabilities: v.liabilities + v.capitalGainsTax,
    otherCosts: v.otherCosts,
    executorFeePercent: v.executorFeePercent,
    deductibleBequests: v.toSpouse,
    portedAbatement: v.portedAbatement,
  });
  const duty = estate.duty.total;
  return {
    required:
      v.liabilities + v.capitalGainsTax + v.otherCosts + estate.executorFee + duty + v.cashBequests,
    available: v.liquidAssets + cover,
    executorFee: estate.executorFee,
    duty,
  };
}

/**
 * The extra life cover, paid to the estate, that brings the shortfall to
 * nothing. Cover paid to the estate is itself subject to the executor's fee
 * and to duty, so more than the shortfall is needed.
 */
export function coverToCloseShortfall(v: EstateLiquidityValues): number {
  const gap = (extra: number) => {
    const p = position(v, extra);
    return p.required - p.available;
  };
  const shortfall = gap(0);
  if (shortfall <= 0) return 0;
  let low = shortfall;
  let high = shortfall * 2;
  while (gap(high) > 0 && high < shortfall * 64) high *= 2;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (gap(mid) > 0) low = mid;
    else high = mid;
  }
  return high;
}

export const estateLiquidityCalculator: CalculatorDefinition<EstateLiquidityValues> = {
  id: 'estate-liquidity',
  title: 'Estate liquidity',
  area: 'estate',
  summary: 'Compares the cash an estate needs for fees, tax and debt with the cash it has.',
  answers: 'Will my estate have enough cash, or will something have to be sold?',
  needs: [
    'What the client owns, and how much of it is cash or quickly sold',
    'Life cover paid to the estate',
    'Debts, tax on death and cash bequests in the will',
  ],
  gives: [
    'Cash the estate must find and cash it has',
    'The shortfall or surplus',
    'The life cover that closes a shortfall',
  ],
  fields: [
    {
      key: 'assets',
      label: 'Assets in the estate',
      kind: 'currency',
      group: HAS,
      help: 'Everything the client owns, before life cover. Retirement funds are left out.',
    },
    {
      key: 'liquidAssets',
      label: 'Of which cash and investments that can be sold',
      kind: 'currency',
      group: HAS,
      help: 'Not the home, a business or anything left to a named heir.',
    },
    {
      key: 'lifeCoverToEstate',
      label: 'Life cover paid to the estate',
      kind: 'currency',
      group: HAS,
    },
    {
      key: 'policiesToBeneficiaries',
      label: 'Life cover paid to named beneficiaries',
      kind: 'currency',
      group: HAS,
      help: 'It is counted for duty although the executor never handles it. Leave out cover paid to a spouse.',
    },
    { key: 'liabilities', label: 'Debts at death', kind: 'currency', group: OWES },
    {
      key: 'capitalGainsTax',
      label: 'Capital gains tax on death',
      kind: 'currency',
      group: OWES,
      help: 'Nothing on assets left to a spouse.',
    },
    {
      key: 'otherCosts',
      label: 'Funeral and winding-up costs',
      kind: 'currency',
      group: OWES,
      help: "The funeral, Master's fees, conveyancing and advertising.",
    },
    {
      key: 'executorFeePercent',
      label: "Executor's fee",
      kind: 'percent',
      group: OWES,
      assumption: true,
      help: 'Of the assets, before VAT.',
    },
    {
      key: 'cashBequests',
      label: 'Cash bequests in the will',
      kind: 'currency',
      group: OWES,
    },
    {
      key: 'toSpouse',
      label: 'Left to a surviving spouse',
      kind: 'currency',
      help: 'Deducted before estate duty.',
    },
    {
      key: 'portedAbatement',
      label: 'Unused abatement of a spouse who died first',
      kind: 'currency',
      help: `Up to ${rands(TAX_YEAR.estateDuty.abatement)}.`,
    },
  ],
  defaults: {
    assets: 12000000,
    liquidAssets: 1500000,
    lifeCoverToEstate: 1000000,
    policiesToBeneficiaries: 0,
    liabilities: 2500000,
    capitalGainsTax: 400000,
    otherCosts: 150000,
    executorFeePercent: DEFAULT_EXECUTOR_FEE_PERCENT,
    cashBequests: 0,
    toSpouse: 0,
    portedAbatement: 0,
  },
  problem(v) {
    const amounts = [
      v.assets,
      v.liquidAssets,
      v.lifeCoverToEstate,
      v.policiesToBeneficiaries,
      v.liabilities,
      v.capitalGainsTax,
      v.otherCosts,
      v.cashBequests,
      v.toSpouse,
      v.portedAbatement,
    ];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (v.assets + v.lifeCoverToEstate <= 0) return 'Enter the assets in the estate.';
    if (v.liquidAssets > v.assets) {
      return 'Cash and investments cannot be more than the assets in the estate.';
    }
    if (v.portedAbatement > TAX_YEAR.estateDuty.abatement) {
      return `Enter an unused abatement of ${rands(TAX_YEAR.estateDuty.abatement)} or less.`;
    }
    return percentProblem(v.executorFeePercent, "an executor's fee", 0, 10);
  },
  compute(v) {
    const p = position(v);
    const balance = p.available - p.required;
    const shortfall = Math.max(0, -balance);
    const cover = coverToCloseShortfall(v);
    const illiquid = v.assets - v.liquidAssets;

    const notes = [
      `Estate duty for the ${TAX_YEAR.label} tax year, after the abatement of ${rands(TAX_YEAR.estateDuty.abatement)} and what is left to a surviving spouse. The executor's fee is ${percentText(v.executorFeePercent)} of the assets and the life cover paid to the estate, plus VAT.`,
      'Life cover paid to a named beneficiary counts for duty but is not cash in the estate: the executor cannot use it unless the beneficiary lends or gives it.',
      'Retirement fund benefits are paid by the fund trustees to dependants and are not available to the executor.',
    ];
    if (shortfall > 0) {
      notes.push(
        `Without more cash the executor sells assets, or the heirs pay in ${rands(shortfall)} to keep them. ${rands(illiquid)} of the estate is in assets that are not readily sold.`,
        `Closing the gap takes ${rands(cover)} of cover rather than ${rands(shortfall)}, because cover paid to the estate attracts the executor's fee and, in an estate above the abatement, duty.`,
      );
    }

    return {
      headline:
        shortfall > 0
          ? `The estate needs ${rands(p.required)} in cash and has ${rands(p.available)}: it is ${rands(shortfall)} short. Life cover of ${rands(cover)} paid to the estate would close the gap.`
          : `The estate needs ${rands(p.required)} in cash and has ${rands(p.available)}, a surplus of ${rands(balance)}.`,
      figures: [
        // One label whatever the answer, so saved scenarios line up.
        {
          label: 'Cash shortfall',
          value: shortfall,
          format: 'currency',
          tone: shortfall > 0 ? 'bad' : 'ok',
          meta: shortfall > 0 ? undefined : `A surplus of ${rands(balance)}`,
        },
        { label: 'Cash the estate must find', value: p.required, format: 'currency' },
        { label: 'Cash the estate has', value: p.available, format: 'currency' },
        {
          label: 'Life cover to close the gap',
          value: cover,
          format: 'currency',
          tone: cover > 0 ? 'warn' : 'ok',
          meta: 'Paid to the estate, on top of what is in place',
        },
        { label: 'Estate duty', value: p.duty, format: 'currency' },
      ],
      tables: [
        {
          title: 'Cash the estate must find',
          columns: [{ label: 'Item' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Debts at death', v.liabilities],
            ['Capital gains tax on death', v.capitalGainsTax],
            ['Funeral and winding-up costs', v.otherCosts],
            ["Executor's fee with VAT", p.executorFee],
            ['Estate duty', p.duty],
            ['Cash bequests', v.cashBequests],
            ['Total', p.required],
          ],
        },
        {
          title: 'Cash the estate has',
          columns: [{ label: 'Item' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Cash and investments that can be sold', v.liquidAssets],
            ['Life cover paid to the estate', v.lifeCoverToEstate],
            ['Total', p.available],
          ],
        },
      ],
      notes,
    };
  },
};
