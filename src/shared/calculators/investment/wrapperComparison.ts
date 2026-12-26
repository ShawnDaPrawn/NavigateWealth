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
  escalationProblem,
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
  contributionEscalation: number;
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
 * One monthly payment amount per year. For taxable investments, only
 * interest is taxed during the term and added to the base cost after tax.
 */
function projectInvestment(
  payments: number[],
  grossReturn: number,
  interestShare = 0,
  incomeRate = 0,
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
  for (const payment of payments) {
    const opening = value;
    for (let month = 0; month < 12; month++) value = value * (1 + monthly) + payment;
    const paid = payment * 12;
    baseCost += paid + (value - opening - paid) * interestPart;
  }
  return { value, baseCost };
}

export interface WrapperResult {
  label: string;
  /** Monthly contribution in the first year. */
  invested: number;
  value: number;
  tax: number;
  afterTax: number;
}

// Every wrapper must take the whole schedule. The first year shares its
// annual allowance with contributions already made in this tax year.
function taxFreeRestriction(v: WrapperComparisonValues, payments: number[]): string | null {
  const lifetimeRoom = Math.max(0, TFSA.lifetimeLimit - (v.contributedToDate ?? 0));
  const yearRoom = Math.max(0, TFSA.annualLimit - (v.contributedThisYear ?? 0));
  if (!lifetimeRoom) return 'The lifetime contribution limit has already been reached.';
  let total = 0;
  for (const [year, payment] of payments.entries()) {
    const yearly = payment * 12;
    if (yearly > TFSA.annualLimit + 0.005) {
      return `In year ${year + 1}, ${rands(payment)} a month is more than the tax-free savings limit of ${rands(TFSA.annualLimit / 12)} a month.`;
    }
    if (year === 0 && yearly > yearRoom + 0.005)
      return `Only ${rands(yearRoom)} of the annual allowance remains for the first year.`;
    total += yearly;
    if (total > lifetimeRoom + 0.005) {
      return `At this rate the tax-free savings lifetime limit of ${rands(TFSA.lifetimeLimit)} is reached before the term ends. Only ${rands(lifetimeRoom)} can still be contributed.`;
    }
  }
  return null;
}

function projectWrappers(v: WrapperComparisonValues) {
  const years = Math.round(v.years);
  const gross = rate(v.annualReturn - v.annualFees);
  const marginal = rate(v.marginalRate);
  const interestShare = rate(v.interestShare);
  const increase = rate(v.contributionEscalation ?? 0);
  const payments: number[] = [];
  let payment = v.monthlyContribution;
  for (let year = 0; year < years; year++) {
    payments.push(payment);
    payment *= 1 + increase;
  }
  const restriction = taxFreeRestriction(v, payments);

  // Recalculate what the same take-home budget buys each year. Only the
  // deductible part generates tax savings to reinvest in the annuity.
  const raPayments = payments.map((amount) =>
    Math.min(amount / (1 - marginal), amount + (RA.annualCap * marginal) / 12),
  );
  const raValue = projectInvestment(raPayments, gross).value;
  const lumpSum = raValue * TAX_YEAR.retirementLumpSums.maxCashShare;
  // Offset undeducted contributions once, against cash then pension income.
  const carried = raPayments.reduce(
    (sum, amount) => sum + Math.max(0, amount * 12 - RA.annualCap),
    0,
  );
  const taxableCash = Math.max(0, lumpSum - carried);
  const taxablePension = Math.max(0, raValue - lumpSum - Math.max(0, carried - lumpSum));
  const raTax = retirementLumpSumTax(taxableCash) + taxablePension * rate(v.retirementTaxRate);

  // Tax-free savings: no tax going in, inside or coming out.
  const tfsaValue = projectInvestment(payments, gross).value;

  // Endowment: taxed inside the policy at 30%, gains included, nothing more on the way out.
  const endowment = projectInvestment(
    payments,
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
  const unitTrust = projectInvestment(payments, gross, interestShare, marginal);
  const unitTrustTax =
    Math.max(0, unitTrust.value - unitTrust.baseCost - CG.annualExclusion) *
    CG.inclusionRate.individual *
    marginal;

  const wrappers = [
    { label: 'Retirement annuity', invested: raPayments[0], value: raValue, tax: raTax },
    ...(restriction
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
  return { wrappers, restriction, peakAnnualRA: Math.max(...raPayments) * 12 };
}

export function compareWrappers(v: WrapperComparisonValues): WrapperResult[] {
  return projectWrappers(v).wrappers;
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
      key: 'contributionEscalation',
      label: 'Yearly contribution increase',
      kind: 'percent',
      assumption: true,
    },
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
    contributionEscalation: 0,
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
      escalationProblem(v.contributionEscalation ?? 0, 'a yearly contribution increase') ??
      percentProblem(v.marginalRate, 'a marginal tax rate', 0, 45) ??
      percentProblem(v.retirementTaxRate, 'a tax rate in retirement', 0, 45) ??
      netReturnProblem(v.annualReturn, v.annualFees) ??
      percentProblem(v.interestShare, 'a share', 0, 100)
    );
  },
  compute(v) {
    const years = Math.round(v.years);
    // Whole rands, so the value after tax is the value less the tax as shown.
    const { wrappers: values, restriction, peakAnnualRA } = projectWrappers(v);
    const wrappers = values.map((wrapper) => {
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
    const increase = v.contributionEscalation ?? 0;
    const saving =
      increase === 0
        ? `the same ${rands(v.monthlyContribution)} a month of take-home pay`
        : `a starting monthly saving of ${rands(v.monthlyContribution)} changing by ${percentText(increase)} a year`;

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

    if (peakAnnualRA > RA.annualCap + 0.005) {
      notes.push(
        `The highest yearly retirement annuity contribution of ${rands(peakAnnualRA)} is more than the ${rands(RA.annualCap)} that can be deducted in a year. Only the capped deduction funds extra saving. The excess reduces the taxable cash at retirement and any balance reduces taxable pension income.`,
      );
    }

    return {
      headline: `After ${durationText(years * 12)} and after tax, ${comparison}, for ${saving}.${restriction ? ' Tax-free savings cannot take the full plan.' : ''}`,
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
            {
              label: increase === 0 ? 'Invested a month' : 'Invested a month to start',
              format: 'currency',
            },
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
