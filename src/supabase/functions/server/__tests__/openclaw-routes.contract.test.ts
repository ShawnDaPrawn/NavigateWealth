import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import {
  OPENCLAW_EVENT_HISTORY_KEY as history,
  OPENCLAW_EVENT_KEY_PREFIX as prefix,
} from '../openclaw-gateway.ts';
import * as kv from '../kv_store.tsx';
import app from '../openclaw-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin'], 'ADMIN_REQUIRED') };
});

const env = new Map<string, string>();
const secret = 'test-gateway';
const heartbeat = { capability: 'system.heartbeat' };
const post = (body: unknown, headers: Record<string, string> = { 'X-OpenClaw-Secret': secret }) =>
  app.request('/events', { method: 'POST', headers, body: JSON.stringify(body) });

beforeEach(() => {
  kvStore.clear();
  env.clear();
  env.set('NW_OPENCLAW_GATEWAY_SECRET', secret);
  vi.stubGlobal('Deno', { env });
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

it('rejects missing configuration and invalid credentials without recording anything', async () => {
  env.clear();
  expect(await (await app.request('/health')).json()).toMatchObject({
    configured: false,
    status: 'not_configured',
  });
  expect((await post(heartbeat)).status).toBe(503);
  env.set('OPENCLAW_GATEWAY_SECRET', secret);
  expect((await post(heartbeat, {})).status).toBe(401);
  expect((await post(heartbeat, { Authorization: 'Bearer invalid' })).status).toBe(401);
  expect(kvStore.size).toBe(0);
});

it.each(['/capabilities', '/events/latest'])('requires admin access for %s', async (path) => {
  expect((await request(app, path, { auth: false })).status).toBe(401);
  expect((await request(app, path, { as: 'client' })).status).toBe(403);
});

it('reports enabled capabilities consistently with intake and keeps the secret private', async () => {
  env.set('NW_OPENCLAW_ALLOWED_CAPABILITIES', 'system.heartbeat,unknown,system.heartbeat');
  const health = await (await app.request('/health')).json();
  expect(health).toMatchObject({ status: 'ready', allowedCapabilities: ['system.heartbeat'] });
  expect(JSON.stringify(health)).not.toContain(secret);
  const { capabilities } = await (await request(app, '/capabilities')).json();
  expect(capabilities.filter((c: { enabled: boolean }) => c.enabled)).toEqual([
    expect.objectContaining({ id: 'system.heartbeat' }),
  ]);
  for (const body of [
    null,
    [],
    false,
    { capability: 'unknown' },
    { capability: 'message.intake' },
  ]) {
    expect((await post(body)).status).toBe(400);
  }
  expect(kvStore.size).toBe(0);
});

it('keeps the sanitised message out of the last 100 event summaries', async () => {
  kvStore.set(
    history,
    Array.from({ length: 100 }, (_, id) => ({ id })),
  );
  const response = await post({
    capability: 'message.intake',
    correlationId: ' tag ',
    source: '  ',
    payload: { message: ' private ', important: true },
  });
  const { action, event } = await response.json();
  expect(action).toBe('recorded_for_review');
  expect(event).toMatchObject({
    requiresReview: true,
    source: 'openclaw-vps',
    correlationId: 'tag',
  });
  expect(event).not.toHaveProperty('payload');
  expect(kvStore.get(prefix + event.id)).toMatchObject({
    payload: { message: 'private', important: true },
  });
  const { events } = await (await request(app, '/events/latest')).json();
  expect(events).toHaveLength(100);
  expect(events[0]).toEqual(event);
  expect(events.at(-1)).toEqual({ id: 98 });
  expect(JSON.stringify(events)).not.toContain('private');
  expect(fetch).not.toHaveBeenCalled();
});

it('acknowledges a bearer-authenticated heartbeat and replaces a list that is none', async () => {
  kvStore.set(history, { invalid: true });
  expect(await (await request(app, '/events/latest')).json()).toEqual({
    success: true,
    events: [],
  });
  const { event, action } = await (
    await post(heartbeat, { Authorization: 'Bearer ' + secret })
  ).json();
  expect(action).toBe('acknowledged');
  expect(event.requiresReview).toBe(false);
  expect(kvStore.get(history)).toEqual([event]);
});

it('leaves the list of the latest events alone when it cannot be read', async () => {
  const earlier = [{ id: 'earlier' }];
  kvStore.set(history, earlier);
  vi.mocked(kv.get).mockRejectedValueOnce(new Error('Unavailable'));
  const response = await post(heartbeat);
  expect(response.status).toBeLessThan(300);
  const { event } = await response.json();
  expect(kvStore.get(history)).toEqual(earlier);
  expect([...kvStore.keys()].some((key) => key.startsWith(prefix) && key.includes(event.id))).toBe(
    true,
  );

  vi.mocked(kv.get).mockRejectedValueOnce(new Error('Unavailable'));
  expect((await request(app, '/events/latest')).status).toBe(500);
});
