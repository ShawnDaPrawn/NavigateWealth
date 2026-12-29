/** Reporting intentionally includes the entire application: interval, including step keys. */
import { getReportingSupabaseClient } from '../reporting-service-helpers.ts';
import { exportRows } from './reporting-export-pages.ts';
import { MAX_PAGE_SIZE } from './kv-repository.ts';
import {
  countKeys,
  exact,
  groupedCounts,
  reportDates,
  type CountedGroup,
} from './reporting-counts.ts';

const prefix = 'application:';
const field = 'value->>status';
const dates = reportDates('created_at');

// Only nonstandard dates need JavaScript conversion. No application body
// or embedded personal information is needed for either report.
async function irregularDates(client = getReportingSupabaseClient()) {
  const result = await client
    .from('kv_store_91ed8379')
    .select('key,status:value->>status,primary:value->created_at,fallback:value->createdAt', {
      count: 'exact',
    })
    .gte('key', prefix)
    .lt('key', prefix + '\uffff')
    .or(dates.irregular)
    .limit(MAX_PAGE_SIZE);
  const count = exact(result);
  if (!result.data || result.data.length !== count) throw new Error('Incomplete application dates');
  return result.data.map((row) => {
    const raw = row.primary || row.fallback;
    return {
      key: row.key as string,
      type: row.status || 'unknown',
      date: new Date(typeof raw === 'string' || typeof raw === 'number' ? raw : ''),
    };
  });
}

export async function readDashboardApplications(since: Date, previousSince: Date) {
  const client = getReportingSupabaseClient();
  const [all, pendingCount, approvedCount, current, prior, legacy] = await Promise.all([
    countKeys(prefix, client),
    countKeys(prefix, client).eq(field, 'pending'),
    countKeys(prefix, client).eq(field, 'approved'),
    countKeys(prefix, client).or(dates.within(since)),
    countKeys(prefix, client).or(dates.within(previousSince, since)),
    irregularDates(client),
  ]);
  const total = exact(all);
  const pending = exact(pendingCount);
  const approved = exact(approvedCount);
  const recent = exact(current) + legacy.filter(({ date }) => date >= since).length;
  const previous =
    exact(prior) + legacy.filter(({ date }) => date >= previousSince && date < since).length;
  if (recent + previous > total || pending + approved > total)
    throw new Error('Inconsistent application counts');
  return { total, pending, approved, recent, previous };
}

export async function readApplicationStatuses(start?: Date, end?: Date) {
  const options = { prefix, field, label: 'unknown' } as const;
  if (!start && !end) return groupedCounts(options);

  // The legacy service accepts both endpoints, including a date-only end
  // at midnight. The next millisecond is the exclusive upper bound.
  const before = end && new Date(end.getTime() + 1);
  const extra: CountedGroup[] = [];
  for (const { key, type, date } of await irregularDates()) {
    if ((!start || date >= start) && (!end || date <= end)) extra.push({ key, type, count: 1 });
  }
  return groupedCounts({ ...options, filter: dates.within(start, before) }, extra);
}

type ApplicationRow = Record<string, unknown> & { id: string };

/** The answers of an application, as columns named like the answers. */
const answered = (names: readonly string[]) => names.map((name) => `application_data->${name}`);

/**
 * The applications that the Applications page lists: those of a client. An
 * older form kept each of its pages under the application's own key, and
 * closing an account sets its application aside.
 */
async function* listedApplications(columns: readonly string[]): AsyncGenerator<ApplicationRow> {
  for await (const row of exportRows(prefix, ['user_id', 'deprecated', ...columns])) {
    const id = row.key.slice(prefix.length);
    if (row.user_id && row.deprecated !== true && !id.includes(':')) yield { ...row, id };
  }
}

/** Every application that is in the lists, with what the pipeline says of it. */
export function applicationExportRows() {
  return listedApplications([
    'status',
    'created_at',
    'submitted_at',
    'updated_at',
    ...answered([
      'firstName',
      'lastName',
      'emailAddress',
      'cellphoneNumber',
      'accountReasons',
      'otherReason',
      'urgency',
    ]),
  ]);
}

/**
 * Some answers of the latest application that each client sent in, by client.
 * What stands on a form that nobody has sent in yet is no answer.
 */
export async function answersSentIn(names: readonly string[]) {
  const latest = new Map<string, ApplicationRow>();
  const columns = ['created_at', 'submitted_at', ...answered(names)];
  for await (const row of listedApplications(columns)) {
    if (!row.submitted_at) continue;
    const client = String(row.user_id);
    const before = latest.get(client);
    if (!before || String(row.created_at) > String(before.created_at)) latest.set(client, row);
  }
  return latest;
}
