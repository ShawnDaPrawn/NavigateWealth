/** Application statistics and the paginated pipeline export. */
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

// Keep each legacy container intact. An empty primary object suppresses its fallback.
export function applicationExportRows() {
  return exportRows(prefix, [
    'stepNumber',
    'deprecated',
    'submitted_at',
    'application_data->firstName as applicantFirst',
    'application_data->lastName as applicantLast',
    'application_data->emailAddress as applicantEmail',
    'application_data->cellphoneNumber as applicantCell',
    'application_data->email as formEmail',
    'application_data->phoneNumber as formPhone',
    'application_data->_applicationMeta as formMeta',
    'personalInformation',
    'personal',
    '_applicationMeta',
    'meta',
    'firstName',
    'lastName',
    'email',
    'phone',
    'status',
    'urgency',
    'created_at',
    'createdAt',
    'submittedAt',
    'updated_at',
    'updatedAt',
  ]);
}
