/**
 * The reporting denominator is all user_profile: keys, including facets. The
 * personal-info spreadsheet has a different population. Keep the same key
 * interval as kv_store (a LIKE pattern would treat the underscore as a wildcard).
 */
import { getReportingSupabaseClient } from '../reporting-service-helpers.ts';
import type { KvReportClient, ReportPeriod } from '../reporting-types.ts';
import { CLIENT_PROFILE_NAMESPACE as prefix } from './integration-book-repository.ts';
import { MAX_PAGE_SIZE } from './kv-repository.ts';

type Result = { error: unknown; count: number | null };

function exact({ error, count }: Result): number {
  if (error || count === null || !Number.isSafeInteger(count) || count < 0) {
    throw new Error('Profile report count unavailable');
  }
  return count;
}

function profiles() {
  return getReportingSupabaseClient().from('kv_store_91ed8379');
}

function countProfiles() {
  return profiles()
    .select('key', { count: 'exact', head: true })
    .gte('key', prefix)
    .lt('key', prefix + '\uffff');
}

// UTC dates and timestamps can be compared in Postgres. The bare date
// and the second without milliseconds need tie handling at the cutoff.
// Offsets and other formats use the original JavaScript date conversion.
const day = '[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])';
const time = '([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]{3})?Z';
const utcPattern = `^${day}(T${time})?$`;
const ISO = `"${utcPattern}"`;
const primary = 'value->>createdAt';
const fallback = 'value->>created_at';
const useFallback = `or(${primary}.is.null,${primary}.eq.)`;

async function legacyDates(): Promise<Date[]> {
  const result = await profiles()
    .select('current:value->createdAt,legacy:value->created_at', { count: 'exact' })
    .gte('key', prefix)
    .lt('key', prefix + '\uffff')
    .or(
      `and(${primary}.neq.,${primary}.not.match.${ISO}),and(${useFallback},${fallback}.neq.,${fallback}.not.match.${ISO})`,
    )
    .limit(MAX_PAGE_SIZE);
  const count = exact(result);
  if (!result.data || result.data.length !== count) {
    throw new Error('Incomplete profile date report');
  }
  return result.data.map((row) => {
    const value = row.current || row.legacy;
    return new Date(typeof value === 'string' || typeof value === 'number' ? value : '');
  });
}

/** Three parallel reads. No profile bodies or regular dates cross the wire. */
export async function readDashboardProfiles(since: Date) {
  const instant = since.toISOString();
  const cutoff = instant.endsWith('T00:00:00.000Z') ? instant.slice(0, 10) : instant;
  function recentFilter(field: string) {
    // In text order 12:00:00Z follows 12:00:00.001Z, but it is earlier.
    const excludeWholeSecond = since.getUTCMilliseconds()
      ? `,${field}.neq.${instant.slice(0, 19)}Z`
      : '';
    return `${field}.match.${ISO},${field}.gte.${cutoff}${excludeWholeSecond}`;
  }
  const [all, current, legacy] = await Promise.all([
    countProfiles(),
    countProfiles().or(
      `and(${recentFilter(primary)}),and(${useFallback},${recentFilter(fallback)})`,
    ),
    legacyDates(),
  ]);
  const total = exact(all);
  const recent = exact(current) + legacy.filter((date) => date >= since).length;
  if (recent > total) throw new Error('Inconsistent profile counts');
  return { total, recent };
}

export async function readRetentionCounts() {
  const [all, inactive] = await Promise.all([
    countProfiles(),
    countProfiles().eq('value->>inactive', 'true'),
  ]);
  const totalClients = exact(all);
  const activeClients = totalClients - exact(inactive);
  if (activeClients < 0) throw new Error('Inconsistent profile counts');
  return { totalClients, activeClients };
}

const accountType = 'value->>accountType';
const personal = `${accountType}.is.null,${accountType}.eq.,${accountType}.eq.personal`;
type AccountGroup = { key: string; type: string; count: number };

// An exact count covers all remaining matches, even with LIMIT 1. Exclude
// each discovered type and take the difference to find its group size.
// Keep dynamic labels out of the raw PostgREST logical expression.
async function otherAccountTypes(): Promise<AccountGroup[]> {
  const groups: AccountGroup[] = [];
  let previous = 0;
  for (;;) {
    let query = profiles()
      .select('key,kind:value->>accountType', { count: 'exact' })
      .gte('key', prefix)
      .lt('key', prefix + '\uffff')
      .neq(accountType, '')
      .neq(accountType, 'personal')
      .order('key')
      .limit(1);
    for (const { type } of groups) query = query.neq(accountType, type);
    const result = await query;
    const remaining = exact(result);
    if (groups.length) {
      if (remaining >= previous) throw new Error('Inconsistent profile groups');
      groups[groups.length - 1].count = previous - remaining;
    }
    if (!remaining) return groups;
    const row = result.data?.[0];
    const type = row?.kind;
    if (
      typeof row?.key !== 'string' ||
      typeof type !== 'string' ||
      !type ||
      type === 'personal' ||
      type.length > 128 ||
      groups.length >= 32 ||
      groups.some((group) => group.type === type)
    )
      throw new Error('Incomplete profile groups');
    groups.push({ key: row.key, type, count: remaining });
    if (remaining === 1) return groups;
    previous = remaining;
  }
}

