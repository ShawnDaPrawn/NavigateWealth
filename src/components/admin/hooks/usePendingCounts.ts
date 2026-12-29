import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '../../../utils/api';
import { getSession } from '../../../utils/auth';
import type { ApplicationStats } from '../modules/applications';
import type { AdminModule } from '../layout/types';
import { dashboardKeys, pendingCountsKeys } from '../../../utils/queryKeys';
import { getIncompleteCount } from '../modules/applications/shell';
import { dashboardApi } from '../modules/dashboard/shell';
import { useCurrentUserPermissions } from '../modules/personnel/shell';

// All admin modules — stable list used for initialisation
const ALL_MODULES: AdminModule[] = [
  'dashboard',
  'clients',
  'personnel',
  'advice-engine',
  'product-management',
  'resources',
  'publications',
  'compliance',
  'tasks',
  'notes',
  'applications',
  'submissions',
  'communication',
  'newsletter',
  'marketing',
  'reporting',
  'calendar',
  'esign',
  'issues',
  'ai-management',
];

/** A badge count. While it is `loading`, or once it has `failed`, the count is 0. */
// A type alias (not an interface) so it fits the sidebar's indexed PendingCounts.
export type PendingCount = {
  count: number;
  failed?: boolean;
  loading?: boolean;
};

/** Build a zeroed-out counts record — used as placeholder and fallback */
function buildEmptyCounts(count: PendingCount = { count: 0 }): Record<AdminModule, PendingCount> {
  const result = {} as Record<AdminModule, PendingCount>;
  for (const mod of ALL_MODULES) {
    result[mod] = { ...count };
  }
  return result;
}

const EMPTY_COUNTS = buildEmptyCounts();
/** Module-level stable placeholder so React Query never re-creates it */
const LOADING_COUNTS = buildEmptyCounts({ count: 0, loading: true });

function safeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Fetch every badge count at once.
 *
 * The four requests are independent, so they run in parallel: each costs a
 * full Edge Function round trip (~2 s from South Africa), and awaiting them one
 * after another kept the sidebar badges blank for ~8 s on every refresh.
 *
 * `/admin/stats` is shared with the dashboard's own stats query — same key,
 * same fetcher — so when both want it within `staleTime`, it is requested
 * once. It is the most expensive route in the function; it used to be fetched
 * twice a minute by every admin tab on the dashboard.
 *
 * Each count is best-effort: a failing endpoint leaves its badge at 0 without
 * affecting the others. The count of a module that the person cannot open is
 * not asked for: nobody sees it, and the server refused it every minute.
 */
async function fetchPendingCounts(
  queryClient: QueryClient,
  can: (module: AdminModule) => boolean,
): Promise<Record<AdminModule, PendingCount>> {
  const session = await getSession();
  if (!session?.access_token) {
    // Silently return empty counts if not authenticated
    return EMPTY_COUNTS;
  }

  const read = async <T>(module: AdminModule, path: string) =>
    can(module) ? api.get<T>(path) : undefined;

  const [statsResult, tasksResult, submissionsResult, issuesResult] = await Promise.allSettled([
    queryClient.fetchQuery({
      queryKey: dashboardKeys.stats(),
      queryFn: () => dashboardApi.stats.getStats(),
      staleTime: 30_000,
      retry: false,
    }),
    read<{ new?: number; in_progress?: number }>('tasks', '/tasks/stats'),
    read<{ count?: number }>('submissions', '/submissions/count/new'),
    read<{ snapshot?: { summary?: { open?: unknown } } }>('issues', '/quality-issues'),
  ]);

  // `/admin/stats` returns the full ApplicationStats; the dashboard's type
  // names only the fields the dashboard shows.
  const stats =
    statsResult.status === 'fulfilled'
      ? (statsResult.value as unknown as Partial<ApplicationStats>)
      : undefined;
  // Count "submitted_for_review" + incomplete (draft + in-progress signups)
  const applicationsPending =
    safeCount(stats?.submitted_for_review) + getIncompleteCount(stats as ApplicationStats);

  // Tasks count (New + In Progress) via the tasks/stats KV-backed endpoint
  const tasksPending =
    tasksResult.status === 'fulfilled'
      ? safeCount(tasksResult.value?.new) + safeCount(tasksResult.value?.in_progress)
      : 0;

  const submissionsNew =
    submissionsResult.status === 'fulfilled' ? safeCount(submissionsResult.value?.count) : 0;

  // Open issue count for the Issue Manager
  const issuesOpen =
    issuesResult.status === 'fulfilled'
      ? safeCount(issuesResult.value?.snapshot?.summary?.open)
      : 0;

  // Initialize all modules with 0 count
  const result = buildEmptyCounts();

  // Set actual counts for operations modules. `failed` marks a count whose
  // request failed, so a page can show "—" instead of a misleading 0.
  const failed = (r: PromiseSettledResult<unknown>) =>
    r.status === 'rejected' ? { failed: true } : {};
  result.applications = { count: applicationsPending, ...failed(statsResult) };
  result.tasks = { count: tasksPending, ...failed(tasksResult) };
  result.submissions = { count: submissionsNew, ...failed(submissionsResult) };
  result.calendar = { count: 0 }; // TODO: Implement calendar counting
  result.issues = { count: issuesOpen, ...failed(issuesResult) };

  return result;
}

// Hook for fetching pending counts with React Query
export function usePendingCounts(): Record<AdminModule, PendingCount> {
  const queryClient = useQueryClient();
  const { can, isLoading } = useCurrentUserPermissions();
  const { data } = useQuery({
    queryKey: pendingCountsKeys.all,
    queryFn: () => fetchPendingCounts(queryClient, can),
    enabled: !isLoading, // which counts to ask for depends on what the person may open
    refetchInterval: 60_000, // 60 seconds — badge counts don't need sub-minute freshness
    staleTime: 30_000, // 30 seconds
    gcTime: 5 * 60 * 1000, // 5 minutes — clean up when admin panel unmounts
    retry: 1,
    placeholderData: LOADING_COUNTS,
  });

  // Return empty counts on error
  return data || EMPTY_COUNTS;
}

// Alias for backward compatibility
export const usePendingCountsWithPriority = usePendingCounts;
