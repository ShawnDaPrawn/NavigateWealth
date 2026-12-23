/**
 * Spreadsheet endpoints produce one response only after all pages have passed.
 * Each statement counts the remaining interval, so a lower server-side row
 * cap cannot be confused with the last page. These are separate reads, not
 * one database snapshot. Equal-count concurrent edits can still be observed.
 */
import { getReportingSupabaseClient } from '../reporting-service-helpers.ts';
import { CLIENT_PROFILE_NAMESPACE } from './integration-book-repository.ts';
import { MAX_PAGE_SIZE } from './kv-repository.ts';
import { exact } from './reporting-counts.ts';

type ExportPrefix =
  | typeof CLIENT_PROFILE_NAMESPACE
  | 'application:'
  | 'security:'
  | 'risk_planning_fna:'
  | 'retirement_fna:'
  | 'medical-fna:client'
  | 'investment-ina:client:'
  | 'tax-planning-fna:client:'
  | 'estate-planning-fna:client:'
  | 'fna:';
type ExportRow = Record<string, unknown> & { key: string };
const personalInfo = ':personal_info';

export async function* exportRows(prefix: ExportPrefix, columns: readonly string[]) {
  const client = getReportingSupabaseClient();
  // The repository supplies fixed JSON fields. Keep booleans and numbers as JSON.
  // For a nested projection expose just its leaf, e.g. popiaConsent.
  const projection = [
    'key',
    ...columns.map((column) => {
      const [path, alias] = column.split(' as ');
      return (alias ?? path.split('->').at(-1)) + ':value->' + path;
    }),
  ].join(',');
  let after: string | undefined;
  let remainingRows: number | undefined;
  const seen = new Set<string>();

  for (;;) {
    let query = client
      .from('kv_store_91ed8379')
      .select(projection, { count: 'exact' })
      .gte('key', prefix)
      .lt('key', prefix + '\uffff')
      .order('key', { ascending: true })
      .limit(MAX_PAGE_SIZE);
    // An unescaped underscore in a LIKE expression matches any character.
    if (prefix === CLIENT_PROFILE_NAMESPACE) query = query.like('key', '%:personal\\_info');
    if (after !== undefined) query = query.gt('key', after);

    const response = await query.returns<ExportRow[]>();
    const count = exact(response);
    const page = response.data;
    if (
      !Array.isArray(page) ||
      page.length > MAX_PAGE_SIZE ||
      page.length > count ||
      (count > 0 && !page.length) ||
      (remainingRows !== undefined && remainingRows !== count)
    ) {
      throw new Error('Incomplete export. Please try again.');
    }

    for (const row of page) {
      const key = row?.key;
      if (
        typeof key !== 'string' ||
        !key.startsWith(prefix) ||
        (prefix === CLIENT_PROFILE_NAMESPACE && !key.endsWith(personalInfo)) ||
        seen.has(key)
      )
        throw new Error('Invalid or repeated export key');
      seen.add(key);
      yield row;
    }
    if (page.length === count) return;
    after = page[page.length - 1].key;
    remainingRows = count - page.length;
  }
}
