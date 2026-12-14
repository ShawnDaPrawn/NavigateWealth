/**
 * Where a will is kept while it is drafted and afterwards: the `wills` table
 * (`supabase/migrations/20261212013658_wills.sql`, and
 * `20261212114330_wills_issue.sql` for what an issued will records).
 *
 * The request that asks for a will leaves a row marked `drafting` and answers
 * at once. The drafting itself runs after the response (`draft-job.ts`) and
 * writes its result into the same row, which is what the browser polls.
 *
 * Nothing else reads or writes the table. Row Level Security is on with no
 * policy, so this function, holding the service role, is the only way in, and
 * the route decides who may see a row.
 *
 * `WillStore` is an interface so that the routes run in a test against a
 * store held in memory.
 */
import type { WillAnswers, WrittenWill } from '../../../shared/wills/index.ts';
import type { AssessmentSummary, DraftFinding } from './draftWill.ts';
import { serviceClient } from './service-client.ts';

export type WillStatus =
  'drafting' | 'ready' | 'held_for_review' | 'needs_adviser' | 'failed' | 'issued';

/** What an issued will records about the document that was issued. */
export interface IssueRecord {
  /** Printed on every page, such as `NW-7K3M-Q9TD-X2HP`. */
  code: string;
  issuedAt: string;
  /** The client, or the admin who issued it for them. Null once that account is gone. */
  issuedBy: string | null;
  /** SHA-256 of the stored file, in hex. */
  sha256: string;
  /** Where the file is in the `wills` bucket. */
  path: string;
  bytes: number;
  pages: number;
}

export interface StoredWill {
  id: string;
  /** Whose will it is. */
  userId: string;
  /** Who asked for the draft: the person themselves, or an admin for them. */
  createdBy: string | null;
  status: WillStatus;
  answers: WillAnswers;
  assessment: AssessmentSummary;
  will: WrittenWill | null;
  findings: DraftFinding[] | null;
  /** The code a caller is shown when drafting failed, such as `AI_TOO_SLOW`. */
  failure: string | null;
  engineVersion: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  draftedAt: string | null;
  /** Set when the will is issued, and only then. */
  issue: IssueRecord | null;
}

export interface NewWill {
  userId: string;
  createdBy: string;
  answers: WillAnswers;
  assessment: AssessmentSummary;
  engineVersion: string;
  model: string;
}

/** How drafting ended. Exactly one of these is written, once. */
export type DraftResult =
  | { status: 'ready' | 'held_for_review'; will: WrittenWill }
  | { status: 'needs_adviser'; findings: DraftFinding[] }
  | { status: 'failed'; failure: string };

/** A will exists for the person it belongs to and for an admin, and for nobody else. */
export const maySee = (will: StoredWill, who: { id: string; isAdmin: boolean }): boolean =>
  who.isAdmin || will.userId === who.id;

/**
 * Who may read the will's text. A will held for an adviser is not the
 * client's to read until it has been released.
 */
export const mayRead = (will: StoredWill, who: { id: string; isAdmin: boolean }): boolean =>
  who.isAdmin || (will.userId === who.id && will.status !== 'held_for_review');

/**
 * How an attempt to issue ended. `not_issuable` is a will that was no longer
 * in the state it was read in: someone else issued it first. `code_taken` is
 * a verification code another will already has.
 */
export type IssueOutcome = 'issued' | 'not_issuable' | 'code_taken';

/**
 * No answer came back when the issue was written: the connection dropped or
 * the request timed out on the way. The record may have been written, or may
 * still be, so nothing it points at may be thrown away on the strength of
 * this. An error the database itself answered with is an ordinary `Error`:
 * the record was refused and is not there.
 */
export class IssueUnconfirmedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IssueUnconfirmedError';
  }
}

/**
 * The person already has a will being drafted. One draft runs at a time for
 * each person, and the table refuses a second (`wills_one_drafting_per_user_idx`).
 */
export class DraftInProgressError extends Error {
  constructor() {
    super('A will is already being drafted for this person');
    this.name = 'DraftInProgressError';
  }
}

/** The person a will was asked for has no account. */
export class UnknownOwnerError extends Error {
  constructor() {
    super('No account exists for the person this will is for');
    this.name = 'UnknownOwnerError';
  }
}

export interface WillStore {
  /**
   * A new row, marked `drafting`. Throws `UnknownOwnerError` for no such
   * person, and `DraftInProgressError` when one of theirs is still drafting.
   */
  create(will: NewWill): Promise<StoredWill>;
  get(id: string): Promise<StoredWill | null>;
  /** A person's wills, newest first, and no more than `limit` of them. */
  listFor(userId: string, limit: number): Promise<StoredWill[]>;
  /**
   * Every person's wills that wait for an adviser, the one drafted longest
   * ago first, and no more than `limit` of them.
   */
  listHeld(limit: number): Promise<StoredWill[]>;
  /** The will being drafted for a person, if one is. */
  draftingFor(userId: string): Promise<StoredWill | null>;
  /**
   * Writes how drafting ended, only if the row is still `drafting`. Returns
   * whether it wrote: a draft that finishes after its row was given up on
   * changes nothing.
   */
  finish(id: string, result: DraftResult): Promise<boolean>;
  /**
   * Marks the will issued and writes its record, only if its status is still
   * `from`. A will is issued once: nothing changes an issued will. Throws
   * `IssueUnconfirmedError` when it cannot tell whether the record was written.
   */
  issue(
    id: string,
    from: 'ready' | 'held_for_review',
    record: Omit<IssueRecord, 'issuedAt'>,
  ): Promise<IssueOutcome>;
  /**
   * The issued will a verification code names, or the one whose stored file
   * has this SHA-256. Only an issued will has either.
   */
  findIssued(by: { code: string } | { sha256: string }): Promise<StoredWill | null>;
}

