/**
 * New figures waiting for approval, `public.fund_drafts` (migration
 * 20261226145802), behind one small interface so the routes and the refresh
 * can be tested without a database. Service-role only, like `funds`.
 */
import type { SupabaseClient } from '../server/supabase-sdk.ts';

import { isNewer, type DraftSource, type FundDraft } from '../../../shared/funds/draft.ts';
import type { FundInput } from '../../../shared/funds/fund.ts';
import {
  duplicateError,
  FUND_COLUMNS,
  fundFromRow,
  rowFromInput,
  UNIQUE_VIOLATION,
  type FundRow,
} from './fund-store.ts';

export interface NewDraft {
  fundId: string;
  input: FundInput;
  problems: string[];
  source: DraftSource;
  /** The fund's fact sheet link as the figures are put up. */
  linkWas: string | null;
  /** Null for the refresh, which no one is signed in for. */
  userId: string | null;
}

export interface DraftStore {
  /**
   * Puts figures up for approval, in place of any still waiting for the fund,
   * and notes the sheet's date on the fund so it is not read again. False, and
   * nothing changes, when figures from a later sheet are already waiting.
   */
  propose(draft: NewDraft): Promise<boolean>;
  /**
   * What is waiting, by fund name: for funds not archived, and newer than the
   * figures the library has. Figures an admin has since typed in themselves
   * leave nothing to decide.
   */
  open(ids?: string[]): Promise<FundDraft[]>;
  /**
   * Saves `input` onto the draft's fund and marks the draft approved, in one
   * step (`approve_fund_draft`, migration 20261226171917), so figures turned
   * down or replaced at the same moment cannot go live. Writes nothing when
   * the draft is `gone`, or the fund `changed` since it was read.
   */
  approve(draft: FundDraft, input: FundInput, userId: string): Promise<ApproveOutcome>;
  /** False when it was no longer waiting. */
  dismiss(id: string, userId: string): Promise<boolean>;
}

const APPROVE_OUTCOMES = ['approved', 'gone', 'changed'] as const;
export type ApproveOutcome = (typeof APPROVE_OUTCOMES)[number];

/** Drafts read at a time; PostgREST answers at most 1,000 rows. */
const OPEN_PAGE = 500;

interface DraftRow {
  id: string;
  input: FundInput;
  problems: string[] | null;
  source: DraftSource;
  link_was: string | null;
  created_at: string;
  fund: FundRow;
}

export function createSupabaseDraftStore(supabase: () => SupabaseClient): DraftStore {
  return {
    async propose({ fundId, input, problems, source, linkWas, userId }) {
      const replaceAndInsert = async () => {
        const { error: replaceError } = await supabase()
          .from('fund_drafts')
          .update({ state: 'replaced', decided_at: new Date().toISOString() })
          .eq('fund_id', fundId)
          .eq('state', 'open')
          .lte('sheet_date', input.factSheetDate);
        if (replaceError) throw new Error(`fund drafts write failed: ${replaceError.message}`);
        const { error } = await supabase().from('fund_drafts').insert({
          fund_id: fundId,
          input,
          sheet_date: input.factSheetDate,
          problems,
          source,
          link_was: linkWas,
          created_by: userId,
        });
        return error;
      };
      let error = await replaceAndInsert();
      // Another call put figures up between the two writes: replace those too.
      if (error?.code === UNIQUE_VIOLATION) error = await replaceAndInsert();
      // A fund has one open draft; one that could not be replaced is from a later sheet.
      if (error?.code === UNIQUE_VIOLATION) return false;
      if (error) throw new Error(`fund drafts write failed: ${error.message}`);

      const { error: seenError } = await supabase()
        .from('funds')
        .update({ sheet_seen_date: input.factSheetDate })
        .eq('id', fundId);
      if (seenError) throw new Error(`funds write failed: ${seenError.message}`);
      return true;
    },

    async open(ids) {
      const rows: DraftRow[] = [];
      for (;;) {
        let query = supabase()
          .from('fund_drafts')
          .select(
            `id, input, problems, source, link_was, created_at, fund:funds!inner(${FUND_COLUMNS})`,
          )
          .eq('state', 'open')
          .is('fund.archived_at', null)
          .order('id', { ascending: true })
          .range(rows.length, rows.length + OPEN_PAGE - 1);
        if (ids) query = query.in('id', ids);
        const { data, error } = await query;
        if (error) throw new Error(`fund drafts read failed: ${error.message}`);
        const page = (data ?? []) as unknown as DraftRow[];
        rows.push(...page);
        if (page.length < OPEN_PAGE) break;
      }
      return rows
        .map((row) => ({
          id: row.id,
          fund: fundFromRow(row.fund),
          input: row.input,
          problems: row.problems ?? [],
          source: row.source,
          linkWas: row.link_was,
          createdAt: row.created_at,
        }))
        .filter((draft) => isNewer(draft.fund, draft.input))
        .sort((a, b) => a.fund.name.localeCompare(b.fund.name));
    },

    async approve(draft, input, userId) {
      const { data, error } = await supabase().rpc('approve_fund_draft', {
        p_draft_id: draft.id,
        p_fund: rowFromInput(input),
        p_seen_updated_at: draft.fund.updatedAt,
        p_user_id: userId,
      });
      if (error?.code === UNIQUE_VIOLATION) throw duplicateError(error);
      const outcome = APPROVE_OUTCOMES.find((known) => known === data);
      if (error || !outcome) {
        throw new Error(`fund drafts write failed: ${error?.message ?? 'no answer'}`);
      }
      return outcome;
    },

    async dismiss(id, userId) {
      const { data, error } = await supabase()
        .from('fund_drafts')
        .update({ state: 'dismissed', decided_at: new Date().toISOString(), decided_by: userId })
        .eq('id', id)
        .eq('state', 'open')
        .select('id');
      if (error) throw new Error(`fund drafts write failed: ${error.message}`);
      return (data ?? []).length > 0;
    },
  };
}
