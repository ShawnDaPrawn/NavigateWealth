/**
 * The same monthly saving in four wrappers, after tax: a retirement annuity,
 * a tax-free savings account, an endowment and a unit trust.
 *
 * All four hold the same investments and earn the same return before tax.
 * They differ only in how that return, and the money going in and coming
 * out, is taxed.
 */
import { retirementLumpSumTax } from '../../tax/lumpSumTax';
import { TAX_YEAR } from '../../tax/taxYear';
import type { CalculatorDefinition } from '../types';
import {
  durationText,
  futureValueOfMonthlyPayments,
  isNumber,
  monthlyEffectiveRate,
  netReturnProblem,
  percentProblem,
  percentText,
  rands,
  rate,
} from '../maths';

export interface WrapperComparisonValues {
  [key: string]: number;
  monthlyContribution: number;
  contributedToDate: number;
  contributedThisYear: number;
  years: number;
  marginalRate: number;
  retirementTaxRate: number;
  annualReturn: number;
  annualFees: number;
  interestShare: number;
}

const CG = TAX_YEAR.capitalGains;
const TFSA = TAX_YEAR.taxFreeSavings;
const RA = TAX_YEAR.retirementFundDeduction;

interface Taxed {
  value: number;
  /** Contributions plus the income already taxed and reinvested. */
  baseCost: number;
}

/**
 * A taxable investment: the interest part of each year's return is taxed that
 * year at `incomeRate`, and the rest builds up as a capital gain.
 */
function growTaxed(
  monthlyContribution: number,
  years: number,
  grossReturn: number,
  interestShare: number,
  incomeRate: number,
): Taxed {
  // Interest is never negative, and a loss earns no tax refund: only a positive
  // return has an interest part to tax.
  const taxedShare = grossReturn > 0 ? interestShare : 0;
  const afterTax = grossReturn * (1 - taxedShare * incomeRate);
  const monthly = monthlyEffectiveRate(afterTax);
  // Of each year's after-tax growth, the part that was interest, already taxed.
  const interestPart =
    Math.abs(afterTax) < 1e-12 ? 0 : (grossReturn * taxedShare * (1 - incomeRate)) / afterTax;
  let value = 0;
  let baseCost = 0;
  for (let year = 0; year < years; year++) {
    const paid = monthlyContribution * 12;
    const end =
      value * Math.pow(1 + monthly, 12) +
      futureValueOfMonthlyPayments(monthlyContribution, monthly, 12);
    const growth = end - value - paid;
    baseCost += paid + growth * interestPart;
    value = end;
  }
  return { value, baseCost };
}

export interface WrapperResult {
  label: string;
  /** What goes in each month. */
  invested: number;
  value: number;
  tax: number;
  afterTax: number;
}

// The comparison holds the monthly saving constant. Omit a wrapper that
// cannot take the whole plan, instead of ranking impossible contributions
// or comparing a partial saving against a full one.
function taxFreeRestriction(v: WrapperComparisonValues): string | null {
  const yearly = v.monthlyContribution * 12;
  const lifetimeRoom = Math.max(0, TFSA.lifetimeLimit - (v.contributedToDate ?? 0));
  const yearRoom = Math.max(0, TFSA.annualLimit - (v.contributedThisYear ?? 0));
  if (!lifetimeRoom) return 'The lifetime contribution limit has already been reached.';
  if (yearly > TFSA.annualLimit) {
    return `${rands(v.monthlyContribution)} a month is more than the tax-free savings limit of ${rands(TFSA.annualLimit / 12)} a month.`;
  }
  if (yearly > yearRoom)
    return `Only ${rands(yearRoom)} of the annual allowance remains for the first year.`;
  if (yearly * Math.round(v.years) > lifetimeRoom) {
    return `At this rate the tax-free savings lifetime limit of ${rands(TFSA.lifetimeLimit)} is reached before the term ends. Only ${rands(lifetimeRoom)} can still be contributed.`;
  }
  return null;
}

