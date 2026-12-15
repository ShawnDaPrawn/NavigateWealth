/**
 * Estate duty on an estate, after its debts, the costs of winding it up, what
 * passes to a surviving spouse and the abatement.
 */
import { TAX_YEAR } from '../../tax/taxYear.ts';
import type { CalculatorDefinition } from '../types.ts';
import { isNumber, percentProblem, percentText, rands } from '../maths.ts';
import { DEFAULT_EXECUTOR_FEE_PERCENT, summariseEstate } from './estateMaths.ts';

export interface EstateDutyValues {
  [key: string]: number;
  assets: number;
  policiesToBeneficiaries: number;
  liabilities: number;
  otherCosts: number;
  executorFeePercent: number;
  toSpouse: number;
  portedAbatement: number;
}

const E = TAX_YEAR.estateDuty;
const ESTATE = 'The estate';
const DEDUCTIONS = 'What reduces the duty';

export const estateDutyCalculator: CalculatorDefinition<EstateDutyValues> = {
  id: 'estate-duty',
  title: 'Estate duty',
  area: 'estate',
  summary: 'Estimates estate duty after the abatement and the spousal deduction.',
  answers: 'How much estate duty will my estate pay?',
  needs: [
    'What the estate owns and owes',
    'Life cover paid to beneficiaries',
    'What the will leaves to a surviving spouse',
  ],
  gives: [
    'Estate duty',
    'The dutiable estate, step by step',
    'What is left for heirs after costs and duty',
  ],
  fields: [
    {
      key: 'assets',
      label: 'Assets in the estate',
      kind: 'currency',
      group: ESTATE,
      help: 'Property, investments, business interests, cash and life cover paid to the estate. Retirement funds are left out.',
    },
    {
      key: 'policiesToBeneficiaries',
      label: 'Life cover paid to named beneficiaries',
      kind: 'currency',
      group: ESTATE,
      help: 'It is counted for duty although the executor never handles it. Leave out cover paid to a spouse.',
    },
    {
      key: 'liabilities',
      label: 'Debts at death',
      kind: 'currency',
      group: ESTATE,
      help: 'Bonds, loans, accounts and tax owed, with capital gains tax on death.',
    },
    {
      key: 'otherCosts',
      label: 'Funeral and winding-up costs',
      kind: 'currency',
      group: ESTATE,
      help: "The funeral, Master's fees, conveyancing and advertising.",
    },
    {
      key: 'executorFeePercent',
      label: "Executor's fee",
      kind: 'percent',
      group: ESTATE,
      assumption: true,
      help: 'Of the assets, before VAT. The tariff is 3.5%; a will can fix less.',
    },
    {
      key: 'toSpouse',
      label: 'Left to a surviving spouse',
      kind: 'currency',
      group: DEDUCTIONS,
      help: 'Bequests to a public benefit organisation are deducted the same way and can be added here.',
    },
    {
      key: 'portedAbatement',
      label: 'Unused abatement of a spouse who died first',
      kind: 'currency',
      group: DEDUCTIONS,
      help: `Up to ${rands(E.abatement)}.`,
    },
  ],
  handOffs: [
    {
      to: 'life-cover',
      label: 'Work out the life cover the family would need',
      carry: (v) => (v.assets > 0 ? { assets: v.assets, debts: v.liabilities } : null),
    },
    {
      to: 'estate-liquidity',
      label: 'Check the estate has the cash to pay this',
      // Here the assets already hold life cover paid to the estate, and the
      // debts already hold capital gains tax on death: the liquidity check
      // asks for both apart, so they go over as nil rather than twice. How
      // much of the estate is cash is not asked here, so it is not carried.
      // Cover paid to named beneficiaries goes over as it is: duty counts it,
      // and the liquidity check does not count it as cash.
      carry: (v) => ({
        assets: v.assets,
        lifeCoverToEstate: 0,
        policiesToBeneficiaries: v.policiesToBeneficiaries,
        liabilities: v.liabilities,
        capitalGainsTax: 0,
        otherCosts: v.otherCosts,
        executorFeePercent: v.executorFeePercent,
        toSpouse: v.toSpouse,
        portedAbatement: v.portedAbatement,
      }),
    },
  ],
  defaults: {
    assets: 12000000,
    policiesToBeneficiaries: 2000000,
    liabilities: 1500000,
    otherCosts: 100000,
    executorFeePercent: DEFAULT_EXECUTOR_FEE_PERCENT,
    toSpouse: 0,
    portedAbatement: 0,
  },
  problem(v) {
    const amounts = [
      v.assets,
      v.policiesToBeneficiaries,
      v.liabilities,
      v.otherCosts,
      v.toSpouse,
      v.portedAbatement,
    ];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (v.assets + v.policiesToBeneficiaries <= 0) return 'Enter the assets in the estate.';
    if (v.portedAbatement > E.abatement) {
      return `Enter an unused abatement of ${rands(E.abatement)} or less.`;
    }
    return percentProblem(v.executorFeePercent, "an executor's fee", 0, 10);
  },
  compute(v) {
    const estate = summariseEstate({ ...v, deductibleBequests: v.toSpouse });
    const duty = estate.duty.total;
    const costs = v.otherCosts + estate.executorFee;
    const forHeirs = estate.netEstate - duty;

    const notes = [
      `Estate duty for the ${TAX_YEAR.label} tax year: ${percentText(E.rate * 100)} of the dutiable estate up to ${rands(E.higherRateAbove)} and ${percentText(E.higherRate * 100)} above it, after an abatement of ${rands(E.abatement)}.`,
      "Everything left to a surviving spouse is deducted, so the duty is deferred to the spouse's death, when the spouse's estate also has whatever part of this abatement was not used.",
      `The executor's fee is ${percentText(v.executorFeePercent)} of the assets the executor handles, plus VAT at ${percentText(TAX_YEAR.vatRate * 100)}. It is deducted before duty.`,
      'Retirement fund benefits are not part of the estate for duty. Life cover on the person who died is, whoever it is paid to, unless it is paid to a spouse or is a qualifying business policy.',
      'The duty on life cover paid straight to a beneficiary can be recovered from that beneficiary.',
    ];
    if (estate.netEstate < 0) {
      notes.push(
        `The debts and costs are ${rands(-estate.netEstate)} more than the estate: it is insolvent on these figures.`,
      );
    }

    return {
      headline:
        duty === 0
          ? `No estate duty is payable: after debts, costs and deductions the estate is within the abatement of ${rands(estate.abatement)}.`
          : `Estate duty is ${rands(duty)} on a dutiable estate of ${rands(estate.dutiable)}, leaving ${rands(forHeirs)} for heirs after debts, costs and duty.`,
      figures: [
        { label: 'Estate duty', value: duty, format: 'currency', tone: duty > 0 ? 'warn' : 'ok' },
        { label: 'Dutiable estate', value: estate.dutiable, format: 'currency' },
        { label: 'Costs of winding up', value: costs, format: 'currency' },
        {
          label: 'Left for heirs',
          value: forHeirs,
          format: 'currency',
          tone: forHeirs < 0 ? 'bad' : 'ok',
          meta: 'After debts, costs and duty',
        },
        {
          label: 'Duty as a share of the estate',
          value: (duty / estate.grossEstate) * 100,
          format: 'percent',
        },
      ],
      tables: [
        {
          title: 'How the duty is worked out',
          columns: [{ label: 'Step' }, { label: 'Amount', format: 'currency' }],
          rows: [
            ['Assets in the estate', v.assets],
            ['Add: life cover paid to beneficiaries', v.policiesToBeneficiaries],
            ['Less: debts', -v.liabilities],
            ['Less: funeral and winding-up costs', -v.otherCosts],
            ["Less: executor's fee with VAT", -estate.executorFee],
            ['Net estate', estate.netEstate],
            ['Less: left to a surviving spouse', -estate.bequestDeduction],
            ['Less: abatement', -estate.abatement],
            ['Dutiable estate', estate.dutiable],
            [`Duty at ${percentText(E.rate * 100)}`, estate.duty.atLowerRate],
            ...(estate.duty.atHigherRate > 0
              ? [
                  [
                    `Duty at ${percentText(E.higherRate * 100)} above ${rands(E.higherRateAbove)}`,
                    estate.duty.atHigherRate,
                  ] as [string, number],
                ]
              : []),
            ['Estate duty', duty],
          ],
        },
      ],
      notes,
    };
  },
};
