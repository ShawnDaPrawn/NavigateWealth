import { api, type APIRequestOptions } from '../../../../utils/api/client';
import { logger } from '../../../../utils/logger';
import { getErrorMessage } from '../../../../utils/errorUtils';
import { ENDPOINTS } from './constants';
import type {
  DashboardPeriod,
  DashboardStats,
  DashboardMetrics,
  TaskDueToday,
  LastCleanupRun,
  CleanupRunResult,
  AdminAuditEntry,
  AuditActor,
  AuditLogFilters,
  AuditLogPage,
} from './types';

/**
 * Request options the three dashboard fetchers forward untouched.
 *
 * The only caller that passes anything is `prefetchDashboardData`, which
 * supplies the access token straight off the auth event so the prefetch makes
 * no auth call of its own — see `accessToken` on APIRequestOptions.
 */
export type DashboardFetchOptions = Pick<APIRequestOptions, 'accessToken'>;

export const dashboardStatsApi = {
  async getStats(
    options?: DashboardFetchOptions,
    period: DashboardPeriod = 'month',
  ): Promise<DashboardStats> {
    try {
      const url =
        period === 'month' ? ENDPOINTS.ADMIN_STATS : `${ENDPOINTS.ADMIN_STATS}?period=${period}`;
      const response = await api.get<{ stats: DashboardStats }>(url, options);
      return response.stats;
    } catch (error) {
      const message = getErrorMessage(error);
      // For auth errors, return empty stats silently
      if (
        message.includes('Unauthorized') ||
        message.includes('Forbidden') ||
        message.includes('401')
      ) {
        logger.warn('Dashboard stats unauthorized - returning empty stats', { error });
        return {
          total_clients: 0,
          pending_applications: 0,
          pending_tasks: 0,
          new_this_month: 0,
          new_last_month: 0,
          total_completed: 0,
          avg_completion_time: 0,
        };
      }
      // For server errors (500, 502, 503, 504) or Cloudflare errors, return
      // empty stats gracefully instead of crashing the dashboard
      const statusCode = (error as Record<string, unknown>)?.statusCode;
      if (
        (typeof statusCode === 'number' && statusCode >= 500) ||
        message.includes('Internal server error') ||
        message.includes('cloudflare')
      ) {
        logger.warn('Dashboard stats server error - returning empty stats', { error: message });
        return {
          total_clients: 0,
          pending_applications: 0,
          pending_tasks: 0,
          new_this_month: 0,
          new_last_month: 0,
          total_completed: 0,
          avg_completion_time: 0,
        };
      }
      logger.error('Failed to fetch dashboard stats', error);
      throw error;
    }
  },

  async getClientCount(): Promise<number> {
    try {
      const stats = await this.getStats();
      return stats.total_clients;
    } catch (error) {
      logger.error('Failed to fetch client count', error);
      return 0;
    }
  },

  async getPendingApplicationsCount(): Promise<number> {
    try {
      const stats = await this.getStats();
      return stats.pending_applications;
    } catch (error) {
      logger.error('Failed to fetch pending applications count', error);
      return 0;
    }
  },

  async getPendingTasksCount(): Promise<number> {
    try {
      const stats = await this.getStats();
      return stats.pending_tasks;
    } catch (error) {
      logger.error('Failed to fetch pending tasks count', error);
      return 0;
    }
  },
};

