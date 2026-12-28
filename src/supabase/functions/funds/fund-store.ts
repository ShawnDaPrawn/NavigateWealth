/**
 * The fund library table, `public.funds` (migration 20261213210118), behind
 * one small interface so the routes can be tested without a database.
 *
 * The table is service-role only (RLS on, no policies). Who may read and who
 * may write is decided by the routes' guards, before a call reaches here.
 */
import { createClient, type SupabaseClient } from '../server/supabase-sdk.ts';

import {
  ASSET_CLASSES,
  FACT_SHEET_CHECK_RESULTS,
  fundNameKey,
  type AssetMix,
  type FactSheetCheck,
  type FactSheetCheckResult,
  type Fund,
  type FundInput,
} from '../../../shared/funds/fund.ts';
import { isFundCurrency } from '../../../shared/funds/identity.ts';
import type { DueLink, LinkLook } from './link-refresh.ts';

/** A name already used by another fund in the library. */
export class DuplicateFundError extends Error {
  constructor(message = 'A fund with this name is already in the library') {
    super(message);
  }
}

/** An ISIN already used by another fund in the library. */
export class DuplicateIsinError extends DuplicateFundError {
  constructor() {
    super('A fund with this ISIN is already in the library');
  }
}

export interface FundListQuery {
  /** Matched against name, manager, category and ISIN; letters and digits only. */
  q?: string;
  limit: number;
  /** Funds to pass over first, for the pages after the first. */
  offset?: number;
  includeArchived?: boolean;
}

/**
 * A fund whose sheet is due, with the hash of the file read last time and the
 * newer sheet's address, if the link check found one.
 */
export type DueFund = Fund & { sheetHash: string | null; newerSheetUrl: string | null };

export interface FundStore {
  /** Funds by name; one more than `limit` is asked for, to tell the caller there are more. */
  list(query: FundListQuery): Promise<{ funds: Fund[]; truncated: boolean }>;
  /** These funds, archived or not, whatever page of the list they fall on. */
  byIds(ids: string[]): Promise<Fund[]>;
  create(input: FundInput, userId: string): Promise<Fund>;
  /** Null when no fund has this id. */
  update(
    id: string,
    input: FundInput,
    archived: boolean,
    userId: string | null,
  ): Promise<Fund | null>;
  /**
   * Funds the monthly refresh should read, longest unread first: not
   * archived, with a link, no sheet read that is dated `sheetBefore` or later
   * (its figures approved or not), and not looked at since `checkedBefore`.
   */
  dueForCheck(query: {
    sheetBefore: string;
    checkedBefore: string;
    limit: number;
  }): Promise<DueFund[]>;
  /**
   * Records the refresh's look at a fund's sheet, and the file it read, if it
   * read one. The file is not kept if the fund changed after `fundUpdatedAt`:
   * what was corrected may be what the sheet was held for, so it is read again.
   */
  recordCheck(
    id: string,
    check: FactSheetCheck,
    file?: { hash: string; fundUpdatedAt: string },
  ): Promise<void>;
  /** Funds whose link has not been looked at since `checkedBefore`, the longest first. */
  dueLinks(query: { checkedBefore: string; limit: number }): Promise<DueLink[]>;
  /**
   * Records what the look at a fund's link came to, if the fund still has that
   * link. A `moved` link takes its place, as a sheet not read yet, unless the
   * fund shows figures: those change with their sheet, when they are approved,
   * so the new address is kept for the refresh to read. An address kept
   * earlier stays when nothing newer is found.
   */
  recordLink(link: DueLink, look: LinkLook): Promise<void>;
  /**
   * How many active policies hold each fund, by fund id
   * (`fund_policy_counts()`, migration 20261213235035). Funds no policy holds
   * are left out.
   */
  policyCounts(): Promise<Record<string, number>>;
  /** The funds the public page lists, by name. */
  onWebsite(): Promise<Fund[]>;
  /** Puts funds on the website or takes them off; how many changed. Archived funds are left alone. */
  setOnWebsite(ids: string[], on: boolean, userId: string): Promise<number>;
}

