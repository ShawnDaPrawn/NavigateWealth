/**
 * What the app sends to have a client's overview written as a PDF
 * (`POST /reporting/client-overview-pdf`), and what the server prints from it.
 *
 * WHY ONE DESCRIPTION: the two sides each had their own. The app sent the
 * health scores under other names than the ones the server printed, and since
 * the app's record was untyped nothing noticed: every report said "Protection
 * Score undefined/100". With this type on both sides such a difference does
 * not compile.
 *
 * The app and the server are released apart, so a page can be a version older
 * or newer than the server it asks. A field added later is therefore optional,
 * and the server prints a sound report without it.
 *
 * Figures arrive in rand. An amount that is not on file is 0 (the profile
 * stores it so), and the report prints "Not recorded" for it, not "R 0".
 */

export interface ReportClient {
  firstName: string;
  lastName: string;
  preferredName?: string;
  email: string;
  applicationNumber?: string;
  /** Where the client stands, in the page's words: "Active", "In application", "Suspended". */
  applicationStatus: string;
  createdAt: string;
}

/** The answers of the profile, already in words. */
export interface ReportProfile {
  title?: string;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  dateOfBirth?: string;
  age: number | null;
  gender?: string;
  maskedIdNumber?: string;
  taxNumber?: string;
  nationality?: string;
  maritalStatus?: string;
  maritalRegime?: string;
  /** Left out when nobody has asked. */
  smokerStatus?: boolean;
  email?: string;
  phone?: string;
  address?: string;
  employmentStatus?: string;
  employer?: string;
  position?: string;
  industry?: string;
  riskProfile?: string;
}

export interface ReportFinancials {
  grossMonthly: number;
  grossAnnual: number;
  netMonthly: number;
  totalAllPremiums: number;
  totalLifeCover: number;
  totalSevereIllness: number;
  totalDisability: number;
  retirementCurrentValue: number;
  investmentCurrentValue: number;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  /** Percentages of the gross income; they say nothing without one. */
  premiumToIncomeRatio: number;
  retirementSavingsRate: number;
  totalMonthlyDebt: number;
}

/** One policy, as a row of the page's Portfolio card. */
export interface ReportPolicy {
  category: string;
  /** Provider and product: "Allan Gray Retirement annuity". */
  provider: string;
  number?: string;
  /** Cover, value or monthly benefit, formatted; "—" when the record holds none. */
  coverOrValue?: string;
  /** A month; 0 when nothing is paid. */
  premium: number;
  /** In rand: what a page sends that was opened before there was `coverOrValue`. */
  coverAmount?: number;
  currentValue?: number;
}

export interface ReportGap {
  label: string;
  status: string;
  current: string;
  recommended: string;
  detail?: string;
}

export interface ReportNeedsAnalysis {
  name: string;
  status: string;
  updatedAt?: string;
  publishedAt?: string;
  nextReviewDue?: string;
}

export interface ReportActionItem {
  priority: string;
  category: string;
  title: string;
  detail?: string;
}

export interface ReportIndicator {
  id: string;
  displayValue: string;
  status: string;
  detail?: string;
}

export interface ReportCashflow {
  grossIncome: number;
  netIncome: number;
  /** No net income is on file: `netIncome` is worked out from the gross one. */
  netIncomeEstimated?: boolean;
  totalPremiums: number;
  debtPayments: number;
}

export interface ReportDocuments {
  total: number;
  available: number;
  missing: number;
  items: Array<{ label: string; category: string; status: string }>;
}

export interface ReportNetWorthSnapshot {
  date: string;
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
}

export interface ClientOverviewReportData {
  client: ReportClient;
  profile: ReportProfile | null;
  financials: ReportFinancials;
  policySummary: ReportPolicy[];
  gapAnalysis: ReportGap[];
  fnaStatuses: ReportNeedsAnalysis[];
  actionItems: ReportActionItem[];
  assets: Array<{ description: string; value: number }>;
  liabilities: Array<{ description: string; outstandingBalance: number; monthlyPayment: number }>;
  dependants: Array<{
    name: string;
    relationship?: string;
    dateOfBirth?: string;
    isFinanciallyDependent: boolean;
  }>;
  /** Out of 100. Left out when there is too little on file to score. */
  healthScore?: number;
  /** The score in a word ("Fair"), or why there is none. */
  healthLabel?: string;
  kpiSummary?: ReportIndicator[];
  cashflow?: ReportCashflow;
  insuranceCoverage?: Array<{ label: string; existing: number; recommended: number }>;
  /** What the client owns by kind, the policies' values included. */
  assetAllocation?: Array<{ type: string; value: number }>;
  categoryKPIs?: Array<{
    label: string;
    policyCount: number;
    monthlyPremium: number;
    headlineValue: string;
    headlineLabel: string;
  }>;
  documentsChecklist?: ReportDocuments;
  /** Oldest first. */
  netWorthHistory?: ReportNetWorthSnapshot[];
  generatedAt: string;
  advisorName?: string;
}
