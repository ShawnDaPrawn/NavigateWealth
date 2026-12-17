/**
 * The figures across the top of the adviser's client Overview and the
 * "At a glance" facts beside "What needs doing".
 *
 * Pure: the overview hook's figures and the profile in, display strings out.
 * Nothing is invented: a figure the record does not hold reads "Not recorded"
 * or "—", never a zero dressed up as a value.
 */
import type { ProfileData } from '../../types';
import { fmt } from './format';

export type FigureTone = 'ok' | 'warn' | 'bad';

export interface OverviewFigure {
  label: string;
  value: string;
  meta: string;
  /** Colours the meta line as a status pill (financial health only). */
  tone?: FigureTone;
}

export interface OverviewFigureInputs {
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  portfolioValue: number;
  monthlyPremiums: number;
  policyCount: number;
  grossMonthly: number;
  /** Premiums as a percentage of gross monthly income. */
  premiumToIncomeRatio: number;
  healthScore: number;
  healthLabel: string;
}

/** Whole rands, with "R" held to its amount by a no-break space. */
const money = (n: number) => fmt(Math.round(n)).replace('R ', 'R\u00a0');

function healthTone(score: number): FigureTone {
  if (score >= 75) return 'ok';
  if (score >= 50) return 'warn';
  return 'bad';
}

export function overviewFigures(input: OverviewFigureInputs): OverviewFigure[] {
  const hasBalanceSheet = input.totalAssets > 0 || input.totalLiabilities > 0;
  const policies =
    input.policyCount === 0
      ? 'No policies on record'
      : `${input.policyCount} ${input.policyCount === 1 ? 'policy' : 'policies'}`;
  return [
    {
      label: 'Net worth',
      value: hasBalanceSheet ? money(input.netWorth) : '—',
      meta: hasBalanceSheet
        ? `Assets ${money(input.totalAssets)} less debt ${money(input.totalLiabilities)}`
        : 'No assets or debt recorded',
    },
    {
      label: 'Portfolio value',
      value: money(input.portfolioValue),
      meta: 'Retirement and investments',
    },
    {
      label: 'Monthly premiums',
      value: money(input.monthlyPremiums),
      meta: policies,
    },
    {
      label: 'Premiums / income',
      value: input.grossMonthly > 0 ? `${Math.round(input.premiumToIncomeRatio)}%` : '—',
      meta:
        input.grossMonthly > 0
          ? `Of gross income ${money(input.grossMonthly)} pm`
          : 'No income recorded',
    },
    {
      label: 'Financial health',
      value: String(input.healthScore),
      meta: input.healthLabel,
      tone: healthTone(input.healthScore),
    },
  ];
}

export interface GlanceFact {
  label: string;
  value: string;
}

const NOT_RECORDED = 'Not recorded';

/** "domestic-partnership" -> "Domestic partnership". */
function readable(value: string | undefined | null): string {
  const text = (value ?? '').trim().replace(/[-_]+/g, ' ');
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

function occupation(p: Partial<ProfileData>): string {
  const employers = p.employers ?? [];
  const primary = employers.find((e) => e.isPrimary === true) ?? employers[0];
  if (primary?.jobTitle?.trim()) return primary.jobTitle.trim();
  return readable(p.employmentStatus) || NOT_RECORDED;
}

function perMonth(amount: number | undefined): string {
  const value = Number(amount) || 0;
  return value > 0 ? `${money(value)} pm` : NOT_RECORDED;
}

export function glanceFacts(
  profile: Partial<ProfileData> | null | undefined,
  age: number | null,
): GlanceFact[] {
  const p = profile ?? {};
  const dependants = (p.familyMembers ?? []).filter((m) => m.isFinanciallyDependent).length;
  const smoker = p.smokerStatus === true ? 'Yes' : p.smokerStatus === false ? 'No' : NOT_RECORDED;
  return [
    { label: 'Age', value: age === null ? NOT_RECORDED : String(age) },
    { label: 'Marital status', value: readable(p.maritalStatus) || NOT_RECORDED },
    { label: 'Occupation', value: occupation(p) },
    { label: 'Dependants', value: dependants === 0 ? 'None' : String(dependants) },
    { label: 'Gross income', value: perMonth(p.grossMonthlyIncome || p.grossIncome) },
    { label: 'Net income', value: perMonth(p.netMonthlyIncome || p.netIncome) },
    {
      label: 'Risk profile',
      value: p.riskAssessment?.riskCategory?.trim() || 'Not completed',
    },
    { label: 'Smoker', value: smoker },
  ];
}