export const dashboardMetricsApi = {
  async getMetrics(
    options?: DashboardFetchOptions,
    period: DashboardPeriod = 'month',
  ): Promise<DashboardMetrics> {
    try {
      const response = await api.get<{
        activePolicies: number;
        newPoliciesCount: number;
        publishedFnas: number;
      }>(
        period === 'month'
          ? ENDPOINTS.DASHBOARD_STATS
          : `${ENDPOINTS.DASHBOARD_STATS}?period=${period}`,
        options,
      );

      return {
        activePolicies: response.activePolicies || 0,
        newPoliciesCount: response.newPoliciesCount || 0,
        completedFNAs: response.publishedFnas || 0,
        pendingFNAs: 0,
      };
    } catch (error) {
      logger.error('Failed to fetch dashboard metrics', error);
      return {
        activePolicies: 0,
        newPoliciesCount: 0,
        completedFNAs: 0,
        pendingFNAs: 0,
      };
    }
  },

  async getActivePoliciesCount(): Promise<number> {
    try {
      const metrics = await this.getMetrics();
      return metrics.activePolicies;
    } catch (error) {
      logger.error('Failed to fetch active policies count', error);
      return 0;
    }
  },

  async getNewPoliciesCount(): Promise<number> {
    try {
      const metrics = await this.getMetrics();
      return metrics.newPoliciesCount;
    } catch (error) {
      logger.error('Failed to fetch new policies count', error);
      return 0;
    }
  },

  async getCompletedFNAsCount(): Promise<number> {
    try {
      const metrics = await this.getMetrics();
      return metrics.completedFNAs;
    } catch (error) {
      logger.error('Failed to fetch completed FNAs count', error);
      return 0;
    }
  },
};

export const tasksApi = {
  async getDueToday(options?: DashboardFetchOptions): Promise<TaskDueToday[]> {
    try {
      const response = await api.get<{ success: boolean; data: TaskDueToday[] }>(
        ENDPOINTS.TASKS_DUE_TODAY,
        options,
      );
      if (response.success === false) throw new Error('Task list unavailable');
      return response.data || [];
    } catch (error) {
      // Rethrown so the Due today card can say so and offer Try again,
      // rather than claiming there is nothing due.
      logger.error('Failed to fetch tasks due today', error);
      throw error;
    }
  },

  async getByDate(date: Date): Promise<TaskDueToday[]> {
    try {
      if (!Number.isFinite(date.getTime())) throw new RangeError('Invalid task date');
      // A date selected at local midnight can be the previous day in UTC.
      const dateStr = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-');
      const response = await api.get<{ success: boolean; data: TaskDueToday[] }>(
        `${ENDPOINTS.TASKS_BY_DATE}?start=${dateStr}&end=${dateStr}`,
      );
      if (response.success === false) throw new Error('Task list unavailable');
      return response.data || [];
    } catch (error) {
      logger.error('Failed to fetch tasks by date', error, { date });
      throw error;
    }
  },

  async getDueTodayCount(): Promise<number> {
    try {
      const tasks = await this.getDueToday();
      return tasks.length;
    } catch (error) {
      logger.error('Failed to fetch tasks due today count', error);
      return 0;
    }
  },

  async getHighPriorityDueToday(): Promise<TaskDueToday[]> {
    try {
      const tasks = await this.getDueToday();
      return tasks.filter((task) => task.priority === 'high' || task.priority === 'critical');
    } catch (error) {
      logger.error('Failed to fetch high priority tasks', error);
      return [];
    }
  },
};

/**
 * The dashboard's three data sources — one request each, no aggregate fetcher.
 *
 * There is deliberately no `activity` member: System Activity is a projection
 * of stats + metrics, derived client-side by `buildSystemActivity` in
 * `utils.ts`. It used to be a fourth fetcher that re-requested both of the
 * endpoints below, which is how one dashboard load came to hit the app's most
 * expensive route twice.
 */
/** Task totals for the Tasks figure (open and completed). */
export const taskStatsApi = {
  async getStats(): Promise<{ open: number; completed: number }> {
    const response = await api.get<{
      new?: number;
      in_progress?: number;
      completed?: number;
    }>(ENDPOINTS.TASK_STATS);
    return {
      open: (response.new ?? 0) + (response.in_progress ?? 0),
      completed: response.completed ?? 0,
    };
  },
};

export const dashboardApi = {
  stats: dashboardStatsApi,
  metrics: dashboardMetricsApi,
  tasks: tasksApi,
};