export function compareWrappers(v: WrapperComparisonValues): WrapperResult[] {
  const years = Math.round(v.years);
  const gross = rate(v.annualReturn - v.annualFees);
  const marginal = rate(v.marginalRate);
  const interestShare = rate(v.interestShare);
  const monthly = monthlyEffectiveRate(gross);

  // Retirement annuity: the contribution is deductible, so the same cost
  // after tax buys a larger contribution. No tax inside. At retirement a
  // third can be taken as a lump sum; the rest is taxed as it is drawn.
  // The same take-home budget can fund at most the budget plus the
  // tax saved on the annual deduction cap, even at the highest marginal rate.
  const raContribution = Math.min(
    v.monthlyContribution / (1 - marginal),
    v.monthlyContribution + (RA.annualCap * marginal) / 12,
  );
  const raValue = futureValueOfMonthlyPayments(raContribution, monthly, years * 12);
  const lumpSum = raValue * TAX_YEAR.retirementLumpSums.maxCashShare;
  // Contributions above the cap remain undeducted each year. Offset them
  // once at retirement, first against cash and then against annuity income.
  const carried = Math.max(0, raContribution * 12 - RA.annualCap) * years;
  const taxableCash = Math.max(0, lumpSum - carried);
  const taxablePension = Math.max(0, raValue - lumpSum - Math.max(0, carried - lumpSum));
  const raTax = retirementLumpSumTax(taxableCash) + taxablePension * rate(v.retirementTaxRate);

  // Tax-free savings: no tax going in, inside or coming out.
  const tfsaValue = futureValueOfMonthlyPayments(v.monthlyContribution, monthly, years * 12);

  // Endowment: taxed inside the policy at 30%, gains included, nothing more on the way out.
  const endowment = growTaxed(
    v.monthlyContribution,
    years,
    gross,
    interestShare,
    TAX_YEAR.endowmentWrapperRate,
  );
  const endowmentTax =
    Math.max(0, endowment.value - endowment.baseCost) *
    CG.inclusionRate.individual *
    TAX_YEAR.endowmentWrapperRate;

  // Unit trust: interest taxed each year at the investor's rate, and capital
  // gains tax on the growth when it is sold.
  const unitTrust = growTaxed(v.monthlyContribution, years, gross, interestShare, marginal);
  const unitTrustTax =
    Math.max(0, unitTrust.value - unitTrust.baseCost - CG.annualExclusion) *
    CG.inclusionRate.individual *
    marginal;

  return [
    { label: 'Retirement annuity', invested: raContribution, value: raValue, tax: raTax },
    ...(taxFreeRestriction(v)
      ? []
      : [{ label: 'Tax-free savings', invested: v.monthlyContribution, value: tfsaValue, tax: 0 }]),
    {
      label: 'Endowment',
      invested: v.monthlyContribution,
      value: endowment.value,
      tax: endowmentTax,
    },
    {
      label: 'Unit trust',
      invested: v.monthlyContribution,
      value: unitTrust.value,
      tax: unitTrustTax,
    },
  ].map((wrapper) => ({ ...wrapper, afterTax: wrapper.value - wrapper.tax }));
}

