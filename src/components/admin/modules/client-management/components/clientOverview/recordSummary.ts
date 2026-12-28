/**
 * The figures across the top of the adviser's client Overview and the
 * "At a glance" facts beside "What needs doing".
 *
 * Pure: the overview hook's figures and the profile in, display strings out.
 * Nothing is invented: a figure the record does not hold reads "Not recorded"
 * or "—", never a zero dressed up as a value.
 */
import {
  EMPLOYMENT_STATUS_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  answerLabel,
} from '@/shared/client-profile';
import type { ProfileData } from '../../types';
import { money } from './format';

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

/** The employer marked as the main one, or else the first on file. */
export function primaryEmployer(p: Partial<ProfileData>) {
  const employers = p.employers ?? [];
  return employers.find((e) => e.isPrimary === true) ?? employers[0];
}

function occupation(p: Partial<ProfileData>): string {
  const jobTitle = primaryEmployer(p)?.jobTitle?.trim();
  if (jobTitle) return jobTitle;
  return answerLabel(EMPLOYMENT_STATUS_OPTIONS, p.employmentStatus) || NOT_RECORDED;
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
    {
      label: 'Marital status',
      value: answerLabel(MARITAL_STATUS_OPTIONS, p.maritalStatus) || NOT_RECORDED,
    },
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
