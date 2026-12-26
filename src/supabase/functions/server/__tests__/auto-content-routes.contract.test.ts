import type { Context, Next } from 'hono';
import { beforeEach, expect, it, vi } from 'vitest';
import { request } from './helpers/contract-harness.ts';
import app from '../auto-content-routes.ts';

const { cron, budget, service } = vi.hoisted(() => ({
  cron: vi.fn(),
  budget: vi.fn(),
  service: {
    processDuePipelines: vi.fn(),
    triggerPipeline: vi.fn(),
    triggerSource: vi.fn(),
    triggerAll: vi.fn(),
    getRunHistory: vi.fn(),
    discoverFeeds: vi.fn(),
  },
}));

vi.mock('../cron-auth.ts', () => ({ isAuthorizedCronRequest: cron }));
vi.mock('../auto-content-service.ts', () => ({ AutoContentService: service }));
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'ADMIN_REQUIRED',
  ),
}));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit:
    ({ surface }: { surface: string }) =>
    (c: Context, next: Next) =>
      budget(surface) ? next() : c.json({ error: 'Usage limit reached' }, 429),
}));

beforeEach(() => {
  vi.resetAllMocks();
  cron.mockResolvedValue(false);
  budget.mockReturnValue(true);
});

const post = (path: string, auth = true) => request(app, path, { method: 'POST', auth });

it('accepts the scheduler only for POST process-due and still applies the usage limit', async () => {
  expect((await post('/process-due', false)).status).toBe(401);
  expect((await request(app, '/process-due', { method: 'POST', as: 'client' })).status).toBe(403);
  cron.mockResolvedValue(true);
  expect((await post('/trigger-all', false)).status).toBe(401);
  expect((await request(app, '/process-due', { auth: false })).status).toBe(401);
  expect(budget).not.toHaveBeenCalled();
  budget.mockReturnValueOnce(false);
  expect((await post('/process-due', false)).status).toBe(429);
  expect(budget).toHaveBeenCalledWith('auto-content');
  expect(service.processDuePipelines).not.toHaveBeenCalled();
  service.processDuePipelines.mockResolvedValue({ processed: 2 });
  expect(await (await post('/process-due', false)).json()).toEqual({
    success: true,
    data: { processed: 2 },
  });
  expect(service.processDuePipelines).toHaveBeenCalledOnce();
});

it.each([
  ['/process-due', service.processDuePipelines, 'Process-due failed'],
  ['/trigger-all', service.triggerAll, 'Trigger-all failed'],
  ['/trigger/news_commentary', service.triggerPipeline, 'Pipeline trigger failed'],
  ['/trigger-source/rss', service.triggerSource, 'Source trigger failed'],
] as const)('reports failed admin runs on %s', async (path, run, fallback) => {
  run.mockRejectedValueOnce(new Error('Service busy')).mockRejectedValueOnce(null);
  for (const error of ['Service busy', fallback]) {
    const response = await post(path);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ success: false, error });
  }
});

it('distinguishes a missing feed from a failed run', async () => {
  service.triggerSource.mockRejectedValue(new Error('Source not found'));
  expect((await post('/trigger-source/missing')).status).toBe(404);
  expect(service.triggerSource).toHaveBeenCalledWith('missing');
});

it('rejects unknown pipelines and passes the requested or default history limit', async () => {
  expect((await post('/trigger/unknown')).status).toBe(400);
  expect((await request(app, '/history/unknown')).status).toBe(400);
  expect(service.triggerPipeline).not.toHaveBeenCalled();
  expect(service.getRunHistory).not.toHaveBeenCalled();
  service.getRunHistory.mockResolvedValue([]);
  for (const [query, limit] of [
    ['', 20],
    ['?limit=5', 5],
  ] as const) {
    expect((await request(app, '/history/calendar_content' + query)).status).toBe(200);
    expect(service.getRunHistory).toHaveBeenLastCalledWith('calendar_content', limit);
  }
});

it('validates the feed URL before starting discovery', async () => {
  const discover = (url: unknown) =>
    request(app, '/sources/discover-feeds', { method: 'POST', body: { url } });
  for (const value of ['', 42, 'missing protocol'])
    expect((await discover(value)).status).toBe(400);
  expect(service.discoverFeeds).not.toHaveBeenCalled();
  const url = 'https://example.test';
  service.discoverFeeds.mockResolvedValue(['/rss']);
  expect(await (await discover(url)).json()).toEqual({ success: true, data: ['/rss'] });
  expect(service.discoverFeeds).toHaveBeenCalledWith(url);
});
