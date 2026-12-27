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
import type { ComplianceEntity } from '../../../../shared/compliance/entities.ts';
import type { RiskReport, SubjectRecord } from '../../../../shared/compliance/riskReport.ts';
import type { RmcpConfig } from '../../../../shared/compliance/rmcp.ts';
import type { ScreeningEntry } from '../../../../shared/compliance/screening.ts';
import type {
  NightlyHeartbeat,
  RescreenRun,
  ScreeningAlert,
  StoredList,
} from '../../../../shared/compliance/stored.ts';
import { createKvRepository, type KvRepository } from './kv-repository.ts';
import {
  clientProfileId,
  clientProfiles,
  type ClientProfileRecord,
} from './client-adviser-repository.ts';
import * as kv from '../kv_store.tsx';
import { createModuleLogger } from '../stderr-logger.ts';

/** Ids: `live`, `draft`, and `v:<version>` for every version that was ever live. */
export const rmcpConfigs = createKvRepository<RmcpConfig>('compliance:rmcp:');

export const riskReports = createKvRepository<RiskReport>('compliance:report:');

/** One record per client or staff member, keyed by their id. */
export const subjectRecords = createKvRepository<SubjectRecord>('compliance:subject:');

/**
 * Companies and trusts, with the people behind them. Compliance-only records:
 * Client Management knows natural persons only.
 */
export const complianceEntities = createKvRepository<ComplianceEntity>('compliance:entity:');

export const screeningLists = createKvRepository<StoredList>('compliance:list:');

/** Keyed `<listId>:<versionKey>:<chunk>`. */
export const listEntryChunks = createKvRepository<ScreeningEntry[]>('compliance:list-entries:');

/**
 * The comparison key of each entry in the matching chunk (`normalised name|reference`).
 * Kept beside the entries so a later upload can count additions and removals
 * without parsing every entry in one request.
 */
export const listKeyChunks = createKvRepository<string[]>('compliance:list-keys:');

/** One in-flight part upload. The id is the upload id. */
export interface ListUploadSession {
  id: string;
  listId: string;
  versionKey: string;
  fileName: string;
  versionDate: string;
  format: 'un-xml' | 'csv' | 'ofac-csv' | 'json';
  status: 'open' | 'committing' | 'committed' | 'aborted';
  actorName: string;
  createdAt: string;
  /** Entry count per part. A hole is a part that has not arrived. */
  received: Array<number | null>;
  /** Set once the parts agree with the caller's total, so a retry cannot move it. */
  sealed: boolean;
  expectedEntries: number;
  skipped: number;
  oldVersionKey: string;
  oldChunks: number;
  oldEntries: number;
  /** How many old chunks already have key chunks. */
  oldKeysReady: number;
  /** -1 until the bucket count starts. */
  nextBucket: number;
  added: number;
  removed: number;
  /** The list pointer now names `versionKey`. */
  published: boolean;
  /** Old chunks deleted after the pointer moved. */
  cleaned: number;
}

export const listUploads = createKvRepository<ListUploadSession>('compliance:list-upload:');

/** The upload id currently accepted for a list. A newer upload replaces it. */
export const listUploadOpen = createKvRepository<string>('compliance:list-upload-open:');

/** Possible matches found when a list changed, waiting for a decision. */
export const screeningAlerts = createKvRepository<ScreeningAlert>('compliance:alert:');

/** Keyed `<registerId>:<entryId>`, so one register lists by prefix. */
export const registerEntries = createKvRepository<RegisterEntry>('compliance:register:');

export const obligations = createKvRepository<Obligation>('compliance:obligation:');

export const fileReviews = createKvRepository<FileReview>('compliance:file-review:');