export const systemHealthApi = {
  async getLastCleanupRun(): Promise<LastCleanupRun | null> {
    try {
      const response = await api.get<{ success: boolean; lastRun: LastCleanupRun | null }>(
        ENDPOINTS.KV_CLEANUP_STATUS,
      );
      return response.lastRun ?? null;
    } catch (error) {
      logger.error('Failed to fetch last cleanup run status', error);
      return null;
    }
  },

  /**
   * Trigger a KV cleanup run.
   * Defaults to dry-run (dryRun: true) — caller must explicitly set false for live.
   */
  async runCleanup(
    options: { dryRun?: boolean; retentionDays?: number } = {},
  ): Promise<CleanupRunResult | null> {
    try {
      const response = await api.post<CleanupRunResult & { success: boolean }>(
        ENDPOINTS.KV_CLEANUP_RUN,
        {
          dryRun: options.dryRun ?? true,
          retentionDays: options.retentionDays ?? 90,
        },
      );
      return response;
    } catch (error) {
      logger.error('Failed to trigger KV cleanup', error);
      return null;
    }
  },
};

/** The most entries one request returns; the server caps a page at this. */
export const AUDIT_EXPORT_PAGE_SIZE = 500;
/** The most entries one export holds. Past this the export says it was cut short. */
export const AUDIT_EXPORT_MAX_ENTRIES = 10_000;

function auditLogUrl(filters: AuditLogFilters): string {
  const params = new URLSearchParams();
  if (filters.search?.trim()) params.set('search', filters.search.trim());
  if (filters.category) params.set('category', filters.category);
  if (filters.severity) params.set('severity', filters.severity);
  if (filters.actor) params.set('actor', filters.actor);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.offset) params.set('offset', String(filters.offset));
  const qs = params.toString();
  return `${ENDPOINTS.ADMIN_AUDIT_LOG}${qs ? `?${qs}` : ''}`;
}

export const adminAuditApi = {
  /**
   * One page of the audit trail, newest first, with the total that matches.
   * Rethrows, so the audit trail can show an error with Try again rather than
   * an empty log that looks like nothing happened.
   */
  async getPage(filters: AuditLogFilters = {}): Promise<AuditLogPage> {
    try {
      const response = await api.get<{
        success: boolean;
        entries?: AdminAuditEntry[];
        total?: number;
      }>(auditLogUrl(filters));
      const entries = response.entries ?? [];
      return { entries, total: response.total ?? entries.length };
    } catch (error) {
      logger.error('Failed to fetch admin audit log', error);
      throw error;
    }
  },

  /**
   * Everyone with entries on the audit trail. An empty list on failure: the
   * person filter is then simply not offered, and the log itself still loads.
   */
  async getActors(): Promise<AuditActor[]> {
    try {
      const response = await api.get<{ success: boolean; actors?: AuditActor[] }>(
        ENDPOINTS.ADMIN_AUDIT_ACTORS,
      );
      return response.actors ?? [];
    } catch (error) {
      logger.error('Failed to fetch audit trail actors', error);
      return [];
    }
  },

  /**
   * Every entry that matches, for the export, read a page at a time.
   * `truncated` is true when more than `maxEntries` match.
   *
   * The pages are newest first by offset, so an entry written while the export
   * runs would push the rest down and repeat one on the next page. The export
   * therefore stops at the moment it started (`now`), and an entry is never
   * taken twice.
   */
  async getAll(
    filters: Omit<AuditLogFilters, 'limit' | 'offset'> = {},
    maxEntries: number = AUDIT_EXPORT_MAX_ENTRIES,
    now: Date = new Date(),
  ): Promise<AuditLogPage & { truncated: boolean }> {
    const startedAt = now.toISOString();
    const to = filters.to && filters.to < startedAt ? filters.to : startedAt;
    const entries: AdminAuditEntry[] = [];
    const seen = new Set<string>();
    let read = 0;
    let total = 0;
    while (read < maxEntries) {
      const page = await adminAuditApi.getPage({
        ...filters,
        to,
        limit: Math.min(AUDIT_EXPORT_PAGE_SIZE, maxEntries - read),
        offset: read,
      });
      total = page.total;
      read += page.entries.length;
      for (const entry of page.entries) {
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        entries.push(entry);
      }
      if (page.entries.length === 0 || read >= total) break;
    }
    return { entries, total, truncated: total > read };
  },
};

export default dashboardApi;
