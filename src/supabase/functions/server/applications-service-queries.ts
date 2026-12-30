/**
 * Application listing, detail lookup, and statistics.
 * One slice of the admin applications service — the AdminApplicationsService
 * facade in applications-service.ts binds these as its static methods.
 */
import * as kv from './kv_store.tsx';
import { isWaiting } from './tasks-types.ts';
import type {
  ApplicationStats,
  ApplicationListResponse,
  ApplicationDetailResponse,
  EnrichedApplication,
  DetailedApplication,
} from './types.ts';
import { ERROR_MESSAGES } from './constants.ts';

import { createModuleLogger } from './stderr-logger.ts';
import { countInPeriod, periodWindow, type DashboardPeriod } from './dashboard-period.ts';
import type { KvApplication, KvTask } from './applications-types.ts';
import {
  isRootApplicationRecord,
  excludeApplicationsForDeletedClients,
  createServiceClient,
  isValidUUID,
} from './applications-service-helpers.ts';

const log = createModuleLogger('admin-applications-service');

/** What the list and the page of one application both show of the record itself. */
const recordFields = (app: KvApplication) => ({
  id: app.id,
  user_id: app.user_id,
  status: app.status,
  created_at: app.created_at,
  updated_at: app.updated_at,
  submitted_at: app.submitted_at || null,
  reviewed_at: app.reviewed_at || null,
  reviewed_by: app.reviewed_by || null,
  review_notes: app.review_notes || null,
  application_number: app.application_number || null,
  origin: app.origin || null,
  onboarded_by: app.onboarded_by || null,
  application_data: app.application_data || {},
});

/**
 * Get all applications with filtering and sorting
 */
export async function getApplications(
  status?: string,
  sortBy: string = 'created_at',
  sortOrder: string = 'desc',
): Promise<ApplicationListResponse> {
  const allApplications = await kv.getByPrefix('application:');

  if (!allApplications || allApplications.length === 0) {
    return { applications: [], total: 0 };
  }

  // Filter deprecated, root documents only (same as getStats — excludes step KV rows)
  let applications = allApplications
    .filter((app: KvApplication) => app.deprecated !== true)
    .filter(isRootApplicationRecord);

  applications = await excludeApplicationsForDeletedClients(applications, true);

  // Filter by status
  if (status) {
    applications = applications.filter((app: KvApplication) => app.status === status);
  }

  // Sort
  applications.sort((a: KvApplication, b: KvApplication) => {
    let aVal, bVal;
    switch (sortBy) {
      case 'created_at':
        aVal = new Date(a.created_at || 0).getTime();
        bVal = new Date(b.created_at || 0).getTime();
        break;
      case 'updated_at':
        aVal = new Date(a.updated_at || 0).getTime();
        bVal = new Date(b.updated_at || 0).getTime();
        break;
      case 'status':
        aVal = a.status || '';
        bVal = b.status || '';
        break;
      default:
        aVal = new Date(a.created_at || 0).getTime();
        bVal = new Date(b.created_at || 0).getTime();
    }
    return sortOrder === 'asc' ? (aVal > bVal ? 1 : -1) : aVal < bVal ? 1 : -1;
  });

  const supabase = createServiceClient();

  // Enrich with user data
  const enrichedApplications = await Promise.all(
    applications.map(async (app: KvApplication) => {
      const baseFields = recordFields(app);

      try {
        const pi = app.application_data?.personalInfo as Record<string, unknown> | undefined;
        const piName = `${String(pi?.firstName ?? '')} ${String(pi?.lastName ?? '')}`.trim();
        if (!app.user_id || !isValidUUID(app.user_id)) {
          return {
            ...baseFields,
            user_email: null,
            user_name: piName || 'Unknown',
          };
        }

        const { data, error: authError } = await supabase.auth.admin.getUserById(app.user_id);

        if (authError || !data?.user) {
          return {
            ...baseFields,
            user_email: null,
            user_name: piName || 'Unknown',
          };
        }

        const user = data.user;
        return {
          ...baseFields,
          user_email: user?.email || null,
          user_name: (user?.user_metadata?.name as string) || piName || null,
        };
      } catch (_error) {
        const pi = app.application_data?.personalInfo as Record<string, unknown> | undefined;
        const piName = `${String(pi?.firstName ?? '')} ${String(pi?.lastName ?? '')}`.trim();
        return {
          ...baseFields,
          user_email: null,
          user_name: piName || 'Unknown',
        };
      }
    }),
  );

  return {
    applications: enrichedApplications as unknown as EnrichedApplication[],
    total: enrichedApplications.length,
  };
}

/**
 * Get single application details
 */
