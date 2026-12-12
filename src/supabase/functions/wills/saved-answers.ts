/**
 * A person's unfinished answers: the questionnaire as they left it.
 *
 * The questionnaire is long, and a person fills it in over more than one
 * sitting and on more than one device. What they have answered so far is kept
 * here, one set per person, in `will_questionnaires`
 * (`supabase/migrations/20261212183405_will_questionnaires.sql`). It holds
 * identity numbers and the names of a family, which is why it is a table that
 * goes when the account goes, and not a value in the browser.
 *
 * These are not the answers a will is drafted from. They may be half
 * finished, so nothing judges them: the rules read only a finished set, sent
 * to `POST /wills/assess` or `POST /wills/drafts`, and a drafted will keeps
 * its own copy of the answers it was drafted from.
 *
 * Row Level Security is on with no policy, so this function, holding the
 * service role, is the only way in, and it only ever reads or writes the
 * caller's own row.
 */
import { serviceClient } from './service-client.ts';

/**
 * The most one person's unfinished answers may take, as JSON. A full
 * questionnaire with sixty people and forty gifts is a fraction of this. The
 * function's own ceiling goes by the length a request declares; this goes by
 * what would actually be stored.
 */
export const SAVED_ANSWERS_LIMIT_BYTES = 128 * 1024;

export interface SavedAnswers {
  /** The questionnaire's own working shape, as it was sent. */
  answers: Record<string, unknown>;
  updatedAt: string;
}

export interface SavedAnswersStore {
  get(userId: string): Promise<SavedAnswers | null>;
  /** Replaces what was kept for this person. */
  save(userId: string, answers: Record<string, unknown>): Promise<SavedAnswers>;
  /** Forgets what was kept for this person. */
  clear(userId: string): Promise<void>;
}

/** The store the deployed function uses. Reads its credentials when first used. */
export function createSupabaseSavedAnswers(): SavedAnswersStore {
  const table = () => serviceClient().from('will_questionnaires');

  return {
    async get(userId) {
      const { data, error } = await table()
        .select('answers, updated_at')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw new Error(`Could not read the saved answers: ${error.message}`);
      if (!data) return null;
      const row = data as unknown as { answers: Record<string, unknown>; updated_at: string };
      return { answers: row.answers, updatedAt: row.updated_at };
    },

    async save(userId, answers) {
      const updatedAt = new Date().toISOString();
      const { error } = await table().upsert(
        { user_id: userId, answers, updated_at: updatedAt },
        { onConflict: 'user_id' },
      );
      if (error) throw new Error(`Could not save the answers: ${error.message}`);
      return { answers, updatedAt };
    },

    async clear(userId) {
      const { error } = await table().delete().eq('user_id', userId);
      if (error) throw new Error(`Could not clear the saved answers: ${error.message}`);
    },
  };
}
