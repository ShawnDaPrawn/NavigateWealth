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
    seedAllConfigs: vi.fn(),
    getConfig: vi.fn(),
    updateConfig: vi.fn(),
    getCalendarEvents: vi.fn(),
    addCalendarEvent: vi.fn(),
    updateCalendarEvent: vi.fn(),
    deleteCalendarEvent: vi.fn(),
    getContentSources: vi.fn(),
    addContentSource: vi.fn(),
    updateContentSource: vi.fn(),
    deleteContentSource: vi.fn(),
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
  for (const value of ['', 42, 'missing protocol', 'http://169.254.169.254/latest/meta-data/'])
    expect((await discover(value)).status).toBe(400);
  expect(service.discoverFeeds).not.toHaveBeenCalled();
  const url = 'https://example.test';
  service.discoverFeeds.mockResolvedValue(['/rss']);
  expect(await (await discover(url)).json()).toEqual({ success: true, data: ['/rss'] });
  expect(service.discoverFeeds).toHaveBeenCalledWith(url);
});

const call = (method: string, path: string, body?: unknown, as = 'admin') =>
  request(app, path, { method, as, body });
const event = { name: 'Tax season', month: 7, day: 1, articleTopic: 'Filing a return' };
const source = {
  name: 'Example feed',
  url: 'https://example.com/rss',
  pipelines: ['news_commentary'],
};

it.each([
  ['GET', '/configs', service.seedAllConfigs, []],
  ['POST', '/configs/seed', service.seedAllConfigs, []],
  ['GET', '/configs/market_commentary', service.getConfig, ['market_commentary']],
  ['PUT', '/configs/market_commentary', service.updateConfig, ['market_commentary', event]],
  ['GET', '/calendar-events', service.getCalendarEvents, []],
  ['POST', '/calendar-events', service.addCalendarEvent, [event]],
  ['PUT', '/calendar-events/tax', service.updateCalendarEvent, ['tax', event]],
  ['GET', '/sources', service.getContentSources, []],
  ['PUT', '/sources/feed', service.updateContentSource, ['feed', event]],
] as const)('lets an admin %s %s, and nobody else', async (method, path, run, args) => {
  const body = method === 'PUT' || method === 'POST' ? event : undefined;
  expect((await call(method, path, body, 'client')).status).toBe(403);
  expect(run).not.toHaveBeenCalled();
  run.mockResolvedValue({ id: 'saved' });
  const response = await call(method, path, body);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ success: true, data: { id: 'saved' } });
  expect(run).toHaveBeenCalledExactlyOnceWith(...args);
});

it('adds a content source, and removes sources and calendar events', async () => {
  service.addContentSource.mockResolvedValue({ id: 'feed', ...source });
  expect(await (await call('POST', '/sources', source)).json()).toMatchObject({ data: source });
  service.deleteContentSource.mockResolvedValue(true);
  service.deleteCalendarEvent.mockResolvedValue(true);
  for (const path of ['/sources/feed', '/calendar-events/tax']) {
    expect(await (await call('DELETE', path)).json()).toEqual({ success: true });
  }
  expect(service.deleteContentSource).toHaveBeenCalledExactlyOnceWith('feed');
  expect(service.deleteCalendarEvent).toHaveBeenCalledExactlyOnceWith('tax');
});

it.each([
  ['GET', '/configs/podcasts'],
  ['PUT', '/configs/podcasts'],
  ['POST', '/trigger/podcasts'],
  ['GET', '/history/podcasts'],
])('says there is no such pipeline on %s %s', async (method, path) => {
  const response = await call(method, path, method === 'GET' ? undefined : {});
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain('podcasts');
});

it.each([
  ['POST', '/calendar-events', { ...event, articleTopic: '' }, service.addCalendarEvent],
  ['POST', '/calendar-events', { ...event, month: undefined }, service.addCalendarEvent],
  ['POST', '/sources', { ...source, pipelines: [] }, service.addContentSource],
  ['POST', '/sources', { ...source, url: undefined }, service.addContentSource],
] as const)('does not save an incomplete entry on %s %s', async (method, path, body, save) => {
  const response = await call(method, path, body);
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain('required');
  expect(save).not.toHaveBeenCalled();
});

it.each([
  ['GET', '/configs/market_commentary', service.getConfig, null],
  ['PUT', '/calendar-events/gone', service.updateCalendarEvent, null],
  ['DELETE', '/calendar-events/gone', service.deleteCalendarEvent, false],
  ['PUT', '/sources/gone', service.updateContentSource, null],
  ['DELETE', '/sources/gone', service.deleteContentSource, false],
] as const)('answers 404 rather than success on %s %s', async (method, path, run, nothing) => {
  run.mockResolvedValue(nothing as never);
  const response = await call(method, path, method === 'PUT' ? event : undefined);
  expect(response.status).toBe(404);
  expect(await response.json()).toMatchObject({ success: false });
});

it.each([
  ['GET', '/configs', service.seedAllConfigs],
  ['POST', '/configs/seed', service.seedAllConfigs],
  ['GET', '/configs/market_commentary', service.getConfig],
  ['PUT', '/configs/market_commentary', service.updateConfig],
  ['GET', '/history/market_commentary', service.getRunHistory],
  ['GET', '/calendar-events', service.getCalendarEvents],
  ['POST', '/calendar-events', service.addCalendarEvent],
  ['PUT', '/calendar-events/tax', service.updateCalendarEvent],
  ['DELETE', '/calendar-events/tax', service.deleteCalendarEvent],
  ['GET', '/sources', service.getContentSources],
  ['POST', '/sources', service.addContentSource],
  ['PUT', '/sources/feed', service.updateContentSource],
  ['DELETE', '/sources/feed', service.deleteContentSource],
] as const)('reports a store failure on %s %s, not an empty answer', async (method, path, run) => {
  run.mockRejectedValue(new Error('store offline'));
  const body = method === 'POST' || method === 'PUT' ? { ...event, ...source } : undefined;
  const response = await call(method, path, body);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({
    success: false,
    error: expect.stringMatching(/^Failed/),
  });
});
