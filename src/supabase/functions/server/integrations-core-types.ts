/**
 * Core integration types (Phase 5 decomposition).
 * ================================================
 *
 * Extracted verbatim from integrations.ts — config, field bindings, upload
 * history, provider, and sync-run shapes shared across the integrations
 * routes/helpers and (future) sub-routers. Pure type declarations (erased at
 * runtime) — moving them changes no behaviour.
 */
import type { IntegrationBlankBehavior } from '../../../shared/integrations/binding-utils.ts';

export interface IntegrationFieldBinding {
  targetFieldId: string;
  targetFieldName?: string;
  columnName: string;
  required?: boolean;
  fieldType?: string;
  portalLabels?: string[];
  portalSelector?: string;
  blankBehavior?: IntegrationBlankBehavior;
  transform?: 'trim' | 'number' | 'date' | string;
}

export interface IntegrationConfig {
  providerId: string;
  categoryId: string;
  updatedAt: string;
  updatedBy: string;
  fieldMapping: Record<string, string>;
  fieldBindings?: IntegrationFieldBinding[];
  settings: {
    autoMap: boolean;
    ignoreUnmatched: boolean;
    strictMode: boolean;
    autoPublish?: boolean;
  };
}

export interface UploadHistory {
  id: string;
  providerId: string;
  categoryId: string;
  fileName: string;
  status: 'success' | 'failed';
  rowCount: number;
  errorCount: number;
  uploadedAt: string;
  errors?: string[];
  runId?: string;
  publishedRows?: number;
}

export interface IntegrationProvider {
  id: string;
  name: string;
  description?: string;
  categoryIds: string[];
  logoUrl?: string;
  lastAttempted?: string;
  lastUpdateStatus?: 'success' | 'failed' | 'never';
  lastSuccessful?: string;
}

export type SyncMatchStatus = 'matched' | 'unmatched' | 'duplicate' | 'invalid';
export type SyncPublishStatus =
  'pending' | 'auto_eligible' | 'held' | 'published' | 'skipped' | 'failed';
/** 'rejected': set aside from the Inbox; nothing in it is written to a policy. */
export type SyncRunStatus = 'staged' | 'published' | 'partially_published' | 'failed' | 'rejected';

export interface SyncDiff {
  fieldId: string;
  fieldName: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface IntegrationSyncRow {
  id: string;
  rowNumber: number;
  rawData: Record<string, unknown>;
  mappedData: Record<string, unknown>;
  policyNumber: string;
  normalizedPolicyNumber: string;
  matchMethod: 'template_metadata' | 'policy_number' | 'none';
  matchStatus: SyncMatchStatus;
  publishStatus: SyncPublishStatus;
  autoPublishEligible: boolean;
  validationErrors: string[];
  validationErrorFieldIds?: string[];
  warnings: string[];
  warningFieldIds?: string[];
  diffs: SyncDiff[];
  clientId?: string;
  policyId?: string;
  providerName?: string;
}

/** What the AI read from an uploaded statement (`integrations-statement-reading.ts`). */
export interface StatementRecord {
  /** The PDF in the policy-documents bucket. */
  storageKey: string;
  /** The date the statement is at, when it states one. */
  statementDate: string | null;
  model: string;
  /** Where each proposed value was found, by field id. */
  readings: Record<string, { page: number | null; confidence: number }>;
  /** Values read with low confidence: shown for checking, not proposed. */
  held: Array<{
    fieldId: string;
    fieldName: string;
    value: string;
    page: number | null;
    confidence: number;
  }>;
}

export interface IntegrationSyncRun {
  id: string;
  providerId: string;
  providerName: string;
  categoryId: string;
  fileName: string;
  /**
   * 'portfolio_table' runs are built by the portfolio table (a re-uploaded
   * book or the agent endpoint) and published in the same call, so they are
   * persisted as a record of what changed rather than as something to review.
   */
  source: 'spreadsheet' | 'portal' | 'portfolio_table' | 'statement';
  /** A statement read by AI: where it is kept and what was read from it. */
  statement?: StatementRecord;
  /**
   * Who submitted a 'portfolio_table' run: `agent:<name>` read from the
   * agent's own token, `admin:<userId>`, or `scheduled[:<name>]`.
   */
  actor?: string;
  status: SyncRunStatus;
  /** Set when the run is rejected from the Inbox. */
  rejectedAt?: string;
  rejectedBy?: string;
  /**
   * Set while a publish writes the run's changes to policies, so a reject
   * cannot land in the middle of it (`POST /sync-runs/:runId/publish`).
   */
  publishingAt?: string;
  createdAt: string;
  updatedAt: string;
  mappingVersion: string;
  autoPublish: boolean;
  summary: {
    totalRows: number;
    matchedRows: number;
    unmatchedRows: number;
    duplicateRows: number;
    invalidRows: number;
    changedRows: number;
    noChangeRows: number;
    autoEligibleRows: number;
    publishedRows: number;
    heldRows: number;
  };
  rows: IntegrationSyncRow[];
}