export const wrapperComparisonCalculator: CalculatorDefinition<WrapperComparisonValues> = {
  id: 'wrapper-comparison',
  title: 'Investment wrapper comparison',
  area: 'investment',
  summary:
    'Compares a retirement annuity, tax-free savings, an endowment and a unit trust after tax.',
  answers: 'Where should my monthly saving go?',
  needs: [
    'The monthly saving, out of take-home pay',
    'Term in years',
    'Marginal tax rate now, and the average rate expected in retirement',
  ],
  gives: [
    'Value after tax in each wrapper',
    'The tax each one pays, and when',
    'Which leaves the most on these assumptions',
  ],
  fields: [
    {
      key: 'monthlyContribution',
      label: 'Monthly saving, out of take-home pay',
      kind: 'currency',
    },
    { key: 'years', label: 'Term', kind: 'number', unit: 'years' },
    {
      key: 'contributedToDate',
      label: 'Paid into tax-free savings over all years',
      kind: 'currency',
      help: 'Count contributions across all accounts, including money later withdrawn.',
    },
    { key: 'contributedThisYear', label: 'Of which this tax year', kind: 'currency' },
    { key: 'marginalRate', label: 'Marginal tax rate now', kind: 'percent' },
    {
      key: 'retirementTaxRate',
      label: 'Average tax rate on income in retirement',
      kind: 'percent',
      assumption: true,
    },
    { key: 'annualReturn', label: 'Return before fees', kind: 'percent', assumption: true },
    { key: 'annualFees', label: 'Total yearly fees', kind: 'percent', assumption: true },
    {
      key: 'interestShare',
      label: 'Share of the return that is interest',
      kind: 'percent',
      assumption: true,
      help: 'The rest is taken to be capital growth, taxed only when sold.',
    },
  ],
  defaults: {
    monthlyContribution: 3000,
    contributedToDate: 0,
    contributedThisYear: 0,
    years: 20,
    marginalRate: 39,
    retirementTaxRate: 20,
    annualReturn: 10,
    annualFees: 1,
    interestShare: 30,
  },
  problem(v) {
    if (!isNumber(v.monthlyContribution) || v.monthlyContribution <= 0) {
      return 'Enter the monthly saving.';
    }
    // Saved comparisons from before these fields were added assumed a fresh account.
    const paid = v.contributedToDate ?? 0;
    const thisYear = v.contributedThisYear ?? 0;
    if (!isNumber(paid) || paid < 0 || !isNumber(thisYear) || thisYear < 0) {
      return 'Enter tax-free contributions of zero or more.';
    }
    if (thisYear > paid) return 'Tax-free contributions this year cannot exceed the total paid in.';
    if (!isNumber(v.years) || v.years < 1 || v.years > 60) return 'Enter between 1 and 60 years.';
    return (
      percentProblem(v.marginalRate, 'a marginal tax rate', 0, 45) ??
      percentProblem(v.retirementTaxRate, 'a tax rate in retirement', 0, 45) ??
      netReturnProblem(v.annualReturn, v.annualFees) ??
      percentProblem(v.interestShare, 'a share', 0, 100)
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    // Whole rands, so the value after tax is the value less the tax as shown.
    const wrappers = compareWrappers(v).map((wrapper) => {
      const value = Math.round(wrapper.value);
      const tax = Math.round(wrapper.tax);
      return { ...wrapper, value, tax, afterTax: value - tax };
    });
    const ranked = [...wrappers].sort((a, b) => b.afterTax - a.afterTax);
    const best = ranked[0];
    const worst = ranked[ranked.length - 1];
    const comparison =
      best.afterTax === worst.afterTax
        ? `all eligible wrappers leave the same amount at ${rands(best.afterTax)}`
        : `${best.label.toLowerCase()} leaves the most at ${rands(best.afterTax)} and ${worst.label.toLowerCase()} the least at ${rands(worst.afterTax)}`;
    const restriction = taxFreeRestriction(v);

    const notes = [
      `Every wrapper holds the same investments, earning ${percentText(v.annualReturn)} less ${percentText(v.annualFees)} in fees a year, of which ${percentText(v.interestShare)} is interest and the rest capital growth. Rates and limits are those of the ${TAX_YEAR.label} tax year, applied through the term.`,
      `Retirement annuity: assuming enough income under the ${percentText(RA.rate * 100)} limit and no other fund contributions, ${rands(v.monthlyContribution)} of take-home pay buys a contribution of ${rands(wrappers[0].invested)}. There is no tax inside. At retirement a third is taken as a lump sum on the retirement table and the rest is taxed at ${percentText(v.retirementTaxRate)} as it is drawn. The money cannot be reached before 55.`,
      `Tax-free savings: no tax at all, within ${rands(TFSA.annualLimit)} a year and ${rands(TFSA.lifetimeLimit)} in a lifetime.`,
      `Endowment: taxed inside the policy at ${percentText(TAX_YEAR.endowmentWrapperRate * 100)} whatever the investor's own rate, with a five-year restriction on withdrawals.`,
      `Unit trust: interest is taxed each year at ${percentText(v.marginalRate)} and the growth is subject to capital gains tax when sold, after the ${rands(CG.annualExclusion)} annual exclusion. The yearly interest exemption is ignored, which is fair where the investor's other interest already uses it.`,
      'Dividends tax is the same in the endowment and the unit trust and is left out; a retirement annuity and a tax-free account do not pay it, so both are slightly better than shown.',
    ];
    if (restriction)
      notes.unshift(`Tax-free savings is excluded from this comparison. ${restriction}`);

    if (wrappers[0].invested * 12 > RA.annualCap) {
      notes.push(
        `A retirement annuity contribution of ${rands(wrappers[0].invested * 12)} a year is more than the ${rands(RA.annualCap)} that can be deducted in a year. Only the capped deduction funds extra saving. The excess reduces the taxable cash at retirement and any balance reduces taxable pension income.`,
      );
    }

    return {
      headline: `After ${durationText(years * 12)} and after tax, ${comparison}, for the same ${rands(v.monthlyContribution)} a month of take-home pay.${restriction ? ' Tax-free savings cannot take the full plan.' : ''}`,
      figures: wrappers.map((wrapper) => ({
        label: wrapper.label,
        value: wrapper.afterTax,
        format: 'currency' as const,
        tone: wrapper.afterTax === best.afterTax ? ('ok' as const) : ('neutral' as const),
        meta: `After ${rands(wrapper.tax)} of tax at the end`,
      })),
      tables: [
        {
          title: `After ${durationText(years * 12)}`,
          columns: [
            { label: 'Wrapper' },
            { label: 'Invested a month', format: 'currency' },
            { label: 'Value before tax', format: 'currency' },
            { label: 'Tax at the end', format: 'currency' },
            { label: 'Value after tax', format: 'currency' },
          ],
          rows: wrappers.map((wrapper) => [
            wrapper.label,
            wrapper.invested,
            wrapper.value,
            wrapper.tax,
            wrapper.afterTax,
          ]),
        },
      ],
      notes,
    };
  },
};
