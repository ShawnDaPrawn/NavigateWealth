/** The table `public.fund_platforms`, behind an interface the routes' tests can stand in for. */
import type { SupabaseClient } from '../server/supabase-sdk.ts';

import type { ListedClass, PlatformLink } from '../../../shared/funds/platforms.ts';

export interface PlatformStore {
  all(): Promise<PlatformLink[]>;
  /** Adds these classes to the platform, or brings them up to date. */
  save(platform: string, links: Array<ListedClass & { fundId: string }>, on: string): Promise<void>;
  /** Takes these classes off the platform; the funds they were classes of. */
  remove(platform: string, isins: string[]): Promise<string[]>;
}

interface PlatformRow {
  platform: string;
  isin: string;
  fund_id: string;
  share_class: string | null;
  annual_cost: number | string | null;
  seen_on: string;
}

/** PostgREST answers at most 1,000 rows a request. */
const PAGE = 1000;

export function createSupabasePlatformStore(client: () => SupabaseClient): PlatformStore {
  return {
    async all() {
      const links: PlatformLink[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await client()
          .from('fund_platforms')
          .select('platform, isin, fund_id, share_class, annual_cost, seen_on')
          .order('platform')
          .order('isin')
          .range(from, from + PAGE - 1);
        if (error) throw new Error(`fund platforms read failed: ${error.message}`);
        const rows = (data ?? []) as PlatformRow[];
        for (const row of rows) {
          links.push({
            platform: row.platform,
            isin: row.isin,
            fundId: row.fund_id,
            shareClass: row.share_class,
            annualCost: row.annual_cost === null ? null : Number(row.annual_cost),
            seenOn: row.seen_on,
          });
        }
        if (rows.length < PAGE) return links;
      }
    },

    async save(platform, links, on) {
      if (links.length === 0) return;
      const { error } = await client()
        .from('fund_platforms')
        .upsert(
          links.map((link) => ({
            platform,
            isin: link.isin,
            fund_id: link.fundId,
            share_class: link.shareClass,
            annual_cost: link.annualCost,
            seen_on: on,
          })),
          { onConflict: 'platform,isin' },
        );
      if (error) throw new Error(`fund platforms write failed: ${error.message}`);
    },

    async remove(platform, isins) {
      if (isins.length === 0) return [];
      const { data, error } = await client()
        .from('fund_platforms')
        .delete()
        .eq('platform', platform)
        .in('isin', isins)
        .select('fund_id');
      if (error) throw new Error(`fund platforms write failed: ${error.message}`);
      return ((data ?? []) as Array<{ fund_id: string }>).map((row) => row.fund_id);
    },
  };
}