export interface ComplianceMeta {
  /** Last report numbers before the move to separate annual counters. */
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

/** Every pass of everyone against a list version, scheduled or started by a person. */
export const screeningRuns = createKvRepository<RescreenRun>('compliance:screening-run:');

/** What the scheduled jobs last did. Id `nightly`. */
export const complianceJobs = createKvRepository<NightlyHeartbeat>('compliance:job:');

/**
 * What has already been notified, so a task is not raised twice for the same
 * report, concern or match. Ids: `awaiting:<reportId>`, `concern:<entryId>`,
 * `sanctions:<reportId or alertId>`, `digest:<YYYY-MM-DD>`.
 */
export interface NotifiedMarker {
  at: string;
  /** Approver id to the task raised for them. */
  tasks: Record<string, string>;
  /** Who sent a report for approval, so the outcome can go back to them. */
  submittedBy?: string;
}
export const complianceNotified = createKvRepository<NotifiedMarker>('compliance:notified:');

/**
 * `security:<clientId>`, read only for its `deleted` flag: a closed client is
 * not screened again by the nightly job.
 */
export const clientSecurityFlags = createKvRepository<{ deleted?: boolean }>('security:');

export type {
  ListVersion,
  ScreeningAlert,
  StoredList,
} from '../../../../shared/compliance/stored.ts';

// Several Edge workers can take requests for the same person. The primary key
// serialises the check for an existing draft with publishing a new one.
// An abandoned claim expires after the maximum life of an Edge worker.
const claims = createKvRepository<{ owner: string; expiresAt: number }>('compliance:claim:');
const log = createModuleLogger('compliance-repository');

export async function withComplianceClaim<T>(
  id: 'complaints' | `subject:${string}` | `decision:${string}`,
  action: () => Promise<T>,
): Promise<T | null> {
  const owner = crypto.randomUUID();
  for (let attempt = 0; attempt < 16; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, Math.min(attempt * 25, 250)));
    const claim = { owner, expiresAt: Date.now() + 7 * 60_000 };
    if (!(await claims.putIfAbsent(id, claim))) {
      const held = await claims.get(id);
      if (
        !held ||
        held.expiresAt > Date.now() ||
        !(await claims.putIf(id, claim, 'owner', held.owner))
      )
        continue;
    }
    try {
      return await action();
    } finally {
      // A release error must not turn a completed write into a failed request.
      await kv.delIfFieldEquals(claims.key(id), 'owner', owner).catch(() => {
        log.warn('Could not release a compliance claim. It will expire.');
      });
    }
  }
  return null;
}

/** A settings save cannot roll back the sequence. PostgREST compares JSON fields as text. */
const counters = createKvRepository<{ last: string }>('compliance:sequence:');

export async function reserveSequence(
  series: string,
  minimum: number | (() => Promise<number>),
): Promise<number> {
  let floor = typeof minimum === 'number' ? minimum : undefined;
  for (let attempt = 0; attempt < 16; attempt++) {
    const current = await counters.get(series);
    if (!current && typeof minimum === 'function') floor ??= await minimum();
    const last = Math.max(Number(current?.last ?? 0), floor ?? 0);
    if (!Number.isSafeInteger(last + 1) || last < 0) throw new Error('Invalid compliance sequence');
    const next = { last: String(last + 1) };
    const reserved = current
      ? await counters.putIf(series, next, 'last', current.last)
      : await counters.putIfAbsent(series, next);
    if (reserved) return last + 1;
  }
  throw new Error('Could not reserve a compliance reference');
}

/** Seed legacy counters in bounded pages. A truncated register cannot safely allocate a number. */
export async function highestReference<T>(
  source: KvRepository<T>,
  prefix: string,
  reference: (row: T) => string,
): Promise<number> {
  let last = 0;
  let after: string | undefined;
  do {
    const page = await source.list({ limit: 250, startAfter: after });
    for (const row of page.items) {
      const value = reference(row);
      if (!value?.startsWith(prefix)) continue;
      const suffix = value.slice(prefix.length);
      if (/^\d+$/.test(suffix) && Number.isSafeInteger(Number(suffix)))
        last = Math.max(last, Number(suffix));
    }
    after = page.nextCursor ?? undefined;
  } while (after);
  return last;
}

export const complaints = createKvRepository<RegisterEntry>(registerEntries.key('complaints:'));

export async function reportsForSubject(subjectId: string): Promise<RiskReport[]> {
  return kv.getByPrefixWhereFieldEquals(riskReports.key(''), 'subjectId', subjectId);
}

/** One Postgres upsert per operation. A failed write leaves every row unchanged. */
export async function storeFileReview(review: FileReview, breach: RegisterEntry): Promise<void> {
  await kv.mset(
    [fileReviews.key(review.id), registerEntries.key(`breaches:${breach.id}`)],
    [review, breach],
  );
}

export async function storeSignOff(
  report: RiskReport,
  profile?: ClientProfileRecord,
  relationship?: SubjectRecord,
): Promise<void> {
  const keys = [riskReports.key(report.id)];
  const values: unknown[] = [report];
  if (profile) {
    keys.push(clientProfiles.key(clientProfileId(report.subjectId)));
    values.push(profile);
  }
  if (relationship) {
    keys.push(subjectRecords.key(report.subjectId));
    values.push(relationship);
  }
  await kv.mset(keys, values);
}
