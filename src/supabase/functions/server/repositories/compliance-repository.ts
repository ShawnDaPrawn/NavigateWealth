/**
 * Compliance module storage
 * =========================
 *
 * Every namespace the Compliance module owns, in one place. The module was
 * rebuilt from scratch (see docs/STATUS.md): none of these namespaces existed
 * before, and nothing here reads what the removed module wrote.
 *
 * Screening lists can run to tens of thousands of entries, so a list's entries
 * are stored in chunks beside its metadata rather than in one oversized row.
 */

import type {
  FileReview,
  Obligation,
  RegisterEntry,
} from '../../../../shared/compliance/registers.ts';
import type { RiskReport, SubjectRecord } from '../../../../shared/compliance/riskReport.ts';
import type { RmcpConfig } from '../../../../shared/compliance/rmcp.ts';
import type { ScreeningEntry } from '../../../../shared/compliance/screening.ts';
import type { ScreeningAlert, StoredList } from '../../../../shared/compliance/stored.ts';
import { createKvRepository } from './kv-repository.ts';

/** Ids: `live`, `draft`, and `v:<version>` for every version that was ever live. */
export const rmcpConfigs = createKvRepository<RmcpConfig>('compliance:rmcp:');

export const riskReports = createKvRepository<RiskReport>('compliance:report:');

/** One record per client or staff member, keyed by their id. */
export const subjectRecords = createKvRepository<SubjectRecord>('compliance:subject:');

export const screeningLists = createKvRepository<StoredList>('compliance:list:');

/** Keyed `<listId>:<versionKey>:<chunk>`. */
export const listEntryChunks = createKvRepository<ScreeningEntry[]>('compliance:list-entries:');

/** Possible matches found when a list changed, waiting for a decision. */
export const screeningAlerts = createKvRepository<ScreeningAlert>('compliance:alert:');

/** Keyed `<registerId>:<entryId>`, so one register lists by prefix. */
export const registerEntries = createKvRepository<RegisterEntry>('compliance:register:');

export const obligations = createKvRepository<Obligation>('compliance:obligation:');

export const fileReviews = createKvRepository<FileReview>('compliance:file-review:');

export interface ComplianceMeta {
  /** Running number for report references, per year. */
  reportSequence: Record<string, number>;
  fileChecks: string[];
  obligationsSeeded: boolean;
  listsSeeded: boolean;
}

/**
 * One row per one-off set-up step ("lists", "obligations"), written when it is
 * done. Each step has its own row so two first requests arriving together
 * cannot overwrite one another's flag, as they could when both lived on `meta`.
 */
export const complianceSetup = createKvRepository<{ doneAt: string }>('compliance:setup:');

/** A single row, id `meta`. */
export const complianceMeta = createKvRepository<ComplianceMeta>('compliance:meta:');

export type {
  ListVersion,
  ScreeningAlert,
  StoredList,
} from '../../../../shared/compliance/stored.ts';