export async function getApplicationById(
  applicationId: string,
): Promise<ApplicationDetailResponse> {
  const application = await kv.get(`application:${applicationId}`);

  if (!application) {
    throw new Error(ERROR_MESSAGES.APPLICATION.NOT_FOUND);
  }

  const supabase = createServiceClient();

  try {
    const {
      data: { user },
    } = await supabase.auth.admin.getUserById(application.user_id);

    const detailedApplication = {
      ...recordFields(application),
      user_email: user?.email || null,
      user_name: (() => {
        const pi = application.application_data?.personalInfo as
          Record<string, unknown> | undefined;
        const piName = `${String(pi?.firstName ?? '')} ${String(pi?.lastName ?? '')}`.trim();
        return (user?.user_metadata?.name as string) || piName || null;
      })(),
      user_metadata: user?.user_metadata || {},
    };

    return { application: detailedApplication as unknown as DetailedApplication };
  } catch (_error) {
    return {
      application: {
        ...application,
        user_email: null,
        user_name: null,
        user_metadata: {},
      } as unknown as DetailedApplication,
    };
  }
}

/**
 * Count clients the same way Client Management does, so the dashboard's
 * "Total Clients" KPI and the Clients module can never disagree.
 */
async function countEligibleClients(): Promise<number> {
  const { ClientsService } = await import('./client-management-service.ts');
  return (await new ClientsService().getAllClients()).length;
}

/** Root application documents, minus deprecated rows and deleted clients'. */
async function loadRootApplications(): Promise<KvApplication[]> {
  const raw = ((await kv.getByPrefix('application:')) || []) as KvApplication[];
  // Exclude deprecated applications and per-step KV rows (not root application documents)
  const roots = raw
    .filter((a: KvApplication) => a.deprecated !== true)
    .filter(isRootApplicationRecord);
  return await excludeApplicationsForDeletedClients(roots, false);
}

/** What a read brings, or null when it fails (and why, in the log). */
async function ifPossible<T>(what: string, read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    log.error(`getStats: the ${what} could not be read`, error);
    return null;
  }
}

/**
 * Get application statistics
 *
 * The reads are independent of one another, so they are issued together: this
 * is the most expensive route in the app, and the admin dashboard blocks its
 * first paint on it. The tasks and the clients are read "if possible": a read
 * that fails leaves its figure null, which the dashboard shows as a dash, and
 * the others stand. Never a 0 in its place, nor a count that was made another
 * way. Without the applications there is nothing to say, and the route fails.
 */
export async function getStats(period: DashboardPeriod = 'month'): Promise<ApplicationStats> {
  const [applications, tasks, clients] = await Promise.all([
    loadRootApplications(),
    ifPossible('tasks', kv.getByPrefix('task:') as Promise<KvTask[]>),
    ifPossible('clients', countEligibleClients()),
  ]);

  const draftCount = applications.filter((a) => a.status === 'draft').length;
  const inProgressCount = applications.filter((a) => a.status === 'in_progress').length;
  // incomplete = draft + in_progress (same as filtering for either status)
  const incompleteCount = draftCount + inProgressCount;

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

  // Calculate monthly stats
  const now = new Date();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  const newThisMonth = applications.filter((a: KvApplication) => {
    const d = new Date(a.created_at);
    return d >= startOfMonth;
  }).length;

  const newLastMonth = applications.filter((a: KvApplication) => {
    const d = new Date(a.created_at);
    return d >= startOfLastMonth && d < startOfMonth;
  }).length;

  // Tasks are stored in KV store (not a Postgres table)
  const countTasks = (wanted: (status?: string) => boolean) =>
    tasks && tasks.filter((task) => task && wanted(task.status)).length;

  const inPeriod = countInPeriod(
    applications.map((a) => a.created_at),
    periodWindow(period),
  );

  return {
    total: applications.length,
    submitted_for_review: applications.filter(
      (a) => a.status === 'submitted' || a.status === ('pending' as string),
    ).length,
    approved: applications.filter((a) => a.status === 'approved').length,
    declined: applications.filter((a) => a.status === 'declined').length,
    application_in_progress: inProgressCount,
    invited: applications.filter((a) => a.status === 'invited').length,
    draft: draftCount,
    incomplete: incompleteCount,
    no_application: 0,
    new_applications_7d: applications.filter(
      (a) => a.status === 'submitted' && a.created_at && new Date(a.created_at) >= sevenDaysAgo,
    ).length,
    new_this_month: newThisMonth,
    new_last_month: newLastMonth,
    period,
    new_in_period: inPeriod.current,
    new_previous_period: inPeriod.previous,
    new_tasks: countTasks((status) => status === 'new'),
    pending_tasks: countTasks(
      (status) => status === 'new' || status === 'in_progress' || isWaiting(status),
    ),
    active_users: clients,
    total_clients: clients,
  };
}