interface WillRow {
  id: string;
  user_id: string;
  created_by: string | null;
  status: WillStatus;
  answers: WillAnswers;
  assessment: AssessmentSummary;
  will: WrittenWill | null;
  findings: DraftFinding[] | null;
  failure: string | null;
  engine_version: string;
  model: string;
  created_at: string;
  updated_at: string;
  drafted_at: string | null;
  issued_at: string | null;
  issued_by: string | null;
  verification_code: string | null;
  pdf_sha256: string | null;
  pdf_path: string | null;
  pdf_bytes: number | null;
  pdf_pages: number | null;
}

const issueOf = (row: WillRow): IssueRecord | null =>
  row.status === 'issued' &&
  row.issued_at &&
  row.verification_code &&
  row.pdf_sha256 &&
  row.pdf_path &&
  row.pdf_bytes &&
  row.pdf_pages
    ? {
        code: row.verification_code,
        issuedAt: row.issued_at,
        issuedBy: row.issued_by,
        sha256: row.pdf_sha256,
        path: row.pdf_path,
        bytes: row.pdf_bytes,
        pages: row.pdf_pages,
      }
    : null;

const fromRow = (row: WillRow): StoredWill => ({
  id: row.id,
  userId: row.user_id,
  createdBy: row.created_by,
  status: row.status,
  answers: row.answers,
  assessment: row.assessment,
  will: row.will,
  findings: row.findings,
  failure: row.failure,
  engineVersion: row.engine_version,
  model: row.model,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  draftedAt: row.drafted_at,
  issue: issueOf(row),
});

/** Postgres: a foreign key points at a row that is not there. */
const FOREIGN_KEY_VIOLATION = '23503';
/** Postgres: a value that must be unique is already there. */
const UNIQUE_VIOLATION = '23505';

/** The store the deployed function uses. Reads its credentials when first used. */
export function createSupabaseWillStore(): WillStore {
  const table = () => serviceClient().from('wills');

  return {
    async create(will) {
      const { data, error } = await table()
        .insert({
          user_id: will.userId,
          created_by: will.createdBy,
          answers: will.answers,
          assessment: will.assessment,
          engine_version: will.engineVersion,
          model: will.model,
        })
        .select()
        .single();
      if (error?.code === FOREIGN_KEY_VIOLATION) throw new UnknownOwnerError();
      if (error?.code === UNIQUE_VIOLATION) throw new DraftInProgressError();
      if (error || !data) throw new Error(`Could not store the will: ${error?.message}`);
      return fromRow(data as unknown as WillRow);
    },

    async get(id) {
      const { data, error } = await table().select().eq('id', id).maybeSingle();
      if (error) throw new Error(`Could not read the will: ${error.message}`);
      return data ? fromRow(data as unknown as WillRow) : null;
    },

    async listFor(userId, limit) {
      const { data, error } = await table()
        .select()
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw new Error(`Could not list the wills: ${error.message}`);
      return (data ?? []).map((row) => fromRow(row as unknown as WillRow));
    },

    async listHeld(limit) {
      const { data, error } = await table()
        .select()
        .eq('status', 'held_for_review')
        .order('drafted_at', { ascending: true })
        .limit(limit);
      if (error) throw new Error(`Could not list the wills held for an adviser: ${error.message}`);
      return (data ?? []).map((row) => fromRow(row as unknown as WillRow));
    },

    async draftingFor(userId) {
      const { data, error } = await table()
        .select()
        .eq('user_id', userId)
        .eq('status', 'drafting')
        .limit(1);
      if (error) throw new Error(`Could not look for a draft in progress: ${error.message}`);
      const row = (data ?? [])[0];
      return row ? fromRow(row as unknown as WillRow) : null;
    },

    async finish(id, result) {
      const now = new Date().toISOString();
      const { data, error } = await table()
        .update({
          status: result.status,
          will: 'will' in result ? result.will : null,
          findings: 'findings' in result ? result.findings : null,
          failure: 'failure' in result ? result.failure : null,
          drafted_at: now,
          updated_at: now,
        })
        .eq('id', id)
        .eq('status', 'drafting')
        .select('id');
      if (error) throw new Error(`Could not store the result of the draft: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async issue(id, from, record) {
      const now = new Date().toISOString();
      const { data, error } = await table()
        .update({
          status: 'issued',
          issued_at: now,
          issued_by: record.issuedBy,
          verification_code: record.code,
          pdf_sha256: record.sha256,
          pdf_path: record.path,
          pdf_bytes: record.bytes,
          pdf_pages: record.pages,
          updated_at: now,
        })
        .eq('id', id)
        .eq('status', from)
        .select('id');
      if (error?.code === UNIQUE_VIOLATION) return 'code_taken';
      // An error the database or its API answered with carries a code. One
      // without is a request that never got its answer.
      if (error && !error.code) {
        throw new IssueUnconfirmedError(
          `No answer when recording the issued will: ${error.message}`,
        );
      }
      if (error) throw new Error(`Could not record the issued will: ${error.message}`);
      return (data ?? []).length > 0 ? 'issued' : 'not_issuable';
    },

    async findIssued(by) {
      const [column, value] =
        'code' in by ? ['verification_code', by.code] : ['pdf_sha256', by.sha256];
      const { data, error } = await table()
        .select()
        .eq('status', 'issued')
        .eq(column, value)
        .limit(1);
      if (error) throw new Error(`Could not look the will up: ${error.message}`);
      const row = (data ?? [])[0];
      return row ? fromRow(row as unknown as WillRow) : null;
    },
  };
}
