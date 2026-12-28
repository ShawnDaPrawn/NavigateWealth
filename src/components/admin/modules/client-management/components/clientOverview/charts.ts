/**
 * Chart-data derivations: asset allocation, insurance coverage, cashflow.
 *
 * Split out of `clientOverviewUtils.ts` (1,650 lines), itself an earlier
 * extraction from `ClientOverviewTab.tsx`. Pure functions — no React, no
 * hooks, no I/O.
 */
import { extractRiskFinalNeeds } from './fnaExtract';
import type { MonthlyPremiums } from './policyFields';

// ── What each chart draws (`overview/OverviewCharts.tsx`) ─────────────────

export interface AssetAllocationData {
  /** Profile assets from balance sheet */
  assets: Array<{ type?: string; value?: number; description?: string }>;
  /** Retirement policy current market values */
  retirementValue: number;
  /** Investment policy current market values */
  investmentValue: number;
}

export interface InsuranceCoverageItem {
  riskType: string;
  label: string;
  existing: number;
  recommended: number;
}

export interface CashflowWaterfallData {
  grossIncome: number;
  netIncome: number;
  /** No net income is on file: `netIncome` is worked out from the gross one. */
  netIncomeEstimated: boolean;
  premiums: MonthlyPremiums;
  debtPayments: number;
  /** What is left of the net income; below zero when more goes out than comes in. */
  disposable: number;
}

// ── Chart-data derivations ───────────────────────────────────────────────

export interface AssetAllocationInputs {
  /**
   * The balance-sheet assets only — not the whole profile.
   *
   * This took `profile` and read exactly one field off it, which forced its
   * caller to either depend on the entire profile object (recomputing on every
   * unrelated field change) or narrow the dependency and be flagged by
   * react-hooks/exhaustive-deps for using a value it had not declared. Taking
   * the array makes the real dependency the visible one.
   */
  assets: Array<{ type?: string; value?: number; description?: string }> | null | undefined;
  retirementCurrentValue: number;
  investmentCurrentValue: number;
}

/** Build the asset-allocation chart payload from the profile balance sheet. */
export function deriveAssetAllocation(inputs: AssetAllocationInputs): AssetAllocationData {
  const { assets, retirementCurrentValue, investmentCurrentValue } = inputs;
  return {
    assets: (assets || []).map((a) => ({
      type: a.type,
      value: Number(a.value) || 0,
      description: a.description,
    })),
    retirementValue: retirementCurrentValue,
    investmentValue: investmentCurrentValue,
  };
}

export type AssetKind =
  | 'property'
  | 'retirement'
  | 'investment'
  | 'savings'
  | 'vehicle'
  | 'business'
  | 'personal'
  | 'other';

const ASSET_KIND_LABELS: Record<AssetKind, string> = {
  property: 'Property',
  retirement: 'Retirement Funds',
  investment: 'Investments',
  savings: 'Cash & Savings',
  vehicle: 'Vehicles',
  business: 'Business Interests',
  personal: 'Personal Assets',
  other: 'Other',
};

/**
 * What tells a kind, tried in this order. Short words count only by
 * themselves: "ra" inside "Krugerrand" is no retirement annuity.
 */
const ASSET_KIND_WORDS: [AssetKind, RegExp][] = [
  ['property', /propert|\bhouse\b|\bhome\b|real estate/],
  ['retirement', /retirement|pension|provident|\bra\b/],
  ['investment', /invest|unit trust|shares|equity|\betf\b/],
  ['savings', /saving|cash|money market|deposit|bank/],
  ['vehicle', /vehicle|\bcar\b|motor/],
  ['business', /business|company|partnership/],
  ['personal', /personal|household|collectible|jewel|\bart\b/],
];

function assetKind(type: string | undefined): AssetKind {
  const words = (type ?? '').toLowerCase();
  return ASSET_KIND_WORDS.find(([, pattern]) => pattern.test(words))?.[0] ?? 'other';
}

/**
 * What the client owns by kind, the largest first: the balance sheet's assets
 * and what the retirement and investment policies are worth.
 */
export function assetsByKind(
  data: AssetAllocationData,
): { kind: AssetKind; label: string; value: number }[] {
  const totals = new Map<AssetKind, number>();
  const add = (kind: AssetKind, value: number) => totals.set(kind, (totals.get(kind) ?? 0) + value);
  for (const asset of data.assets) add(assetKind(asset.type), Number(asset.value) || 0);
  add('retirement', data.retirementValue);
  add('investment', data.investmentValue);
  return [...totals]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([kind, value]) => ({ kind, label: ASSET_KIND_LABELS[kind], value }));
}

export interface InsuranceCoverageInputs {
  riskFnaPublished: boolean;
  riskFnaResult: Record<string, unknown> | null;
}

/** Map published Risk-FNA needs into existing-vs-recommended coverage bars. */
export function deriveInsuranceCoverageItems(
  inputs: InsuranceCoverageInputs,
): InsuranceCoverageItem[] {
  const { riskFnaPublished, riskFnaResult } = inputs;
  if (!riskFnaPublished) return [];
  const riskNeeds = extractRiskFinalNeeds(riskFnaResult);
  return riskNeeds
    .filter((n) => n.grossNeed > 0 || n.existingCoverTotal > 0)
    .map((n) => ({
      riskType: n.riskType,
      label: n.label,
      existing: n.existingCoverTotal,
      recommended: n.grossNeed,
    }));
}

export interface CashflowInputs {
  grossMonthly: number;
  netMonthly: number;
  premiums: MonthlyPremiums;
  totalMonthlyDebt: number;
}

/** Build the monthly cash-flow waterfall payload (income -> premiums / debt). */
export function deriveCashflowData(inputs: CashflowInputs): CashflowWaterfallData {
  const { grossMonthly, netMonthly, premiums, totalMonthlyDebt } = inputs;
  // Without a net income on file, about what is left of a salary after tax.
  // It is an estimate, and both the chart and the PDF say so.
  const netIncome = netMonthly > 0 ? netMonthly : grossMonthly * 0.72;
  const totalPremiums = Object.values(premiums).reduce((sum, amount) => sum + amount, 0);
  return {
    grossIncome: grossMonthly,
    netIncome,
    netIncomeEstimated: !(netMonthly > 0),
    premiums,
    debtPayments: totalMonthlyDebt,
    disposable: netIncome - totalPremiums - totalMonthlyDebt,
  };
}
