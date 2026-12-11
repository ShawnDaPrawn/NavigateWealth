/**
 * A growth asset kept in the client's own name against the same asset sold to
 * a trust on loan account: what each costs in tax, duty and fees by the time
 * the client dies.
 *
 * In the client's name the whole value is in the estate at death: capital
 * gains tax on the growth, the executor's fee and estate duty. In a trust
 * only the loan is in the estate, frozen at today's value, but the sale
 * triggers capital gains tax now, an interest-free loan is taxed each year
 * as a donation (s7C), and the trust has running costs.
 */
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition, CalculatorTable } from '../types';
import {
  durationText,
  futureValue,
  isNumber,
  netReturnProblem,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';
import { DEFAULT_EXECUTOR_FEE_PERCENT, executorFee } from './estateMaths';

export interface TrustComparisonValues {
  [key: string]: number | boolean;
  assetValue: number;
  baseCost: number;
  growth: number;
  years: number;
  marginalRate: number;
  trustRunningCost: number;
  interestCharged: boolean;
  officialRate: number;
}

const CG = TAX_YEAR.capitalGains;
const D = TAX_YEAR.donationsTax;
const DUTY = TAX_YEAR.estateDuty.rate;

export interface TrustComparisonYear {
  assetValue: number;
  personal: { capitalGainsTax: number; executorFee: number; estateDuty: number; total: number };
  trust: {
    transferTax: number;
    donationsTax: number;
    runningCosts: number;
    executorFee: number;
    estateDuty: number;
    total: number;
  };
}

/** Both positions if the client dies `years` from now. */
export function compareTrust(v: TrustComparisonValues, years: number): TrustComparisonYear {
  const cgtRate = CG.inclusionRate.individual * rate(v.marginalRate);
  const assetValue = futureValue(v.assetValue, rate(v.growth), years);

  // Every tax and cost is in whole rands, so the totals add up as shown.
  // In the client's name: the whole value is in the estate.
  const deathTax = Math.round(Math.max(0, assetValue - v.baseCost - CG.deathExclusion) * cgtRate);
  const personalFee = executorFee(assetValue, DEFAULT_EXECUTOR_FEE_PERCENT);
  const personalDuty = Math.round(Math.max(0, assetValue - deathTax - personalFee) * DUTY);

  // In a trust: tax on the sale now, then only the loan is in the estate.
  const transferTax = Math.round(
    Math.max(0, v.assetValue - v.baseCost - CG.annualExclusion) * cgtRate,
  );
  // Donations tax is 20% of taxable donations up to R30 million in total
  // since 1 March 2018, and 25% above it, so the rate rises once the deemed
  // donations add up past the mark.
  const yearlyDonation = v.interestCharged
    ? 0
    : Math.max(0, v.assetValue * rate(v.officialRate) - D.annualExemption);
  const donated = yearlyDonation * years;
  const donationsTax = Math.round(
    Math.min(donated, D.higherRateAbove) * D.rate +
      Math.max(0, donated - D.higherRateAbove) * D.higherRate,
  );
  const runningCosts = Math.round(v.trustRunningCost) * years;
  const trustFee = executorFee(v.assetValue, DEFAULT_EXECUTOR_FEE_PERCENT);
  const trustDuty = Math.round(Math.max(0, v.assetValue - trustFee) * DUTY);

  return {
    assetValue,
    personal: {
      capitalGainsTax: deathTax,
      executorFee: personalFee,
      estateDuty: personalDuty,
      total: deathTax + personalFee + personalDuty,
    },
    trust: {
      transferTax,
      donationsTax,
      runningCosts,
      executorFee: trustFee,
      estateDuty: trustDuty,
      total: transferTax + donationsTax + runningCosts + trustFee + trustDuty,
    },
  };
}

export const trustComparisonCalculator: CalculatorDefinition<TrustComparisonValues> = {
  id: 'trust-comparison',
  title: 'Trust or personal ownership',
  area: 'estate',
  summary: 'Compares holding a growth asset in a trust with holding it personally.',
  answers: 'Is it worth moving this asset into a trust?',
  needs: [
    "The asset's value today and its base cost",
    'How fast it is expected to grow, and over how many years',
    'What the trust costs to run each year',
  ],
  gives: [
    'Tax, duty and fees on each route',
    'What the trust saves or costs',
    'The year from which the trust is ahead',
    'A year-by-year comparison',
  ],
  fields: [
    { key: 'assetValue', label: 'Value of the asset today', kind: 'currency' },
    {
      key: 'baseCost',
      label: 'Base cost',
      kind: 'currency',
      help: 'What it cost, with improvements. The gain so far is taxed when it is sold to the trust.',
    },
    { key: 'growth', label: 'Growth a year', kind: 'percent', assumption: true },
    {
      key: 'years',
      label: 'Years until the estate is wound up',
      kind: 'number',
      unit: 'years',
    },
    {
      key: 'marginalRate',
      label: "The client's marginal tax rate",
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'trustRunningCost',
      label: 'Cost of running the trust, a year',
      kind: 'currency',
      help: "Trustees' and accounting fees and the trust's tax return.",
    },
    {
      key: 'interestCharged',
      label: 'The trust pays interest on the loan at the official rate',
      kind: 'toggle',
    },
    {
      key: 'officialRate',
      label: 'Official rate of interest',
      kind: 'percent',
      assumption: true,
      visible: (v) => !v.interestCharged,
    },
  ],
  defaults: {
    assetValue: 5000000,
    baseCost: 3000000,
    growth: 8,
    years: 20,
    marginalRate: 45,
    trustRunningCost: 25000,
    interestCharged: false,
    officialRate: TAX_YEAR.officialInterestRate * 100,
  },
  problem(v) {
    if (!isNumber(v.assetValue) || v.assetValue <= 0) return "Enter the asset's value today.";
    if (!isNumber(v.baseCost) || v.baseCost < 0) return 'Enter a base cost of zero or more.';
    if (!isNumber(v.years) || v.years < 1 || v.years > 60) {
      return 'Enter between 1 and 60 years.';
    }
    if (!isNumber(v.trustRunningCost) || v.trustRunningCost < 0) {
      return 'Enter a running cost of zero or more.';
    }
    return (
      netReturnProblem(v.growth) ??
      percentProblem(v.growth, 'growth', -20, 50) ??
      percentProblem(v.marginalRate, 'a marginal tax rate', 0, 45) ??
      (v.interestCharged ? null : percentProblem(v.officialRate, 'an official rate', 0, 30))
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    const end = compareTrust(v, years);
    const saving = end.personal.total - end.trust.total;

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Year', format: 'number' },
        { label: 'Asset value', format: 'currency' },
        { label: 'Cost in own name', format: 'currency' },
        { label: 'Cost in a trust', format: 'currency' },
        { label: 'Trust ahead by', format: 'currency' },
      ],
      rows: [],
    };
    let aheadFrom: number | null = null;
    for (let year = 1; year <= years; year++) {
      const at = compareTrust(v, year);
      const ahead = at.personal.total - at.trust.total;
      if (aheadFrom === null && ahead > 0) aheadFrom = year;
      if (ahead <= 0) aheadFrom = null;
      table.rows.push([year, at.assetValue, at.personal.total, at.trust.total, ahead]);
    }

    const notes = [
      `Rates for the ${TAX_YEAR.label} tax year: capital gains tax on ${percentText(CG.inclusionRate.individual * 100)} of a gain at the client's marginal rate, estate duty at ${percentText(DUTY * 100)} and an executor's fee of ${percentText(DEFAULT_EXECUTOR_FEE_PERCENT)} plus VAT.`,
      `The duty assumes the rest of the estate already uses the abatement of ${rands(TAX_YEAR.estateDuty.abatement)}, and that nothing passes to a surviving spouse. Above ${rands(TAX_YEAR.estateDuty.higherRateAbove)} the rate is ${percentText(TAX_YEAR.estateDuty.higherRate * 100)}, which favours the trust further.`,
      "The trust buys the asset at today's value and owes the price on loan account. The loan is not repaid, so it stays in the estate at that value while the growth belongs to the trust.",
      v.interestCharged
        ? 'The trust pays interest at the official rate, so there is no deemed donation. The interest is taxable income for the client and the trust must have the cash to pay it; neither is counted here.'
        : `With no interest charged, the official rate of ${percentText(v.officialRate)} on the loan is treated as a donation each year. Donations tax at ${percentText(D.rate * 100)} applies above the ${rands(D.annualExemption)} exemption, which this assumes is not used for anything else, and ${percentText(D.higherRate * 100)} once the taxable donations pass ${rands(D.higherRateAbove)} in total.`,
      "Costs are added up as they fall, without discounting: tax on the sale to the trust is paid now, and the costs in the client's own name only on death.",
      "Not counted: transfer duty or securities transfer tax on the sale, tax on income the asset earns, and the higher capital gains tax a trust pays if it sells the asset and keeps the gain. A trust also takes the asset out of the client's control.",
    ];

    const term = durationText(years * 12);
    return {
      headline:
        saving > 0
          ? `After ${term} the asset costs ${rands(end.personal.total)} in tax, duty and fees in the client's own name and ${rands(end.trust.total)} in a trust: the trust saves ${rands(saving)}.`
          : `After ${term} the asset costs ${rands(end.personal.total)} in tax, duty and fees in the client's own name and ${rands(end.trust.total)} in a trust: the trust costs ${rands(-saving)} more.`,
      // Labels stay the same whatever the answer, so saved scenarios line up.
      figures: [
        {
          label: 'Saving in a trust',
          value: saving,
          format: 'currency',
          tone: saving > 0 ? 'ok' : 'warn',
          meta: saving > 0 ? undefined : 'The trust costs more',
        },
        { label: 'Cost in own name', value: end.personal.total, format: 'currency' },
        { label: 'Cost in a trust', value: end.trust.total, format: 'currency' },
        {
          label: 'Asset value at the end',
          value: end.assetValue,
          format: 'currency',
          meta: `After ${term}`,
        },
        ...(aheadFrom !== null
          ? [
              {
                label: 'Trust ahead from year',
                value: aheadFrom,
                format: 'number' as const,
              },
            ]
          : []),
      ],
      tables: [
        {
          title: `The two routes after ${term}`,
          columns: [
            { label: 'Cost' },
            { label: 'Own name', format: 'currency' },
            { label: 'Trust', format: 'currency' },
          ],
          rows: [
            ['Capital gains tax on the sale to the trust', 0, end.trust.transferTax],
            ['Donations tax on the interest-free loan', 0, end.trust.donationsTax],
            ['Running the trust', 0, end.trust.runningCosts],
            ['Capital gains tax on death', end.personal.capitalGainsTax, 0],
            ["Executor's fee with VAT", end.personal.executorFee, end.trust.executorFee],
            ['Estate duty', end.personal.estateDuty, end.trust.estateDuty],
            ['Total', end.personal.total, end.trust.total],
          ],
        },
        table,
      ],
      notes,
    };
  },
};
