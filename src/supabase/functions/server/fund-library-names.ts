/**
 * The fund library's names, for matching a statement's funds to it.
 *
 * The library is the `public.funds` table, written by the `funds` Edge
 * Function (docs/architecture/fund-library.md). Statement reading only needs
 * each fund's id and name, so this reads those two columns of the funds not
 * archived, and nothing else of the table.
 *
 * @module server/fund-library-names
 */
import { createClient } from './supabase-sdk.ts';

export interface LibraryFundName {
  id: string;
  name: string;
}

/** The most rows the database gives in one request. */
const PAGE = 1000;
/** Far over the library's size, so that a fault cannot read for ever. */
const PAGES_MAX = 10;

/**
 * Every fund not archived, by name, however many there are: a fund left out
 * here can never be matched on a statement. Throws when the table cannot be read.
 */
export async function listLibraryFundNames(): Promise<LibraryFundName[]> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const funds: LibraryFundName[] = [];
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const { data, error } = await supabase
      .from('funds')
      .select('id, name')
      .is('archived_at', null)
      .order('name')
      .order('id')
      .range(page * PAGE, (page + 1) * PAGE - 1);
    if (error) throw new Error(`The fund library could not be read: ${error.message}`);
    const rows = (data ?? []) as LibraryFundName[];
    funds.push(...rows.filter((fund) => fund.id && fund.name));
    if (rows.length < PAGE) break;
  }
  return funds;
}
