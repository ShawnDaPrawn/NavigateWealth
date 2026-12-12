/**
 * Where a will is kept while it is drafted and afterwards: the `wills` table
 * (`supabase/migrations/20261212013658_wills.sql`).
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
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';

import type { WillAnswers, WrittenWill } from '../../../shared/wills/index.ts';
import type { AssessmentSummary, DraftFinding } from './draftWill.ts';

export type WillStatus = 'drafting' | 'ready' | 'held_for_review' | 'needs_adviser' | 'failed';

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

/** The person a will was asked for has no account. */
export class UnknownOwnerError extends Error {
  constructor() {
    super('No account exists for the person this will is for');
    this.name = 'UnknownOwnerError';
  }
}

export interface WillStore {
  /** A new row, marked `drafting`. Throws `UnknownOwnerError` for no such person. */
  create(will: NewWill): Promise<StoredWill>;
  get(id: string): Promise<StoredWill | null>;
  /**
   * Writes how drafting ended, only if the row is still `drafting`. Returns
   * whether it wrote: a draft that finishes after its row was given up on
   * changes nothing.
   */
  finish(id: string, result: DraftResult): Promise<boolean>;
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
}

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
});

/** Postgres: a foreign key points at a row that is not there. */
const FOREIGN_KEY_VIOLATION = '23503';

/** The store the deployed function uses. Reads its credentials when first used. */
export function createSupabaseWillStore(): WillStore {
  let client: ReturnType<typeof createClient> | undefined;
  const table = () => {
    client ??= createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    return client.from('wills');
  };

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
      if (error || !data) throw new Error(`Could not store the will: ${error?.message}`);
      return fromRow(data as unknown as WillRow);
    },

    async get(id) {
      const { data, error } = await table().select().eq('id', id).maybeSingle();
      if (error) throw new Error(`Could not read the will: ${error.message}`);
      return data ? fromRow(data as unknown as WillRow) : null;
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
  };
}
