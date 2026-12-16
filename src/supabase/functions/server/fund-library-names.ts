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
import { createClient } from 'jsr:@supabase/supabase-js@2.49.8';

export interface LibraryFundName {
  id: string;
  name: string;
}

/** The most funds offered to the model in one statement's prompt. */
export const LIBRARY_FUNDS_MAX = 600;

/** The funds not archived, by name. Throws when the table cannot be read. */
export async function listLibraryFundNames(): Promise<LibraryFundName[]> {
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  );
  const { data, error } = await supabase
    .from('funds')
    .select('id, name')
    .is('archived_at', null)
    .order('name')
    .limit(LIBRARY_FUNDS_MAX);
  if (error) throw new Error(`The fund library could not be read: ${error.message}`);
  return ((data ?? []) as LibraryFundName[]).filter((fund) => fund.id && fund.name);
}