export interface FundRow {
  id: string;
  name: string;
  manager: string | null;
  asisa_category: string | null;
  isin: string | null;
  share_class: string | null;
  currency: string;
  inception_date: string | null;
  equity: number | string | null;
  bonds: number | string | null;
  property: number | string | null;
  cash: number | string | null;
  other: number | string | null;
  offshore: number | string | null;
  annual_cost: number | string | null;
  fact_sheet_date: string | null;
  fact_sheet_url: string | null;
  return_1y: number | string | null;
  return_3y: number | string | null;
  return_5y: number | string | null;
  return_10y: number | string | null;
  return_since_inception: number | string | null;
  fact_sheet_checked_at: string | null;
  fact_sheet_check: string | null;
  fact_sheet_check_note: string | null;
  archived_at: string | null;
  on_website: boolean;
  updated_at: string;
}

/** A new link is a sheet the refresh has not looked at yet. */
const LINK_NOT_LOOKED_AT = {
  sheet_seen_date: null,
  fact_sheet_checked_at: null,
  fact_sheet_check: null,
  fact_sheet_check_note: null,
  newer_sheet_url: null,
};

export const FUND_COLUMNS =
  'id, name, manager, asisa_category, isin, share_class, currency, inception_date, equity, bonds, property, cash, other, offshore, annual_cost, fact_sheet_date, fact_sheet_url, return_1y, return_3y, return_5y, return_10y, return_since_inception, fact_sheet_checked_at, fact_sheet_check, fact_sheet_check_note, archived_at, on_website, updated_at';

/** Postgres numerics can come back as strings. */
function num(value: number | string | null): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const isCheckResult = (value: string | null): value is FactSheetCheckResult =>
  (FACT_SHEET_CHECK_RESULTS as readonly (string | null)[]).includes(value);

/** The longest note the table keeps (migration ..._fund_fact_sheet_refresh). */
export const CHECK_NOTE_MAX = 600;

export function fundFromRow(row: FundRow): Fund {
  const mix = {} as AssetMix;
  for (const key of ASSET_CLASSES) mix[key] = num(row[key]);
  return {
    id: row.id,
    name: row.name,
    manager: row.manager,
    asisaCategory: row.asisa_category,
    isin: row.isin,
    shareClass: row.share_class,
    currency: isFundCurrency(row.currency) ? row.currency : 'ZAR',
    inceptionDate: row.inception_date,
    mix,
    offshore: num(row.offshore),
    annualCost: num(row.annual_cost),
    factSheetDate: row.fact_sheet_date,
    factSheetUrl: row.fact_sheet_url,
    returns: {
      y1: num(row.return_1y),
      y3: num(row.return_3y),
      y5: num(row.return_5y),
      y10: num(row.return_10y),
      si: num(row.return_since_inception),
    },
    factSheetCheck:
      row.fact_sheet_checked_at && isCheckResult(row.fact_sheet_check)
        ? {
            at: row.fact_sheet_checked_at,
            result: row.fact_sheet_check,
            note: row.fact_sheet_check_note ?? '',
          }
        : null,
    archived: row.archived_at !== null,
    onWebsite: row.on_website === true,
    updatedAt: row.updated_at,
  };
}

export function rowFromInput(input: FundInput): Record<string, unknown> {
  return {
    name: input.name,
    name_key: fundNameKey(input.name),
    manager: input.manager,
    asisa_category: input.asisaCategory,
    isin: input.isin,
    share_class: input.shareClass,
    currency: input.currency,
    inception_date: input.inceptionDate,
    ...input.mix,
    offshore: input.offshore,
    annual_cost: input.annualCost,
    fact_sheet_date: input.factSheetDate,
    fact_sheet_url: input.factSheetUrl,
    return_1y: input.returns.y1,
    return_3y: input.returns.y3,
    return_5y: input.returns.y5,
    return_10y: input.returns.y10,
    return_since_inception: input.returns.si,
  };
}

/** PostgREST answers at most this many rows. */
const ROWS_PER_REQUEST = 1000;

/** Ids go in a request's address, which has a limit. */
const IDS_PER_REQUEST = 100;

function* batches(ids: readonly string[]): Generator<string[]> {
  for (let i = 0; i < ids.length; i += IDS_PER_REQUEST) yield ids.slice(i, i + IDS_PER_REQUEST);
}

/** What a search may contain: the name key's letters, digits and spaces. */
export function searchTerm(q: string | undefined): string {
  return fundNameKey(q ?? '').slice(0, 60);
}

export const UNIQUE_VIOLATION = '23505';

/** Which of the table's two uniqueness rules a write broke (the index is in the message). */
export function duplicateError(error: { message?: string }): DuplicateFundError {
  return error.message?.includes('funds_isin_active_idx')
    ? new DuplicateIsinError()
    : new DuplicateFundError();
}

let db: SupabaseClient | undefined;

