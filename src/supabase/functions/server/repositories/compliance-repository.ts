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
import type { ListType, ScreeningEntry } from '../../../../shared/compliance/screening.ts';
import { createKvRepository } from './kv-repository.ts';

/** Ids: `live`, `draft`, and `v:<version>` for every version that was ever live. */
export const rmcpConfigs = createKvRepository<RmcpConfig>('compliance:rmcp:');

export const riskReports = createKvRepository<RiskReport>('compliance:report:');

/** One record per client or staff member, keyed by their id. */
export const subjectRecords = createKvRepository<SubjectRecord>('compliance:subject:');

export interface ListVersion {
  versionDate: string;
  entries: number;
  added: number;
  removed: number;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface StoredList {
  id: string;
  name: string;
  publisher: string;
  type: ListType;
  /** Required by FICA: it can be replaced but not removed. */
  required: boolean;
  /** The firm's own list, edited entry by entry rather than uploaded. */
  editable: boolean;
  versionDate: string;
  entries: number;
  /** How many chunks hold the current version's entries. */
  chunks: number;
  /** Changes with every upload so stale chunks are never read. */
  versionKey: string;
  history: ListVersion[];
  createdAt: string;
  updatedAt: string;
}

export const screeningLists = createKvRepository<StoredList>('compliance:list:');

/** Keyed `<listId>:<versionKey>:<chunk>`. */
export const listEntryChunks = createKvRepository<ScreeningEntry[]>('compliance:list-entries:');

export interface ScreeningAlert {
  id: string;
  subjectId: string;
  subjectName: string;
  listId: string;
  listName: string;
  listType: ListType;
  entryName: string;
  score: number;
  details: string;
  status: 'open' | 'cleared' | 'confirmed';
  reason: string;
  decidedBy: string;
  createdAt: string;
  updatedAt: string;
}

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

/** A single row, id `meta`. */
export const complianceMeta = createKvRepository<ComplianceMeta>('compliance:meta:');
