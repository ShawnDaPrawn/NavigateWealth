/**
 * New figures waiting for approval, `public.fund_drafts` (migration
 * 20261226145802), behind one small interface so the routes and the refresh
 * can be tested without a database. Service-role only, like `funds`.
 */
import type { SupabaseClient } from '../server/supabase-sdk.ts';

import { isNewer, type DraftSource, type FundDraft } from '../../../shared/funds/draft.ts';
import type { FundInput } from '../../../shared/funds/fund.ts';
import { FUND_COLUMNS, fundFromRow, type FundRow } from './fund-store.ts';

export interface NewDraft {
  fundId: string;
  input: FundInput;
  problems: string[];
  source: DraftSource;
  /** Null for the refresh, which no one is signed in for. */
  userId: string | null;
}

export interface DraftStore {
  /**
   * Puts figures up for approval, in place of any still waiting for the fund,
   * and notes the sheet's date on the fund so it is not read again.
   */
  propose(draft: NewDraft): Promise<void>;
  /**
   * What is waiting, by fund name: for funds not archived, and newer than the
   * figures the library has. Figures an admin has since typed in themselves
   * leave nothing to decide.
   */
  open(ids?: string[]): Promise<FundDraft[]>;
  /** False when it was no longer waiting. */
  decide(id: string, state: 'approved' | 'dismissed', userId: string): Promise<boolean>;
}

/** More than the library's list ever holds open at once. */
const OPEN_LIMIT = 500;
const UNIQUE_VIOLATION = '23505';

interface DraftRow {
  id: string;
  input: FundInput;
  problems: string[] | null;
  source: DraftSource;
  created_at: string;
  fund: FundRow;
}

export function createSupabaseDraftStore(supabase: () => SupabaseClient): DraftStore {
  return {
    async propose({ fundId, input, problems, source, userId }) {
      const replaceAndInsert = async () => {
        const { error: replaceError } = await supabase()
          .from('fund_drafts')
          .update({ state: 'replaced', decided_at: new Date().toISOString() })
          .eq('fund_id', fundId)
          .eq('state', 'open');
        if (replaceError) throw new Error(`fund drafts write failed: ${replaceError.message}`);
        const { error } = await supabase().from('fund_drafts').insert({
          fund_id: fundId,
          input,
          sheet_date: input.factSheetDate,
          problems,
          source,
          created_by: userId,
        });
        return error;
      };
      let error = await replaceAndInsert();
      // Another call put figures up between the two writes: replace those too.
      if (error?.code === UNIQUE_VIOLATION) error = await replaceAndInsert();
      if (error) throw new Error(`fund drafts write failed: ${error.message}`);

      const { error: seenError } = await supabase()
        .from('funds')
        .update({ sheet_seen_date: input.factSheetDate })
        .eq('id', fundId);
      if (seenError) throw new Error(`funds write failed: ${seenError.message}`);
    },

    async open(ids) {
      let query = supabase()
        .from('fund_drafts')
        .select(`id, input, problems, source, created_at, fund:funds!inner(${FUND_COLUMNS})`)
        .eq('state', 'open')
        .is('fund.archived_at', null)
        .limit(OPEN_LIMIT);
      if (ids) query = query.in('id', ids);
      const { data, error } = await query;
      if (error) throw new Error(`fund drafts read failed: ${error.message}`);
      return ((data ?? []) as unknown as DraftRow[])
        .map((row) => ({
          id: row.id,
          fund: fundFromRow(row.fund),
          input: row.input,
          problems: row.problems ?? [],
          source: row.source,
          createdAt: row.created_at,
        }))
        .filter((draft) => isNewer(draft.fund, draft.input))
        .sort((a, b) => a.fund.name.localeCompare(b.fund.name));
    },

    async decide(id, state, userId) {
      const { data, error } = await supabase()
        .from('fund_drafts')
        .update({ state, decided_at: new Date().toISOString(), decided_by: userId })
        .eq('id', id)
        .eq('state', 'open')
        .select('id');
      if (error) throw new Error(`fund drafts write failed: ${error.message}`);
      return (data ?? []).length > 0;
    },
  };
}
