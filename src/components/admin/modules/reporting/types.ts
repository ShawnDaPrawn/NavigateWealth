import type { ReportDataSource } from './reportSources';

export interface Report {
  id: string;
  name: string;
  description: string;
  category: ReportCategory;
  parameters: Record<string, unknown>;
  lastRunAt?: string;
  outputs: string[];
  createdAt: string;
  /** Saved custom reports: the built-in export they draw on, and the columns kept. */
  dataSource?: ReportDataSource;
  columns?: string[];
  custom?: boolean;
}

/** A saved custom report as the server stores it. */
export interface SavedReportDefinition {
  id: string;
  name: string;
  category: ReportCategory;
  dataSource: ReportDataSource;
  columns: string[];
  format: 'xlsx';
  createdBy: string;
  createdAt: string;
}

/**
 * Represents a single execution of a report
 */
export interface ReportRun {
  id: string;
  reportId: string;
  parameters: Record<string, unknown>;
  status: 'Running' | 'Completed' | 'Failed';
  progress: number;
  startedAt: string;
  completedAt?: string;
  outputFile?: string;
  error?: string;
}

/**
 * Report category for organizing reports
 */
export type ReportCategory = 'clients' | 'financial' | 'activity' | 'compliance' | 'custom';

/**
 * Report format options
 */
export type ReportFormat = 'xlsx' | 'csv' | 'pdf' | 'json';

/**
 * Extended report definition with format
 */
export interface ReportDefinition extends Report {
  format: ReportFormat;
}

// ============================================================================
// BOOK INSIGHTS — the practice's book, totalled and broken down
// ============================================================================

export type BookScope = 'all' | 'clients' | 'applicants';

export type BookMeasure =
  | 'assetsUnderManagement'
  | 'retirementAssets'
  | 'investmentAssets'
  | 'lifeCover'
  | 'disabilityCover'
  | 'severeIllnessCover'
  | 'incomeProtection'
  | 'monthlyPremiums'
  | 'monthlyContributions';

export type BookDimension =
  | 'ageBand'
  | 'gender'
  | 'maritalStatus'
  | 'province'
  | 'employmentStatus'
  | 'incomeBand'
  | 'relationship'
  | 'adviser';

/** One row of a breakdown, or the totals row. Amounts are in rand. */
export interface BookGroup {
  label: string;
  people: number;
  /** People in the group with at least one live policy. */
  withPolicies: number;
  policies: number;
  measures: Record<BookMeasure, number>;
}

/** One day's totals, recorded the first time the figures are read that day. */
export interface BookDailySnapshot {
  date: string;
  recordedAt: string;
  people: number;
  clients: number;
  applicants: number;
  measures: Partial<Record<BookMeasure, number>>;
}

/** One person a screen flags. */
export interface BookOpportunityPerson {
  clientId: string;
  name: string;
  adviser: string;
  /** A rand figure for the conversation; 0 when the screen only counts people. */
  size: number;
  detail: string;
}

/**
 * One screen over the book: people whose record gives an adviser a reason to
 * call. A screen describes the record; it is not a needs analysis.
 */
export interface BookOpportunity {
  id: string;
  title: string;
  conversation: string;
  /** What `size` adds up, or null when the screen only counts people. */
  sizeLabel: string | null;
  people: number;
  size: number;
  /** People who could not be checked because a detail is missing. */
  notAssessed: number;
  /** The missing detail, e.g. "a date of birth". */
  needs: string | null;
  clients: BookOpportunityPerson[];
}

/** `GET /reporting/book-insights`. Vasco's book figures are the same calculation. */
export interface BookInsightsReport {
  generatedAt: string;
  scope: BookScope;
  totals: BookGroup;
  /** Head counts across the whole book, whatever the scope. */
  counts: { people: number; clients: number; applicants: number };
  breakdowns: Record<BookDimension, BookGroup[]>;
  /** People in scope with each dimension recorded. */
  completeness: Record<BookDimension, number>;
  history: BookDailySnapshot[];
  /** The conversations worth having, across the whole book whatever the scope. */
  opportunities: BookOpportunity[];
  labels: {
    measures: Record<BookMeasure, string>;
    dimensions: Record<BookDimension, string>;
  };
}
