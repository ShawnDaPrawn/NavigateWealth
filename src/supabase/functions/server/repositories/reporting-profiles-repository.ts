/**
 * The reporting denominator is all user_profile: keys, including facets. The
 * personal-info spreadsheet has a different population. Keep the same key
 * interval as kv_store (a LIKE pattern would treat the underscore as a wildcard).
 */
import { getReportingSupabaseClient } from '../reporting-service-helpers.ts';
import type { KvReportClient, ReportPeriod } from '../reporting-types.ts';
import { CLIENT_PROFILE_NAMESPACE as prefix } from './integration-book-repository.ts';
import { exportRows } from './reporting-export-pages.ts';
import { MAX_PAGE_SIZE } from './kv-repository.ts';
import {
  countKeys,
  defaultGroup,
  exact,
  groupedCounts,
  reportDates,
  utcPattern,
} from './reporting-counts.ts';

function profiles() {
  return getReportingSupabaseClient().from('kv_store_91ed8379');
}
const primary = 'value->>createdAt';
const fallback = 'value->>created_at';
const dates = reportDates('createdAt');

async function legacyDates(): Promise<Date[]> {
  const result = await profiles()
    .select('current:value->createdAt,legacy:value->created_at', { count: 'exact' })
    .gte('key', prefix)
    .lt('key', prefix + '\uffff')
    .or(dates.irregular)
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
  const [all, current, legacy] = await Promise.all([
    countKeys(prefix),
    countKeys(prefix).or(dates.within(since)),
    legacyDates(),
  ]);
  const total = exact(all);
  const recent = exact(current) + legacy.filter((date) => date >= since).length;
  if (recent > total) throw new Error('Inconsistent profile counts');
  return { total, recent };
}

export async function readRetentionCounts() {
  const [all, inactive] = await Promise.all([
    countKeys(prefix),
    countKeys(prefix).eq('value->>inactive', 'true'),
  ]);
  const totalClients = exact(all);
  const activeClients = totalClients - exact(inactive);
  if (activeClients < 0) throw new Error('Inconsistent profile counts');
  return { totalClients, activeClients };
}

const accountType = 'value->>accountType';
const personal = defaultGroup(accountType, 'personal');

export function readAccountTypeCounts() {
  return groupedCounts({ prefix, field: accountType, label: 'personal' });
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
    countKeys(prefix),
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

// This spreadsheet includes every personal_info facet regardless of account type.
// Its field list is fixed here, never taken from a caller or a saved report.
export function personalClientExportRows() {
  return exportRows(prefix, [
    // Which application still waits, and what was changed here since.
    'applicationStatus',
    'applicationId',
    '_answersChangedAt',
    '_applicationMeta',
    // What they agreed to. Both blocks hold nothing but consents and their dates.
    '_termsConsent',
    'ownConsents:complianceDeclarations->consents',
    'personalInformation',
    'employers',
    'familyMembers',
    'identityDocuments',
    'title',
    'firstName',
    'middleName',
    'lastName',
    'surname',
    'preferredName',
    'dateOfBirth',
    'gender',
    'nationality',
    'maritalStatus',
    'maritalRegime',
    'idNumber',
    'passportNumber',
    'taxNumber',
    'email',
    'secondaryEmail',
    'phoneNumber',
    'alternativePhone',
    'preferredContactMethod',
    'residentialAddressLine1',
    'residentialAddressLine2',
    'residentialSuburb',
    'residentialCity',
    'residentialProvince',
    'residentialPostalCode',
    'residentialCountry',
    'employmentStatus',
    'selfEmployedCompanyName',
    'selfEmployedIndustry',
    'selfEmployedDescription',
    'grossIncome',
    'netIncome',
    'grossMonthlyIncome',
    'netMonthlyIncome',
    'grossAnnualIncome',
    'netAnnualIncome',
    'emergencyContactName',
    'emergencyContactRelationship',
    'emergencyContactPhone',
    'smokerStatus',
    'formerSmoker',
    'hasChronicConditions',
    'bloodType',
  ]);
}
