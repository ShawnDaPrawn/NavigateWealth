/**
 * The client report's shape: what `reportModel.ts` builds and `reportPdf.ts`
 * draws. A page is a list of blocks, so a new page needs no new drawing code.
 */
import type { BudgetSplit } from '@/shared/budget/budgetSplit';
import type { Fund } from '@/shared/funds/fund';
import type { OverviewPolicy as Policy } from '../../admin/modules/client-management';
import type { ProductHolding } from '../../pages/portfolio/api';
import type { Cell, Table, Tone } from '@/utils/pdf/brandPdf';
import type { HomePlan } from '../home/homePlan';

export type { Cell, Table, Tone };

/** One figure in a row of figures: "Net worth / R3,180,000 / up R186,000". */
export interface Stat {
  label: string;
  value: string;
  sub?: string;
  tone?: Tone;
}

/** Two figures set against each other as bars, e.g. on course for, against needed. */
export interface Bar {
  label: string;
  value: number;
  text: string;
  tone?: Tone;
}

export type Block =
  | { kind: 'stats'; stats: Stat[] }
  | { kind: 'table'; table: Table }
  | { kind: 'text'; heading?: string; paragraphs: string[] }
  /** Points to note, each a lead in bold and what follows. */
  | { kind: 'points'; heading?: string; points: Array<{ lead: string; text: string }> }
  | { kind: 'bars'; heading: string; caption?: string; bars: Bar[] }
  | { kind: 'notes'; notes: string[] };

export interface ReportPage {
  /** Running title on the page and in the footer. */
  title: string;
  /** What the page covers, in a sentence under the title. */
  lead: string;
  blocks: Block[];
}

/** One plan area on the at-a-glance page. */
export interface AreaRow {
  area: string;
  status: Cell;
  where: string;
  /** The title of the section page that covers it, for its page number. */
  section?: string;
}

export interface Glance {
  points: Array<{ lead: string; text: string }>;
  about: string[];
  /** e.g. "Measured against the needs analyses published 3 Sep 2026". */
  caption: string;
  areas: AreaRow[];
}

export interface Report {
  clientName: string;
  /** "16 Dec 2026, 09:14". */
  asAt: string;
  /** "16 December 2026". */
  day: string;
  adviser?: string;
  /** "3 September 2026", when the newest published analysis was published. */
  lastReviewed?: string;
  /** A publication can predate the recording of publication dates. */
  hasPublishedReview?: boolean;
  /** The headline figures on the cover. */
  cover: Stat[];
  /** Page 2: the summary in a few sentences, then the plan areas. */
  glance: Glance;
  /** Section pages, in order; each starts a page. */
  sections: ReportPage[];
  fileName: string;
}

/** The part of `useClientOverviewData`'s result the report reads. */
export interface OverviewForReport {
  policiesByCategory: Record<string, Policy[] | undefined>;
  fnaResultsMap: Record<string, Record<string, unknown> | null>;
  fnaStatuses: ReadonlyArray<{
    key: string;
    status?: string;
    publishedAt?: string;
    /** True until the needs analyses have loaded. */
    loading?: boolean;
  }>;
  /** The needs analyses could not be loaded. */
  fnaFailed?: boolean;
  /** The profile, policies or product definitions could not be loaded. */
  loadError?: unknown;
  /** The read-only balance sheet, including linked policy values. */
  balanceAssets?: ReportProfile['assets'];
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  totalAllPremiums: number;
  /** Home's split excludes policies already deducted from take-home pay. */
  budget?: BudgetSplit;
  /** The client's profile as last saved; null while it loads or if it failed. */
  profile?: ReportProfile | null;
}

/** The part of the client's profile the report reads. */
export interface ReportProfile {
  assets?: ReadonlyArray<{
    name?: string;
    description?: string;
    type?: string;
    customType?: string;
    value?: number;
  }>;
  liabilities?: ReadonlyArray<{
    name?: string;
    type?: string;
    customType?: string;
    provider?: string;
    outstandingBalance?: number;
    monthlyPayment?: number;
    interestRate?: number;
  }>;
  budgetExpenses?: ReadonlyArray<{ amount?: number; category?: string }>;
  familyMembers?: ReadonlyArray<{
    fullName?: string;
    relationship?: string;
    dateOfBirth?: string;
    isFinanciallyDependent?: boolean;
  }>;
  grossMonthlyIncome?: number;
  grossIncome?: number;
  netMonthlyIncome?: number;
  netIncome?: number;
  maritalStatus?: string;
  maritalRegime?: string;
}

export interface ReportInput {
  clientName: string;
  now: Date;
  overview: OverviewForReport;
  holdings: ProductHolding[];
  plan: HomePlan;
  /** The adviser's name, when one is assigned. */
  adviser?: string;
  /**
   * The funds the policies hold, fetched from the fund library at the moment
   * of download; null when the library could not be reached.
   */
  funds?: ReadonlyMap<string, Fund> | null;
  /** What is waiting for the client: documents to sign, requests in progress. */
  waiting?: ReadonlyArray<{ kind: 'Sign' | 'In progress'; title: string }>;
}
