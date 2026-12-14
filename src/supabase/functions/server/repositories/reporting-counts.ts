/**
 * Count primitives for reporting. Only known key intervals and fields can be
 * interpolated. Dynamic group labels travel as individual SDK parameters.
 */
import { getReportingSupabaseClient } from '../reporting-service-helpers.ts';

type Prefix = 'user_profile:' | 'application:' | 'communication_history:';
type GroupField = 'value->>accountType' | 'value->>status';
export type CountedGroup = { key: string; type: string; count: number };

export function exact({ error, count }: { error: unknown; count: number | null }): number {
  if (error || count === null || !Number.isSafeInteger(count) || count < 0)
    throw new Error('Report count unavailable');
  return count;
}

function table(client = getReportingSupabaseClient()) {
  return client.from('kv_store_91ed8379');
}

// HEAD omits the response body. LIMIT 0 also skips fetching result rows
// for the page while the exact count covers the full filtered interval.
export function countKeys(prefix: Prefix, client = getReportingSupabaseClient()) {
  return table(client)
    .select('key', { count: 'exact', head: true })
    .limit(0)
    .gte('key', prefix)
    .lt('key', prefix + '\uffff');
}

// UTC dates and timestamps can be compared in Postgres. The bare date
// and the second without milliseconds need tie handling at the cutoff.
// Offsets and other formats use the original JavaScript date conversion.
const day = '[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])';
const time = '([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]{3})?Z';
export const utcPattern = `^${day}(T${time})?$`;

const ISO = `"${utcPattern}"`;

// A day without a time sorts before midnight. A second without milliseconds
// sorts after its fractional forms, so the equality case needs a separate test.
function boundary(field: string, date: Date, lower: boolean) {
  const instant = date.toISOString();
  const value = instant.endsWith('T00:00:00.000Z') ? instant.slice(0, 10) : instant;
  const test = `${field}.${lower ? 'gte' : 'lt'}.${value}`;
  if (!date.getUTCMilliseconds()) return test;
  const second = instant.slice(0, 19) + 'Z';
  return lower ? `${test},${field}.neq.${second}` : `or(${test},${field}.eq.${second})`;
}

export function reportDates(preferred: 'created_at' | 'createdAt') {
  const primary = 'value->>' + preferred;
  const fallback = preferred === 'createdAt' ? 'value->>created_at' : 'value->>createdAt';
  const useFallback = `or(${primary}.is.null,${primary}.eq.)`;
  const irregular = `and(${primary}.neq.,${primary}.not.match.${ISO}),and(${useFallback},${fallback}.neq.,${fallback}.not.match.${ISO})`;

  function within(start?: Date, before?: Date) {
    const filter = (field: string) =>
      [
        ...(start ? [boundary(field, start, true)] : []),
        ...(before ? [boundary(field, before, false)] : []),
        `${field}.match.${ISO}`,
      ].join(',');
    return `and(${filter(primary)}),and(${useFallback},${filter(fallback)})`;
  }
  return { irregular, within };
}

export function defaultGroup(field: GroupField, label: 'personal' | 'unknown') {
  return `${field}.is.null,${field}.eq.,${field}.eq.${label}`;
}

type GroupQuery = {
  prefix: Prefix;
  field: GroupField;
  label: 'personal' | 'unknown';
  filter?: string;
};

// An exact count covers all remaining matches, even with LIMIT 1. Exclude
// each discovered type and take the difference to find its group size.
// Keep dynamic labels out of the raw PostgREST logical expression.
async function otherGroups({ prefix, field, label, filter }: GroupQuery): Promise<CountedGroup[]> {
  const groups: CountedGroup[] = [];
  let previous = 0;
  for (;;) {
    let query = table()
      .select(`key,kind:${field}` as const, { count: 'exact' })
      .gte('key', prefix)
      .lt('key', prefix + '\uffff')
      .neq(field, '')
      .neq(field, label)
      .order('key')
      .limit(1);
    if (filter) query = query.or(filter);
    for (const { type } of groups) query = query.neq(field, type);
    const result = await query;
    const remaining = exact(result);
    if (groups.length) {
      if (remaining >= previous) throw new Error('Inconsistent report groups');
      groups[groups.length - 1].count = previous - remaining;
    }
    if (!remaining) return groups;
    const row = result.data?.[0];
    const type = row?.kind;
    if (
      typeof row?.key !== 'string' ||
      typeof type !== 'string' ||
      !type ||
      type === label ||
      type.length > 128 ||
      groups.length >= 32 ||
      groups.some((group) => group.type === type)
    )
      throw new Error('Incomplete report groups');
    groups.push({ key: row.key, type, count: remaining });
    if (remaining === 1) return groups;
    previous = remaining;
  }
}

// Counts and the first key per label preserve the original first-seen
// order. Optional extra rows are the bounded non-UTC date projection.
export async function groupedCounts(options: GroupQuery, extra: CountedGroup[] = []) {
  const { prefix, field, label, filter } = options;
  let total = countKeys(prefix);
  let defaults = table()
    .select('key', { count: 'exact' })
    .gte('key', prefix)
    .lt('key', prefix + '\uffff')
    .or(defaultGroup(field, label))
    .order('key')
    .limit(1);
  if (filter) {
    total = total.or(filter);
    defaults = defaults.or(filter);
  }
  const [all, individual, groups] = await Promise.all([total, defaults, otherGroups(options)]);
  const count = exact(individual);
  if (count) {
    const key = individual.data?.[0]?.key;
    if (typeof key !== 'string') throw new Error('Incomplete report groups');
    groups.push({ key, type: label, count });
  }
  if (groups.reduce((sum, group) => sum + group.count, 0) !== exact(all)) {
    throw new Error('Inconsistent report groups');
  }
  groups.push(...extra);
  groups.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const counts = new Map<string, number>();
  for (const group of groups) counts.set(group.type, (counts.get(group.type) ?? 0) + group.count);
  return counts;
}
