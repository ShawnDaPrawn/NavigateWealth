/**
 * What the PDF of a client's overview says: the figures of the page the
 * adviser has open, in the page's words. The server prints it
 * (`POST /reporting/client-overview-pdf`).
 *
 * Pure: the overview in, the report out. `useOverviewReport.ts` fetches what
 * the page does not hold and saves the file.
 */
import {
  EMPLOYMENT_STATUS_OPTIONS,
  GENDER_OPTIONS,
  MARITAL_REGIME_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  RELATIONSHIP_OPTIONS,
  answerLabel,
  isMarried,
  smokingAnswer,
} from '@/shared/client-profile';
import type {
  ClientOverviewReportData,
  ReportNetWorthSnapshot,
  ReportProfile,
} from '@/shared/client-overview/reportData';
import { getAssetTypeLabel, getLiabilityTypeLabel } from '@/shared/formatting/balanceSheetLabels';
import type { Client, ProfileData } from '../../types';
import { deriveAccountStatus } from '../../utils';
import { clientHeaderPills } from '../clientHeaderStatus';
import { ACTION_KIND } from './actionItems';
import { assetsByKind } from './charts';
import { addressLine } from './format';
import { gapName } from './gapAnalysis';
import { healthReading } from './healthScore';
import type { SchemaField } from './policyFields';
import { portfolioRows } from './portfolioRows';
import { primaryEmployer } from './recordSummary';
import type { ClientOverviewData } from './useClientOverviewData';

/** The part of the overview the report states. */
export type ReportedOverview = Pick<
  ClientOverviewData,
  | 'actionItems'
  | 'age'
  | 'allPolicies'
  | 'assetAllocationData'
  | 'cashflowData'
  | 'categoryKPIs'
  | 'documentChecklist'
  | 'fnaStatuses'
  | 'gapAnalysis'
  | 'grossAnnual'
  | 'grossMonthly'
  | 'healthScore'
  | 'insuranceCoverageItems'
  | 'investmentCurrentValue'
  | 'kpiValues'
  | 'netMonthly'
  | 'netWorth'
  | 'p'
  | 'premiumToIncomeRatio'
  | 'retirementCurrentValue'
  | 'retirementSavingsRate'
  | 'totalAllPremiums'
  | 'totalAssets'
  | 'totalDisability'
  | 'totalLiabilities'
  | 'totalLifeCover'
  | 'totalMonthlyDebt'
  | 'totalSevereIllness'
>;

export interface OverviewReportInput {
  client: Client;
  overview: ReportedOverview;
  /** The policies' fields, to find each policy's number by. */
  fieldsByCategory: Record<string, SchemaField[] | undefined>;
  /** Oldest first; empty when none are saved or they could not be read. */
  netWorthHistory: ReportNetWorthSnapshot[];
  now: Date;
}

/** An ID number shows the birth date and its last two digits; anything shorter only its end. */
function maskedId(id: string | undefined): string | undefined {
  const number = id?.trim();
  if (!number) return undefined;
  return `${number.length >= 13 ? number.slice(0, 6) : ''}****${number.slice(-2)}`;
}

/** Out of 30: ten questions, up to three points each. */
const RISK_SCORE_MAX = 30;

function reportProfile(p: ProfileData, client: Client, age: number | null): ReportProfile {
  const employer = primaryEmployer(p);
  const risk = p.riskAssessment;
  const smoking = smokingAnswer(p);
  return {
    title: p.title,
    firstName: p.firstName,
    middleName: p.middleName,
    lastName: p.lastName,
    dateOfBirth: p.dateOfBirth,
    age,
    gender: answerLabel(GENDER_OPTIONS, p.gender),
    maskedIdNumber: maskedId(client.idNumber || p.idNumber),
    taxNumber: p.taxNumber,
    nationality: p.nationality,
    maritalStatus: answerLabel(MARITAL_STATUS_OPTIONS, p.maritalStatus),
    maritalRegime: isMarried(p.maritalStatus)
      ? answerLabel(MARITAL_REGIME_OPTIONS, p.maritalRegime)
      : undefined,
    smokerStatus: smoking ? smoking === 'current' : undefined,
    email: client.email || p.email,
    phone: p.phoneNumber,
    address: addressLine(p),
    employmentStatus: answerLabel(EMPLOYMENT_STATUS_OPTIONS, p.employmentStatus),
    employer: employer?.employerName || p.selfEmployedCompanyName || undefined,
    position: employer?.jobTitle || undefined,
    industry: employer?.industry || p.selfEmployedIndustry || undefined,
    riskProfile: risk?.riskCategory
      ? `${risk.riskCategory} (score ${risk.totalScore} of ${RISK_SCORE_MAX})`
      : undefined,
  };
}

