/**
 * Renting against buying the same home, followed for a number of years with
 * the same money leaving the bank account on both paths.
 */
import { TAX_YEAR } from '../../tax/taxYear';
import { transferDutyOn } from '../../tax/transferDuty';
import type { CalculatorDefinition, CalculatorTable } from '../types';
import {
  durationText,
  escalationProblem,
  isNumber,
  loanInstalment,
  monthlyEffectiveRate,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';

export interface RentOrBuyValues {
  [key: string]: number;
  price: number;
  deposit: number;
  buyingCosts: number;
  interestRate: number;
  termYears: number;
  ownershipCosts: number;
  rent: number;
  years: number;
  propertyGrowth: number;
  rentEscalation: number;
  costEscalation: number;
  investmentReturn: number;
  sellingCosts: number;
}

export interface RentOrBuyYear {
  year: number;
  /** Monthly cost in that year. */
  rent: number;
  owning: number;
  /** Net worth at the end of the year. */
  buyer: number;
  renter: number;
}

export interface RentOrBuyResult {
  transferDuty: number;
  upfront: number;
  instalment: number;
  years: RentOrBuyYear[];
  /** First year at the end of which the buyer is ahead, or null. */
  aheadFrom: number | null;
}

/**
 * Both households part with the same money: the deposit and buying costs up
 * front, then each month whichever of rent and the cost of owning is larger.
 * The one who pays less invests the difference. The buyer's net worth is the
 * home after selling costs, less the loan, plus any investment; the renter's
 * is the investment.
 */
export function compareRentOrBuy(v: RentOrBuyValues): RentOrBuyResult {
  const horizon = Math.round(v.years);
  const loanMonths = Math.round(v.termYears * 12);
  const loan = v.price - v.deposit;
  const loanMonthly = rate(v.interestRate) / 12;
  const investMonthly = monthlyEffectiveRate(rate(v.investmentReturn));
  const instalment = loanInstalment(loan, rate(v.interestRate), loanMonths);
  const transferDuty = transferDutyOn(v.price);
  const upfront = v.deposit + transferDuty + v.buyingCosts;

  let owed = loan;
  let buyerInvested = 0;
  let renterInvested = upfront;
  let rent = v.rent;
  let costs = v.ownershipCosts;
  let value = v.price;
  let aheadFrom: number | null = null;
  const years: RentOrBuyYear[] = [];

  for (let year = 1; year <= horizon; year++) {
    let owningThisYear = 0;
    for (let month = 1; month <= 12; month++) {
      const paying = owed > 0.005 ? Math.min(instalment, owed * (1 + loanMonthly)) : 0;
      owed = Math.max(0, owed * (1 + loanMonthly) - paying);
      const owning = paying + costs;
      owningThisYear = owning;
      buyerInvested = buyerInvested * (1 + investMonthly) + Math.max(0, rent - owning);
      renterInvested = renterInvested * (1 + investMonthly) + Math.max(0, owning - rent);
    }
    value *= 1 + rate(v.propertyGrowth);
    const buyer = value * (1 - rate(v.sellingCosts)) - owed + buyerInvested;
    if (aheadFrom === null && buyer > renterInvested) aheadFrom = year;
    if (aheadFrom !== null && buyer <= renterInvested) aheadFrom = null;
    years.push({ year, rent, owning: owningThisYear, buyer, renter: renterInvested });
    rent *= 1 + rate(v.rentEscalation);
    costs *= 1 + rate(v.costEscalation);
  }
  return { transferDuty, upfront, instalment, years, aheadFrom };
}

export const rentOrBuyCalculator: CalculatorDefinition<RentOrBuyValues> = {
  id: 'rent-or-buy',
  title: 'Rent or buy',
  area: 'debt',
  summary: 'Compares the long-term cost of renting with buying a home.',
  answers: 'Am I better off renting or buying this home?',
  needs: [
    'Price, deposit and the costs of buying',
    'Home loan rate and term, and the monthly costs of owning',
    'Rent for the same home, and how long to compare',
  ],
  gives: [
    'Net worth on each path at the end',
    'The year from which buying is ahead',
    'Rent, the cost of owning and net worth year by year',
  ],
  fields: [
    { key: 'price', label: 'Purchase price', kind: 'currency' },
    { key: 'deposit', label: 'Deposit', kind: 'currency' },
    {
      key: 'buyingCosts',
      label: "Conveyancers' and bond costs",
      kind: 'currency',
      help: 'Transfer and bond registration fees. Transfer duty is added from the price.',
    },
    { key: 'interestRate', label: 'Home loan interest rate', kind: 'percent' },
    { key: 'termYears', label: 'Home loan term', kind: 'number', unit: 'years' },
    {
      key: 'ownershipCosts',
      label: 'Costs of owning a month',
      kind: 'currency',
      help: 'Rates, levies, building insurance and maintenance.',
    },
    { key: 'rent', label: 'Rent a month for the same home', kind: 'currency' },
    { key: 'years', label: 'Years to compare', kind: 'number', unit: 'years' },
    {
      key: 'propertyGrowth',
      label: "Yearly growth in the home's value",
      kind: 'percent',
      assumption: true,
    },
    { key: 'rentEscalation', label: 'Yearly increase in rent', kind: 'percent', assumption: true },
    {
      key: 'costEscalation',
      label: 'Yearly increase in the costs of owning',
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'investmentReturn',
      label: 'Investment return, after fees and tax',
      kind: 'percent',
      assumption: true,
    },
    {
      key: 'sellingCosts',
      label: 'Cost of selling, as a share of the price',
      kind: 'percent',
      assumption: true,
      help: "The agent's commission with VAT, and compliance certificates.",
    },
  ],
  defaults: {
    price: 2000000,
    deposit: 200000,
    buyingCosts: 75000,
    interestRate: 10.75,
    termYears: 20,
    ownershipCosts: 4500,
    rent: 15000,
    years: 10,
    propertyGrowth: 5,
    rentEscalation: 6,
    costEscalation: 6,
    investmentReturn: 8,
    sellingCosts: 6,
  },
  problem(v) {
    if (!isNumber(v.price) || v.price <= 0) return 'Enter the purchase price.';
    if (!isNumber(v.deposit) || v.deposit < 0) return 'Enter a deposit of zero or more.';
    if (v.deposit > v.price) return 'Enter a deposit no larger than the price.';
    const amounts = [v.buyingCosts, v.ownershipCosts];
    if (amounts.some((amount) => !isNumber(amount) || amount < 0)) {
      return 'Enter amounts of zero or more.';
    }
    if (!isNumber(v.rent) || v.rent <= 0) return 'Enter the rent a month.';
    if (!isNumber(v.termYears) || v.termYears < 1 || v.termYears > 40) {
      return 'Enter a loan term between 1 and 40 years.';
    }
    if (!isNumber(v.years) || v.years < 1 || v.years > 40) {
      return 'Enter between 1 and 40 years to compare.';
    }
    return (
      percentProblem(v.interestRate, 'an interest rate', 0, 50) ??
      escalationProblem(v.propertyGrowth, "a yearly growth in the home's value") ??
      escalationProblem(v.rentEscalation, 'a yearly increase in rent') ??
      escalationProblem(v.costEscalation, 'a yearly increase in the costs of owning') ??
      percentProblem(v.investmentReturn, 'a return', -20, 50) ??
      percentProblem(v.sellingCosts, 'a cost of selling', 0, 20)
    );
  },
  compute(v) {
    const horizon = Math.round(v.years);
    const result = compareRentOrBuy(v);
    const last = result.years[result.years.length - 1];
    const difference = last.buyer - last.renter;
    const buyingWins = difference > 0;
    const firstYear = result.years[0];

    const table: CalculatorTable = {
      title: 'Year by year',
      columns: [
        { label: 'Year', format: 'number' },
        { label: 'Rent a month', format: 'currency' },
        { label: 'Owning a month', format: 'currency' },
        { label: 'Net worth, buying', format: 'currency' },
        { label: 'Net worth, renting', format: 'currency' },
      ],
      rows: result.years.map((year) => [
        year.year,
        year.rent,
        year.owning,
        year.buyer,
        year.renter,
      ]),
    };

    const notes = [
      `Both paths part with the same money. Up front, the buyer pays ${rands(result.upfront)}: the deposit, transfer duty of ${rands(result.transferDuty)} and the other buying costs; the renter invests that amount instead. Each month, whoever pays less invests the difference.`,
      `Buying is measured as if the home were sold at the end: its value after ${percentText(v.sellingCosts)} in selling costs, less what is still owed, plus anything invested along the way. Renting is the investment.`,
      `The home grows ${percentText(v.propertyGrowth)} a year, rent ${percentText(v.rentEscalation)}, the costs of owning ${percentText(v.costEscalation)}, and investments earn ${percentText(v.investmentReturn)} after fees and tax. The loan stays at ${percentText(v.interestRate)}.`,
      `Capital gains tax on the home is left out: the first ${rands(TAX_YEAR.capitalGains.primaryResidenceExclusion)} of gain on the home a person lives in is excluded.`,
      'The sum leaves out what cannot be priced: the security of owning, and the freedom to move that renting keeps.',
    ];

    return {
      headline: buyingWins
        ? `After ${durationText(horizon * 12)} buying leaves ${rands(difference)} more than renting: ${rands(last.buyer)} against ${rands(last.renter)}.${result.aheadFrom !== null && result.aheadFrom > 1 ? ` Buying is ahead from year ${result.aheadFrom}.` : ''}`
        : `After ${durationText(horizon * 12)} renting and investing leaves ${rands(-difference)} more than buying: ${rands(last.renter)} against ${rands(last.buyer)}.`,
      figures: [
        {
          label: 'Net worth after buying',
          value: last.buyer,
          format: 'currency',
          tone: buyingWins ? 'ok' : 'neutral',
        },
        {
          label: 'Net worth after renting',
          value: last.renter,
          format: 'currency',
          tone: buyingWins ? 'neutral' : 'ok',
        },
        ...(result.aheadFrom !== null
          ? [
              {
                label: 'Buying is ahead from year',
                value: result.aheadFrom,
                format: 'number' as const,
              },
            ]
          : []),
        {
          label: 'Cash needed to buy',
          value: result.upfront,
          format: 'currency',
          meta: `Including ${rands(result.transferDuty)} of transfer duty`,
        },
        {
          label: 'Owning a month, first year',
          value: firstYear.owning,
          format: 'currency',
          meta: `Instalment of ${rands(result.instalment)} plus costs`,
        },
        { label: 'Rent a month, first year', value: firstYear.rent, format: 'currency' },
      ],
      tables: [table],
      notes,
    };
  },
};
