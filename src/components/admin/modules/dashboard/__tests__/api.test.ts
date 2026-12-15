import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  dashboardStatsApi,
  dashboardMetricsApi,
  tasksApi,
  dashboardApi,
  systemHealthApi,
  adminAuditApi,
} from '../api';

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();

vi.mock('../../../../../utils/api/client', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
  },
}));

vi.mock('../../../../../utils/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../../../../../utils/errorUtils', () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : 'Unknown error'),
}));

const MOCK_STATS = {
  total_clients: 42,
  pending_applications: 5,
  pending_tasks: 8,
  new_this_month: 10,
  new_last_month: 6,
  total_completed: 30,
  avg_completion_time: 3.5,
};

const MOCK_METRICS = {
  activePolicies: 100,
  newPoliciesCount: 12,
  publishedFnas: 20,
};

const MOCK_TASK = {
  id: 'task-001',
  title: 'Review plan',
  priority: 'high',
  due_date: new Date().toISOString(),
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('dashboardStatsApi.getStats', () => {
  it('returns stats from API', async () => {
    mockApiGet.mockResolvedValue({ stats: MOCK_STATS });
    const result = await dashboardStatsApi.getStats();
    expect(result.total_clients).toBe(42);
  });

  it('returns empty stats on unauthorized error', async () => {
    mockApiGet.mockRejectedValue(Object.assign(new Error('Unauthorized'), { statusCode: 401 }));
    const result = await dashboardStatsApi.getStats();
    expect(result.total_clients).toBe(0);
    expect(result.pending_applications).toBe(0);
  });

  it('returns empty stats on server error (500)', async () => {
    mockApiGet.mockRejectedValue(
      Object.assign(new Error('Internal server error'), { statusCode: 500 }),
    );
    const result = await dashboardStatsApi.getStats();
    expect(result.total_clients).toBe(0);
  });

  it('throws on unexpected errors', async () => {
    mockApiGet.mockRejectedValue(Object.assign(new Error('Unexpected'), { statusCode: 400 }));
    await expect(dashboardStatsApi.getStats()).rejects.toThrow('Unexpected');
  });
});

describe('dashboardStatsApi.getClientCount', () => {
  it('returns total_clients from stats', async () => {
    mockApiGet.mockResolvedValue({ stats: MOCK_STATS });
    const count = await dashboardStatsApi.getClientCount();
    expect(count).toBe(42);
  });

  it('returns 0 on failure', async () => {
    mockApiGet.mockRejectedValue(new Error('Network fail'));
    const count = await dashboardStatsApi.getClientCount();
    expect(count).toBe(0);
  });
});

describe('dashboardStatsApi.getPendingApplicationsCount', () => {
  it('returns pending_applications count', async () => {
    mockApiGet.mockResolvedValue({ stats: MOCK_STATS });
    const count = await dashboardStatsApi.getPendingApplicationsCount();
    expect(count).toBe(5);
  });
});

describe('dashboardStatsApi.getPendingTasksCount', () => {
  it('returns pending_tasks count', async () => {
    mockApiGet.mockResolvedValue({ stats: MOCK_STATS });
    const count = await dashboardStatsApi.getPendingTasksCount();
    expect(count).toBe(8);
  });
});

describe('dashboardMetricsApi.getMetrics', () => {
  it('returns metrics from API', async () => {
    mockApiGet.mockResolvedValue(MOCK_METRICS);
    const metrics = await dashboardMetricsApi.getMetrics();
    expect(metrics.activePolicies).toBe(100);
    expect(metrics.newPoliciesCount).toBe(12);
    expect(metrics.completedFNAs).toBe(20);
  });

  it('returns zero metrics on failure', async () => {
    mockApiGet.mockRejectedValue(new Error('Network fail'));
    const metrics = await dashboardMetricsApi.getMetrics();
    expect(metrics.activePolicies).toBe(0);
    expect(metrics.completedFNAs).toBe(0);
  });
});

describe('dashboardMetricsApi.getActivePoliciesCount', () => {
  it('returns activePolicies from metrics', async () => {
    mockApiGet.mockResolvedValue(MOCK_METRICS);
    const count = await dashboardMetricsApi.getActivePoliciesCount();
    expect(count).toBe(100);
  });
});

describe('dashboardMetricsApi.getNewPoliciesCount', () => {
  it('returns newPoliciesCount from metrics', async () => {
    mockApiGet.mockResolvedValue(MOCK_METRICS);
    const count = await dashboardMetricsApi.getNewPoliciesCount();
    expect(count).toBe(12);
  });
});

describe('dashboardMetricsApi.getCompletedFNAsCount', () => {
  it('returns completedFNAs from metrics', async () => {
    mockApiGet.mockResolvedValue(MOCK_METRICS);
    const count = await dashboardMetricsApi.getCompletedFNAsCount();
    expect(count).toBe(20);
  });
});

describe('tasksApi.getDueToday', () => {
  it('returns tasks from API', async () => {
    mockApiGet.mockResolvedValue({ success: true, data: [MOCK_TASK] });
    const tasks = await tasksApi.getDueToday();
    expect(tasks.length).toBe(1);
    expect(tasks[0].id).toBe('task-001');
  });

  it('returns empty array when data is absent', async () => {
    mockApiGet.mockResolvedValue({ success: true });
    const tasks = await tasksApi.getDueToday();
    expect(tasks).toEqual([]);
  });

  it('throws on failure so the Due today card can offer Try again', async () => {
    mockApiGet.mockRejectedValue(new Error('Network fail'));
    await expect(tasksApi.getDueToday()).rejects.toThrow('Network fail');
  });
});

describe('tasksApi.getByDate', () => {
  it('rejects invalid dates before requesting tasks', async () => {
    mockApiGet.mockClear();
    await expect(tasksApi.getByDate(new Date(NaN))).rejects.toThrow('Invalid task date');
    expect(mockApiGet).not.toHaveBeenCalled();
  });

  it('rejects an unsuccessful response even if an older server returned HTTP 200', async () => {
    mockApiGet.mockResolvedValue({ success: false, data: [] });
    await expect(tasksApi.getDueToday()).rejects.toThrow();
    await expect(tasksApi.getByDate(new Date())).rejects.toThrow();
  });

  it('propagates a failed date lookup for retry', async () => {
    mockApiGet.mockRejectedValue(new Error('Offline'));
    await expect(tasksApi.getByDate(new Date())).rejects.toThrow('Offline');
  });

  it('returns tasks for a specific date', async () => {
    mockApiGet.mockResolvedValue({ success: true, data: [MOCK_TASK] });
    const tasks = await tasksApi.getByDate(new Date(2025, 0, 15));
    expect(tasks.length).toBe(1);
    expect(mockApiGet).toHaveBeenCalledWith('/tasks/by-date?start=2025-01-15&end=2025-01-15');
  });
});

describe('tasksApi.getDueTodayCount', () => {
  it('returns count of tasks due today', async () => {
    mockApiGet.mockResolvedValue({ success: true, data: [MOCK_TASK, MOCK_TASK] });
    const count = await tasksApi.getDueTodayCount();
    expect(count).toBe(2);
  });
});

describe('tasksApi.getHighPriorityDueToday', () => {
  it('returns only high/critical priority tasks', async () => {
    const lowTask = { ...MOCK_TASK, id: 't2', priority: 'low' };
    mockApiGet.mockResolvedValue({ success: true, data: [MOCK_TASK, lowTask] });
    const tasks = await tasksApi.getHighPriorityDueToday();
    expect(tasks.length).toBe(1);
    expect(tasks[0].priority).toBe('high');
  });
});

describe('dashboardApi', () => {
  it('exposes the three dashboard fetchers and no aggregate fetcher', () => {
    expect(dashboardApi.stats.getStats).toBe(dashboardStatsApi.getStats);
    expect(dashboardApi.metrics.getMetrics).toBe(dashboardMetricsApi.getMetrics);
    expect(dashboardApi.tasks.getDueToday).toBe(tasksApi.getDueToday);
  });

  // Regression guard for the duplicate-fetch bug: System Activity was a fourth
  // fetcher that re-requested /admin/stats and /integrations/dashboard-stats,
  // so one dashboard load hit each of them twice. The tiles are now derived
  // from the two queries the dashboard already runs (see buildSystemActivity).
  it('has no activity fetcher — System Activity is derived, not fetched', () => {
    expect('activity' in dashboardApi).toBe(false);
  });
});

describe('systemHealthApi.getLastCleanupRun', () => {
  it('returns lastRun from API response', async () => {
    const lastRun = { ranAt: '2025-01-01T00:00:00Z', deletedCount: 12, dryRun: false };
    mockApiGet.mockResolvedValue({ success: true, lastRun });
    const result = await systemHealthApi.getLastCleanupRun();
    expect(result).toEqual(lastRun);
    expect(mockApiGet).toHaveBeenCalledWith('/kv-cleanup/status');
  });

  it('returns null when lastRun is null in response', async () => {
    mockApiGet.mockResolvedValue({ success: true, lastRun: null });
    const result = await systemHealthApi.getLastCleanupRun();
    expect(result).toBeNull();
  });

  it('returns null on API failure', async () => {
    mockApiGet.mockRejectedValue(new Error('Network fail'));
    const result = await systemHealthApi.getLastCleanupRun();
    expect(result).toBeNull();
  });
});

describe('systemHealthApi.runCleanup', () => {
  it('posts to cleanup endpoint with default dryRun=true and retentionDays=90', async () => {
    const cleanupResult = { success: true, deletedCount: 5, dryRun: true };
    mockApiPost.mockResolvedValue(cleanupResult);
    const result = await systemHealthApi.runCleanup();
    expect(mockApiPost).toHaveBeenCalledWith('/kv-cleanup/run', {
      dryRun: true,
      retentionDays: 90,
    });
    expect(result).toEqual(cleanupResult);
  });

  it('posts with explicit dryRun=false and custom retentionDays', async () => {
    const cleanupResult = { success: true, deletedCount: 20, dryRun: false };
    mockApiPost.mockResolvedValue(cleanupResult);
    await systemHealthApi.runCleanup({ dryRun: false, retentionDays: 30 });
    expect(mockApiPost).toHaveBeenCalledWith('/kv-cleanup/run', {
      dryRun: false,
      retentionDays: 30,
    });
  });

  it('returns null on API failure', async () => {
    mockApiPost.mockRejectedValue(new Error('Server error'));
    const result = await systemHealthApi.runCleanup();
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// adminAuditApi
// ---------------------------------------------------------------------------

describe('adminAuditApi.getPage', () => {
  it('returns the entries and the total, with no filters in the address', async () => {
    const entries = [{ id: 'e1', action: 'login', category: 'security', severity: 'info' }];
    mockApiGet.mockResolvedValue({ success: true, entries, total: 1390 });
    const result = await adminAuditApi.getPage();
    expect(result).toEqual({ entries, total: 1390 });
    expect(mockApiGet).toHaveBeenCalledWith('/admin-audit/log');
  });

  it('sends every filter to the server', async () => {
    mockApiGet.mockResolvedValue({ success: true, entries: [], total: 0 });
    await adminAuditApi.getPage({
      search: '  consent  ',
      category: 'security',
      severity: 'warning',
      actor: 'user-1',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-12-01T00:00:00.000Z',
      limit: 50,
      offset: 100,
    });
    const url = new URL(`https://x${mockApiGet.mock.calls[0][0] as string}`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      search: 'consent',
      category: 'security',
      severity: 'warning',
      actor: 'user-1',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-12-01T00:00:00.000Z',
      limit: '50',
      offset: '100',
    });
  });

  it('falls back to the page length when the server sends no total', async () => {
    mockApiGet.mockResolvedValue({ success: true, entries: [{ id: 'a' }, { id: 'b' }] });
    expect((await adminAuditApi.getPage()).total).toBe(2);
    mockApiGet.mockResolvedValue({ success: true });
    expect(await adminAuditApi.getPage()).toEqual({ entries: [], total: 0 });
  });

  it('throws on API failure so the audit trail can offer Try again', async () => {
    mockApiGet.mockRejectedValue(new Error('Network fail'));
    await expect(adminAuditApi.getPage()).rejects.toThrow('Network fail');
  });
});

describe('adminAuditApi.getActors', () => {
  it('returns the people with entries', async () => {
    const actors = [{ actorId: 'u1', actorName: 'Thandi Mokoena', entries: 12 }];
    mockApiGet.mockResolvedValue({ success: true, actors });
    expect(await adminAuditApi.getActors()).toEqual(actors);
    expect(mockApiGet).toHaveBeenCalledWith('/admin-audit/actors');
  });

  it('returns no one on failure, so the log itself still loads', async () => {
    mockApiGet.mockRejectedValue(new Error('Network fail'));
    expect(await adminAuditApi.getActors()).toEqual([]);
  });
});

describe('adminAuditApi.getAll', () => {
  const page = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `e${from + i}` }));

  const NOW = new Date('2026-12-12T08:00:00.000Z');

  it('reads every matching entry a page at a time, up to the moment it started', async () => {
    mockApiGet
      .mockResolvedValueOnce({ entries: page(0, 500), total: 720 })
      .mockResolvedValueOnce({ entries: page(500, 220), total: 720 });
    const result = await adminAuditApi.getAll({ category: 'security' }, undefined, NOW);
    expect(result.entries).toHaveLength(720);
    expect(result.truncated).toBe(false);
    expect(mockApiGet.mock.calls.map((call) => call[0])).toEqual([
      '/admin-audit/log?category=security&to=2026-12-12T08%3A00%3A00.000Z&limit=500',
      '/admin-audit/log?category=security&to=2026-12-12T08%3A00%3A00.000Z&limit=500&offset=500',
    ]);
  });

  it('keeps an earlier end date the filters already set', async () => {
    mockApiGet.mockResolvedValue({ entries: page(0, 3), total: 3 });
    await adminAuditApi.getAll({ to: '2026-11-01T00:00:00.000Z' }, undefined, NOW);
    expect(mockApiGet.mock.calls[0][0]).toContain('to=2026-11-01T00%3A00%3A00.000Z');
    mockApiGet.mockClear();
    await adminAuditApi.getAll({ to: '2027-01-01T00:00:00.000Z' }, undefined, NOW);
    expect(mockApiGet.mock.calls[0][0]).toContain('to=2026-12-12T08%3A00%3A00.000Z');
  });

  it('never takes an entry twice when the log moved under it', async () => {
    // An entry stamped before the export started arrived after page one, so
    // page two starts with the last entry of page one again.
    mockApiGet
      .mockResolvedValueOnce({ entries: page(0, 500), total: 600 })
      .mockResolvedValueOnce({ entries: page(499, 101), total: 601 });
    const result = await adminAuditApi.getAll({}, undefined, NOW);
    expect(result.entries).toHaveLength(600);
    expect(new Set(result.entries.map((entry) => entry.id)).size).toBe(600);
    expect(result.truncated).toBe(false);
  });

  it('stops at the cap and says the export was cut short', async () => {
    mockApiGet.mockImplementation(async (url: string) => {
      const offset = Number(new URL(`https://x${url}`).searchParams.get('offset') ?? 0);
      const limit = Number(new URL(`https://x${url}`).searchParams.get('limit'));
      return { entries: page(offset, limit), total: 5000 };
    });
    const result = await adminAuditApi.getAll({}, 1200);
    expect(result.entries).toHaveLength(1200);
    expect(result.total).toBe(5000);
    expect(result.truncated).toBe(true);
  });

  it('stops when a page comes back empty', async () => {
    mockApiGet.mockResolvedValue({ entries: [], total: 40 });
    const result = await adminAuditApi.getAll();
    expect(result.entries).toEqual([]);
    expect(mockApiGet).toHaveBeenCalledTimes(1);
  });
});

describe('dashboard period', () => {
  it('asks the stats and metrics endpoints for the period (month needs no parameter)', async () => {
    mockApiGet.mockResolvedValue({ stats: {}, activePolicies: 0 });
    await dashboardStatsApi.getStats(undefined, '30d');
    expect(mockApiGet).toHaveBeenLastCalledWith('/admin/stats?period=30d', undefined);
    await dashboardStatsApi.getStats();
    expect(mockApiGet).toHaveBeenLastCalledWith('/admin/stats', undefined);
    await dashboardMetricsApi.getMetrics(undefined, 'year');
    expect(mockApiGet).toHaveBeenLastCalledWith(
      '/integrations/dashboard-stats?period=year',
      undefined,
    );
  });
});