// Run the common personal/default group in parallel with the other types.
// Only the first key of each group is needed to restore first-seen order.
export async function readAccountTypeCounts(): Promise<Map<string, number>> {
  const [all, individual, groups] = await Promise.all([
    countProfiles(),
    profiles()
      .select('key', { count: 'exact' })
      .gte('key', prefix)
      .lt('key', prefix + '\uffff')
      .or(personal)
      .order('key')
      .limit(1),
    otherAccountTypes(),
  ]);
  const count = exact(individual);
  if (count) {
    const key = individual.data?.[0]?.key;
    if (typeof key !== 'string') throw new Error('Incomplete profile groups');
    groups.push({ key, type: 'personal', count });
  }
  if (groups.reduce((sum, group) => sum + group.count, 0) !== exact(all)) {
    throw new Error('Inconsistent profile groups');
  }
  groups.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return new Map(groups.map(({ type, count }) => [type, count]));
}

/** Keyset pagination for the legacy personal list. The active spreadsheet uses its own headings. */
export async function personalProfilePage(startAfter?: string) {
  let query = profiles()
    .select('key,userId:value->userId,personalInformation:value->personalInformation', {
      count: 'exact',
    })
    .gte('key', prefix)
    .lt('key', prefix + '\uffff')
    .or(personal)
    .order('key')
    .limit(MAX_PAGE_SIZE);
  if (startAfter) query = query.gt('key', startAfter);
  const result = await query;
  const count = exact(result);
  const rows = result.data;
  if (!rows || (count > 0 && !rows.length)) throw new Error('Incomplete personal profile page');
  return {
    items: rows.map(({ userId, personalInformation }): KvReportClient => ({
      userId,
      personalInformation:
        personalInformation &&
        typeof personalInformation === 'object' &&
        !Array.isArray(personalInformation)
          ? personalInformation
          : undefined,
    })),
    nextCursor: rows.length < count ? (rows[rows.length - 1].key as string) : null,
  };
}

// Skip straight to the first record in the next occupied calendar period.
// A count belongs to the whole remaining interval. Only its first timestamp
// is returned, regardless of how many thousands of profiles share the period.
async function calendarCounts(field: typeof primary | typeof fallback, period: ReportPeriod) {
  const buckets: Array<{ date: Date; count: number }> = [];
  let from: string | undefined;
  let previous = 0;
  for (;;) {
    let query = profiles()
      .select(`stamp:${field}`, { count: 'exact' })
      .gte('key', prefix)
      .lt('key', prefix + '\uffff')
      .filter(field, 'match', utcPattern)
      .order(field)
      .limit(1);
    if (field === fallback) query = query.or(`${primary}.is.null,${primary}.eq.`);
    if (from) query = query.gte(field, from);
    const result = await query;
    const remaining = exact(result);
    if (buckets.length) {
      if (previous <= remaining) throw new Error('Inconsistent profile growth');
      buckets[buckets.length - 1].count = previous - remaining;
    }
    if (!remaining) return buckets;
    const stamp = result.data?.[0]?.stamp;
    if (!stamp || buckets.length >= 64) throw new Error('Incomplete profile growth');
    const date = new Date(stamp);
    if (remaining === 1) {
      buckets.push({ date, count: 1 });
      return buckets;
    }
    buckets.push({ date, count: 0 });
    const next = new Date(date);
    next.setUTCHours(0, 0, 0, 0);
    if (period === 'year') next.setUTCFullYear(next.getUTCFullYear() + 1, 0, 1);
    else if (period === 'month') next.setUTCMonth(next.getUTCMonth() + 1, 1);
    else next.setUTCDate(next.getUTCDate() + (period === 'week' ? 7 - next.getUTCDay() : 1));
    from = next.toISOString().slice(0, 10);
    previous = remaining;
  }
}

export async function readGrowthCounts(period: ReportPeriod) {
  const [all, current, old, legacy] = await Promise.all([
    countProfiles(),
    calendarCounts(primary, period),
    calendarCounts(fallback, period),
    legacyDates(),
  ]);
  const total = exact(all);
  const buckets = [...current, ...old, ...legacy.map((date) => ({ date, count: 1 }))];
  const undated = total - buckets.reduce((sum, row) => sum + row.count, 0);
  if (undated < 0) throw new Error('Inconsistent profile growth');
  if (undated) buckets.push({ date: new Date(''), count: undated });
  return { total, buckets };
}
