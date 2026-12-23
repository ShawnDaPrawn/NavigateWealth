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
import type { KvApplication, KvTask, KvRequest, KvEsignEnvelope } from './applications-types.ts';
import {
  isRootApplicationRecord,
  excludeApplicationsForDeletedClients,
  createServiceClient,
  isValidUUID,
} from './applications-service-helpers.ts';

const log = createModuleLogger('admin-applications-service');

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

  // The pending-review counter includes legacy pending records. Resolve
  // their status on read so both the table and the review page treat them alike.
  applications = applications.map((app: KvApplication) =>
    app.status === ('pending' as string) ? { ...app, status: 'submitted' as const } : app,
  );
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
      // Common fields included in all enrichment paths
      const baseFields = {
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
      };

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
  const stored = await kv.get(`application:${applicationId}`);
  const application = stored?.status === 'pending' ? { ...stored, status: 'submitted' } : stored;

  if (!application) {
    throw new Error(ERROR_MESSAGES.APPLICATION.NOT_FOUND);
  }

  const supabase = createServiceClient();

  try {
    const {
      data: { user },
    } = await supabase.auth.admin.getUserById(application.user_id);

    const detailedApplication = {
      id: application.id,
      user_id: application.user_id,
      status: application.status,
      created_at: application.created_at,
      updated_at: application.updated_at,
      reviewed_at: application.reviewed_at || null,
      reviewed_by: application.reviewed_by || null,
      review_notes: application.review_notes || null,
      application_data: application.application_data || {},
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

/**
 * Get application statistics
 *
 * Every read below is independent of every other, so they are issued together.
 * They used to run one after another — five round trips in series on the most
 * expensive route in the app, which the admin dashboard blocks its first paint
 * on. `allSettled` preserves the old per-read error isolation: a namespace
 * that fails degrades its own counts to zero and the endpoint still responds,
 * rather than one failure taking the whole payload down.
 */
export async function getStats(period: DashboardPeriod = 'month'): Promise<ApplicationStats> {
  const [applicationsRead, tasksRead, eligibleClientsRead, requestsRead, esignRead] =
    await Promise.allSettled([
      loadRootApplications(),
      kv.getByPrefix('task:') as Promise<KvTask[]>,
      countEligibleClients(),
      kv.getByPrefix('requests:request:') as Promise<KvRequest[]>,
      kv.getByPrefix('esign:envelope:') as Promise<KvEsignEnvelope[]>,
    ]);

  let applications: KvApplication[] = [];
  if (applicationsRead.status === 'fulfilled') {
    applications = applicationsRead.value;
  } else {
    // Safe defaults so the endpoint still responds.
    log.error('getStats: Failed to fetch applications from KV', applicationsRead.reason as Error);
  }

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
  const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);

  const newThisMonth = applications.filter((a: KvApplication) => {
    const d = new Date(a.created_at);
    return d >= startOfMonth;
  }).length;

  const newLastMonth = applications.filter((a: KvApplication) => {
    const d = new Date(a.created_at);
    return d >= startOfLastMonth && d <= endOfLastMonth;
  }).length;

  // Tasks are stored in KV store (not a Postgres table)
  const taskStats = { new_tasks: 0, pending_tasks: 0 };
  if (tasksRead.status === 'fulfilled') {
    const kvTasks = tasksRead.value;
    if (Array.isArray(kvTasks)) {
      taskStats.new_tasks = kvTasks.filter((t) => t && t.status === 'new').length;
      taskStats.pending_tasks = kvTasks.filter(
        (t) => t && (t.status === 'new' || t.status === 'in_progress' || isWaiting(t.status)),
      ).length;
    }
  } else {
    log.error('getStats: Failed to fetch task stats', tasksRead.reason as Error);
  }

  // Client count MUST match Client Management (same eligibility as ClientsService.getAllClients)
  let activeUsers: number;
  if (eligibleClientsRead.status === 'fulfilled') {
    activeUsers = eligibleClientsRead.value;
  } else {
    log.error(
      'getStats: ClientsService eligible count failed; falling back to application user IDs',
      eligibleClientsRead.reason as Error,
    );
    activeUsers = new Set(applications.map((a) => a.user_id).filter(Boolean)).size;
  }

  let pendingRequests = 0;
  let totalRequests = 0;
  if (requestsRead.status === 'fulfilled') {
    const requests = requestsRead.value;
    if (requests) {
      totalRequests = requests.length;
      pendingRequests = requests.filter(
        (r) =>
          r.status === 'New' ||
          r.status === 'In Compliance Review' ||
          r.status === 'In Lifecycle' ||
          r.status === 'In Sign-Off',
      ).length;
    }
  } else {
    log.error('getStats: Failed to fetch request stats', requestsRead.reason as Error);
  }

  let pendingEsignatures = 0;
  if (esignRead.status === 'fulfilled') {
    const esignItems = esignRead.value;
    pendingEsignatures = esignItems
      ? esignItems.filter(
          (item) =>
            item &&
            typeof item === 'object' &&
            !Array.isArray(item) &&
            item.status &&
            (item.status === 'sent' || item.status === 'in_progress'),
        ).length
      : 0;
  } else {
    log.error('getStats: Failed to fetch esign stats', esignRead.reason as Error);
  }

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
    new_tasks: taskStats.new_tasks,
    pending_tasks: taskStats.pending_tasks,
    pending_requests: pendingRequests,
    total_requests: totalRequests,
    pending_esignatures: pendingEsignatures,
    active_users: activeUsers,
    total_clients: activeUsers,
  };
}