/** The service-role client this function's stores share, made on first use. */
export function serviceClient(): SupabaseClient {
  db ??= createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  return db;
}

export function createSupabaseFundStore(client?: SupabaseClient): FundStore {
  const supabase = (): SupabaseClient => client ?? serviceClient();

  return {
    async list({ q, limit, offset = 0, includeArchived }) {
      let query = supabase()
        .from('funds')
        .select(FUND_COLUMNS)
        .order('name', { ascending: true })
        .order('id', { ascending: true })
        .range(offset, offset + limit);
      if (!includeArchived) query = query.is('archived_at', null);
      const term = searchTerm(q);
      if (term) {
        // Only letters, digits and spaces reach the filter, so nothing in it
        // can be read as PostgREST syntax.
        const like = `%${term.replace(/ /g, '%')}%`;
        query = query.or(
          `name_key.ilike.${like},manager.ilike.${like},asisa_category.ilike.${like},isin.ilike.${like}`,
        );
      }
      const { data, error } = await query;
      if (error) throw new Error(`funds read failed: ${error.message}`);
      const rows = (data ?? []) as FundRow[];
      return { funds: rows.slice(0, limit).map(fundFromRow), truncated: rows.length > limit };
    },

    async byIds(ids) {
      const funds: Fund[] = [];
      for (const batch of batches(ids)) {
        const { data, error } = await supabase().from('funds').select(FUND_COLUMNS).in('id', batch);
        if (error) throw new Error(`funds read failed: ${error.message}`);
        funds.push(...((data ?? []) as FundRow[]).map(fundFromRow));
      }
      return funds.sort((a, b) => a.name.localeCompare(b.name));
    },

    async create(input, userId) {
      const { data, error } = await supabase()
        .from('funds')
        .insert({ ...rowFromInput(input), created_by: userId, updated_by: userId })
        .select(FUND_COLUMNS)
        .single();
      if (error?.code === UNIQUE_VIOLATION) throw duplicateError(error);
      if (error || !data) throw new Error(`funds write failed: ${error?.message}`);
      return fundFromRow(data as FundRow);
    },

    async update(id, input, archived, userId) {
      const { data: existing, error: readError } = await supabase()
        .from('funds')
        .select('archived_at, fact_sheet_url')
        .eq('id', id)
        .maybeSingle();
      if (readError) throw new Error(`funds read failed: ${readError.message}`);
      if (!existing) return null;
      const before = existing as { archived_at: string | null; fact_sheet_url: string | null };
      const wasArchivedAt = before.archived_at;
      const now = new Date().toISOString();
      const { data, error } = await supabase()
        .from('funds')
        .update({
          ...rowFromInput(input),
          // Keep the first archive time when an archived fund is edited.
          archived_at: archived ? (wasArchivedAt ?? now) : null,
          // What an admin corrected may be what the last reading was held for.
          sheet_hash: null,
          // An archived fund comes off the website, and stays off if it comes back.
          ...(archived ? { on_website: false } : {}),
          // A new link is a sheet not looked at yet.
          ...(before.fact_sheet_url === input.factSheetUrl
            ? {}
            : {
                ...LINK_NOT_LOOKED_AT,
                link_checked_at: null,
                link_check: null,
              }),
          updated_at: now,
          updated_by: userId,
        })
        .eq('id', id)
        .select(FUND_COLUMNS)
        .maybeSingle();
      if (error?.code === UNIQUE_VIOLATION) throw duplicateError(error);
      if (error) throw new Error(`funds write failed: ${error.message}`);
      return data ? fundFromRow(data as FundRow) : null;
    },

    async dueForCheck({ sheetBefore, checkedBefore, limit }) {
      const { data, error } = await supabase()
        .from('funds')
        .select(`${FUND_COLUMNS}, sheet_hash, newer_sheet_url`)
        .is('archived_at', null)
        .or('fact_sheet_url.not.is.null,newer_sheet_url.not.is.null')
        // Both values are dates this module was handed by the job, quoted so
        // their punctuation cannot be read as filter syntax.
        .or(`fact_sheet_date.is.null,fact_sheet_date.lt."${sheetBefore}"`)
        .or(`sheet_seen_date.is.null,sheet_seen_date.lt."${sheetBefore}"`)
        .or(`fact_sheet_checked_at.is.null,fact_sheet_checked_at.lt."${checkedBefore}"`)
        // A sheet that is only linked is looked at once a month, not every few days.
        .or(
          `fact_sheet_check.is.null,fact_sheet_check.neq.link_only,fact_sheet_checked_at.lt."${sheetBefore}"`,
        )
        .order('fact_sheet_checked_at', { ascending: true, nullsFirst: true })
        .limit(limit);
      if (error) throw new Error(`funds read failed: ${error.message}`);
      type DueRow = FundRow & { sheet_hash: string | null; newer_sheet_url: string | null };
      return ((data ?? []) as DueRow[]).map((row) => ({
        ...fundFromRow(row),
        sheetHash: row.sheet_hash,
        newerSheetUrl: row.newer_sheet_url,
      }));
    },

    async dueLinks({ checkedBefore, limit }) {
      const { data, error } = await supabase()
        .from('funds')
        .select('id, fact_sheet_url, fact_sheet_date')
        .is('archived_at', null)
        .not('fact_sheet_url', 'is', null)
        // A date this module was handed by the job, quoted as in dueForCheck.
        .or(`link_checked_at.is.null,link_checked_at.lt."${checkedBefore}"`)
        .order('link_checked_at', { ascending: true, nullsFirst: true })
        .limit(limit);
      if (error) throw new Error(`funds read failed: ${error.message}`);
      type LinkRow = { id: string; fact_sheet_url: string; fact_sheet_date: string | null };
      return ((data ?? []) as LinkRow[]).map((row) => ({
        id: row.id,
        url: row.fact_sheet_url,
        hasFigures: row.fact_sheet_date !== null,
      }));
    },

    async recordLink({ id, url, hasFigures }, { at, result, movedTo }) {
      const moved = movedTo && !hasFigures;
      let write = supabase()
        .from('funds')
        .update({
          link_checked_at: at,
          link_check: result,
          ...(movedTo && hasFigures ? { newer_sheet_url: movedTo } : {}),
          ...(moved
            ? { ...LINK_NOT_LOOKED_AT, sheet_hash: null, fact_sheet_url: movedTo, updated_at: at }
            : {}),
        })
        .eq('id', id)
        .eq('fact_sheet_url', url);
      // Figures approved since the look belong to the sheet at the link.
      if (moved) write = write.is('fact_sheet_date', null);
      const { error } = await write;
      if (error) throw new Error(`funds write failed: ${error.message}`);
    },

    async recordCheck(id, check, file) {
      const { error } = await supabase()
        .from('funds')
        .update({
          fact_sheet_checked_at: check.at,
          fact_sheet_check: check.result,
          fact_sheet_check_note: check.note.slice(0, CHECK_NOTE_MAX),
        })
        .eq('id', id);
      if (error) throw new Error(`funds write failed: ${error.message}`);
      if (!file) return;
      const { error: fileError } = await supabase()
        .from('funds')
        .update({ sheet_hash: file.hash })
        .eq('id', id)
        .eq('updated_at', file.fundUpdatedAt);
      if (fileError) throw new Error(`funds write failed: ${fileError.message}`);
    },

    async onWebsite() {
      const funds: Fund[] = [];
      for (;;) {
        const { data, error } = await supabase()
          .from('funds')
          .select(FUND_COLUMNS)
          .eq('on_website', true)
          .is('archived_at', null)
          .order('name', { ascending: true })
          .order('id', { ascending: true })
          .range(funds.length, funds.length + ROWS_PER_REQUEST - 1);
        if (error) throw new Error(`funds read failed: ${error.message}`);
        const rows = (data ?? []) as FundRow[];
        funds.push(...rows.map(fundFromRow));
        if (rows.length < ROWS_PER_REQUEST) return funds;
      }
    },

    async setOnWebsite(ids, on, userId) {
      let changed = 0;
      for (const batch of batches(ids)) {
        const { data, error } = await supabase()
          .from('funds')
          .update({ on_website: on, updated_at: new Date().toISOString(), updated_by: userId })
          .in('id', batch)
          .eq('on_website', !on)
          .is('archived_at', null)
          .select('id');
        if (error) throw new Error(`funds write failed: ${error.message}`);
        changed += (data ?? []).length;
      }
      return changed;
    },

    async policyCounts() {
      const { data, error } = await supabase().rpc('fund_policy_counts');
      if (error) throw new Error(`fund policy counts failed: ${error.message}`);
      const counts: Record<string, number> = {};
      for (const row of (data ?? []) as { fund_id: string; policies: number | string }[]) {
        counts[row.fund_id] = Number(row.policies);
      }
      return counts;
    },
  };
}