export function overviewReport({
  client,
  overview,
  fieldsByCategory,
  netWorthHistory,
  now,
}: OverviewReportInput): ClientOverviewReportData {
  const { p, cashflowData: cashflow, documentChecklist } = overview;
  const documents = (status: string) => documentChecklist.filter((d) => d.status === status).length;

  return {
    client: {
      firstName: client.firstName,
      lastName: client.lastName,
      preferredName: client.preferredName,
      email: client.email,
      applicationNumber: client.applicationNumber,
      applicationStatus: clientHeaderPills(
        deriveAccountStatus(client),
        client.applicationStatus === 'approved',
      )
        .map((pill) => pill.label)
        .join(', '),
      createdAt: client.createdAt,
    },
    profile: p ? reportProfile(p, client, overview.age) : null,
    financials: {
      grossMonthly: overview.grossMonthly,
      grossAnnual: overview.grossAnnual,
      netMonthly: overview.netMonthly,
      totalAllPremiums: overview.totalAllPremiums,
      totalLifeCover: overview.totalLifeCover,
      totalSevereIllness: overview.totalSevereIllness,
      totalDisability: overview.totalDisability,
      retirementCurrentValue: overview.retirementCurrentValue,
      investmentCurrentValue: overview.investmentCurrentValue,
      totalAssets: overview.totalAssets,
      totalLiabilities: overview.totalLiabilities,
      netWorth: overview.netWorth,
      premiumToIncomeRatio: overview.premiumToIncomeRatio,
      retirementSavingsRate: overview.retirementSavingsRate,
      totalMonthlyDebt: overview.totalMonthlyDebt,
    },
    policySummary: portfolioRows(overview.allPolicies, fieldsByCategory).map((row) => ({
      category: row.category,
      provider: row.name,
      number: row.number || undefined,
      coverOrValue: row.coverOrValue,
      premium: row.premium ?? 0,
    })),
    gapAnalysis: overview.gapAnalysis.map((g) => ({
      label: gapName(g),
      status: g.status,
      current: g.current,
      recommended: g.recommended,
      detail: g.detail,
    })),
    fnaStatuses: overview.fnaStatuses.map((f) => ({
      name: f.name,
      status: f.status,
      updatedAt: f.updatedAt,
      publishedAt: f.publishedAt,
      nextReviewDue: f.nextReviewDue,
    })),
    actionItems: overview.actionItems.map((item) => ({
      priority: item.priority,
      category: ACTION_KIND[item.category],
      title: item.title,
      detail: item.detail,
    })),
    assets: (p?.assets ?? []).map((a) => ({
      description: a.name || getAssetTypeLabel(a),
      value: Number(a.value) || 0,
    })),
    liabilities: (p?.liabilities ?? []).map((l) => ({
      description: l.name || getLiabilityTypeLabel(l),
      outstandingBalance: Number(l.outstandingBalance) || 0,
      monthlyPayment: Number(l.monthlyPayment) || 0,
    })),
    dependants: (p?.familyMembers ?? []).map((m) => ({
      name: m.fullName || 'Unnamed',
      relationship: answerLabel(RELATIONSHIP_OPTIONS, m.relationship),
      dateOfBirth: m.dateOfBirth,
      isFinanciallyDependent: !!m.isFinanciallyDependent,
    })),
    healthScore: overview.healthScore ?? undefined,
    healthLabel: healthReading(overview.healthScore).label,
    kpiSummary: overview.kpiValues.map((k) => ({
      id: k.id,
      displayValue: k.displayValue,
      status: k.status,
      detail: k.detail,
    })),
    cashflow: {
      grossIncome: cashflow.grossIncome,
      netIncome: cashflow.netIncome,
      netIncomeEstimated: cashflow.netIncomeEstimated,
      totalPremiums: overview.totalAllPremiums,
      debtPayments: cashflow.debtPayments,
    },
    insuranceCoverage: overview.insuranceCoverageItems.map((item) => ({
      label: item.label,
      existing: item.existing,
      recommended: item.recommended,
    })),
    assetAllocation: assetsByKind(overview.assetAllocationData).map(({ label, value }) => ({
      type: label,
      value,
    })),
    categoryKPIs: overview.categoryKPIs.map((c) => ({
      label: c.label,
      policyCount: c.policyCount,
      monthlyPremium: c.monthlyPremium,
      headlineValue: c.headlineValue,
      headlineLabel: c.headlineLabel,
    })),
    documentsChecklist: {
      total: documentChecklist.length - documents('not-applicable'),
      available: documents('available'),
      missing: documents('missing'),
      items: documentChecklist.map((d) => ({
        label: d.label,
        category: d.category,
        status: d.status,
      })),
    },
    netWorthHistory: netWorthHistory.length > 0 ? netWorthHistory : undefined,
    generatedAt: now.toISOString(),
  };
}
