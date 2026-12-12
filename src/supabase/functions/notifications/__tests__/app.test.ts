/**
 * The `notifications` function's app: who it answers, and what each device
 * route does with the signed-in person's own devices.
 *
 * Run: npx vitest run src/supabase/functions/notifications
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { MiddlewareHandler } from 'hono';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});

vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => undefined),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));

vi.mock('../../server/kv_store.tsx', () => ({ get: vi.fn(async () => null) }));

import { createNotificationsApp, NOTIFICATIONS_VERSION } from '../app';
import { MAX_DEVICES_PER_USER, MAX_TESTS_PER_WINDOW } from '../device-routes';
import type { WebPushConfig } from '../push-config';
import { createFakeStore, createScriptedSender, TOKEN_A, TOKEN_B } from './fakes';

const WEB: WebPushConfig = {
  apiKey: 'AIza-public',
  appId: '1:123:web:abc',
  projectId: 'navigate-wealth-app',
  messagingSenderId: '123',
  vapidKey: 'BPublicVapidKey',
};

/** A guard that signs the caller in as `userId`, as requireAuth would. */
const signedInAs =
  (userId: string): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('user', { id: userId });
    await next();
  };

function build(options: { userId?: string; configured?: boolean } = {}) {
  const fake = createFakeStore();
  const scripted = createScriptedSender();
  const configured = options.configured ?? true;
  const app = createNotificationsApp({
    guard: signedInAs(options.userId ?? 'user-1'),
    store: () => fake.store,
    sender: () => (configured ? scripted.sender : null),
    webConfig: () => (configured ? WEB : null),
  });
  return { app, ...fake, ...scripted };
}

function post(app: ReturnType<typeof build>['app'], path: string, body: unknown) {
  return app.request(`/notifications${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('the shell', () => {
  it('answers the health probe without a session', async () => {
    const app = createNotificationsApp({
      guard: async (c) => c.json({ code: 'AUTH_REQUIRED' }, 401),
    });
    const response = await app.request('/notifications/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'healthy',
      service: 'notifications',
      version: NOTIFICATIONS_VERSION,
    });
  });

  it('puts every other route behind the guard', async () => {
    const app = createNotificationsApp({
      guard: async (c) => c.json({ code: 'AUTH_REQUIRED' }, 401),
    });
    for (const [method, path] of [
      ['GET', '/push/config'],
      ['GET', '/push/devices'],
      ['POST', '/push/devices'],
      ['POST', '/push/devices/remove'],
      ['POST', '/push/test'],
    ]) {
      const response = await app.request(`/notifications${path}`, { method });
      expect(response.status, `${method} ${path}`).toBe(401);
    }
  });

  it('refuses an oversized body before reading it', async () => {
    const { app } = build();
    const response = await app.request('/notifications/push/devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'content-length': String(64 * 1024) },
      body: '{}',
    });
    expect(response.status).toBe(413);
  });
});

describe('GET /push/config', () => {
  it('gives the browser its Firebase settings when push is configured', async () => {
    const { app } = build();
    const response = await app.request('/notifications/push/config');
    expect(await response.json()).toEqual({ enabled: true, web: WEB });
  });

  it('says disabled, with no settings, when either secret is missing', async () => {
    const { app } = build({ configured: false });
    const response = await app.request('/notifications/push/config');
    expect(await response.json()).toEqual({ enabled: false, web: null });
  });
});

describe('device registration', () => {
  it('registers a token under the signed-in person and never returns it', async () => {
    const { app, devices } = build({ userId: 'user-1' });

    const response = await post(app, '/push/devices', {
      token: TOKEN_A,
      platform: 'web',
      label: 'Chrome on Android <script>',
      userId: 'someone-else',
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.device).toMatchObject({ platform: 'web', label: 'Chrome on Android script' });
    expect(JSON.stringify(body)).not.toContain(TOKEN_A);
    expect(devices[0]).toMatchObject({ user_id: 'user-1', token: TOKEN_A });
  });

  it.each([
    ['no token', { platform: 'web' }, 'INVALID_TOKEN'],
    ['a short token', { token: 'abc', platform: 'web' }, 'INVALID_TOKEN'],
    ['a token with spaces', { token: `${TOKEN_A} x`, platform: 'web' }, 'INVALID_TOKEN'],
    ['an unknown platform', { token: TOKEN_A, platform: 'blackberry' }, 'INVALID_PLATFORM'],
  ])('refuses %s', async (_case, body, code) => {
    const { app } = build();
    const response = await post(app, '/push/devices', body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
  });

  it('moves a token registered on a shared computer to the person now signed in', async () => {
    const first = build({ userId: 'user-1' });
    await post(first.app, '/push/devices', { token: TOKEN_A, platform: 'web' });
    const second = createNotificationsApp({
      guard: signedInAs('user-2'),
      store: () => first.store,
      sender: () => first.sender,
      webConfig: () => WEB,
    });

    await post(second, '/push/devices', { token: TOKEN_A, platform: 'web' });

    expect(first.devices).toHaveLength(1);
    expect(first.devices[0].user_id).toBe('user-2');
  });

  it('never lets a rotated token turn back on a device someone turned off', async () => {
    const { app, devices } = build({ userId: 'user-1' });
    await post(app, '/push/devices', { token: TOKEN_A, platform: 'android' });
    devices[0].revoked_reason = 'admin';

    const rotated = await post(app, '/push/devices', {
      token: TOKEN_B,
      platform: 'android',
      refresh: true,
      previousToken: TOKEN_A,
    });

    expect(rotated.status).toBe(409);
    expect(await rotated.json()).toMatchObject({ code: 'PUSH_DEVICE_REVOKED' });
    expect(devices.filter((d) => d.revoked_reason === null)).toHaveLength(0);
  });

  it('moves an active device to its rotated token and retires the old one', async () => {
    const { app, devices } = build({ userId: 'user-1' });
    await post(app, '/push/devices', { token: TOKEN_A, platform: 'android' });

    const rotated = await post(app, '/push/devices', {
      token: TOKEN_B,
      platform: 'android',
      refresh: true,
      previousToken: TOKEN_A,
    });

    expect(rotated.status).toBe(200);
    expect(devices.find((d) => d.token === TOKEN_A)?.revoked_reason).toBe('replaced');
    expect(devices.find((d) => d.token === TOKEN_B)?.revoked_reason).toBeNull();
  });

  it('never lets the daily refresh turn back on a device someone turned off', async () => {
    const { app, devices } = build({ userId: 'user-1' });
    await post(app, '/push/devices', { token: TOKEN_A, platform: 'web' });

    for (const reason of ['admin', 'turned_off', 'signed_out'] as const) {
      devices[0].revoked_reason = reason;
      const refreshed = await post(app, '/push/devices', {
        token: TOKEN_A,
        platform: 'web',
        refresh: true,
      });
      expect(refreshed.status).toBe(409);
      expect(await refreshed.json()).toMatchObject({ code: 'PUSH_DEVICE_REVOKED' });
      expect(devices[0].revoked_reason).toBe(reason);
    }

    // The client turning it on again themselves does bring it back.
    const explicit = await post(app, '/push/devices', { token: TOKEN_A, platform: 'web' });
    expect(explicit.status).toBe(200);
    expect(devices[0].revoked_reason).toBeNull();
  });

  it('lets the daily refresh bring back a device retired only for going unseen', async () => {
    const { app, devices } = build({ userId: 'user-1' });
    await post(app, '/push/devices', { token: TOKEN_A, platform: 'web' });
    devices[0].revoked_reason = 'stale';

    const refreshed = await post(app, '/push/devices', {
      token: TOKEN_A,
      platform: 'web',
      refresh: true,
    });

    expect(refreshed.status).toBe(200);
    expect(devices[0].revoked_reason).toBeNull();
  });

  it(`keeps at most ${MAX_DEVICES_PER_USER} devices, dropping the stalest`, async () => {
    const { app, devices } = build();
    for (let i = 0; i <= MAX_DEVICES_PER_USER; i += 1) {
      await post(app, '/push/devices', { token: `${TOKEN_A}${i}`, platform: 'web' });
    }
    expect(devices.filter((d) => d.revoked_reason === null)).toHaveLength(MAX_DEVICES_PER_USER);
    expect(devices[0].revoked_reason).toBe('replaced');
  });

  it('lists only the signed-in person’s active devices', async () => {
    const { app, store } = build({ userId: 'user-1' });
    await store.registerDevice({
      userId: 'user-1',
      token: TOKEN_A,
      platform: 'web',
      label: 'Mine',
    });
    await store.registerDevice({
      userId: 'user-2',
      token: TOKEN_B,
      platform: 'web',
      label: 'Theirs',
    });

    const response = await app.request('/notifications/push/devices');
    const { devices } = await response.json();

    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ label: 'Mine', platform: 'web' });
    expect(devices[0]).not.toHaveProperty('token');
  });
});

describe('POST /push/devices/remove', () => {
  it('revokes the caller’s own device by token, with the reason given', async () => {
    const { app, store, devices } = build({ userId: 'user-1' });
    await store.registerDevice({ userId: 'user-1', token: TOKEN_A, platform: 'web', label: null });

    const response = await post(app, '/push/devices/remove', {
      token: TOKEN_A,
      reason: 'signed_out',
    });

    expect(await response.json()).toEqual({ removed: true });
    expect(devices[0].revoked_reason).toBe('signed_out');
  });

  it('cannot revoke someone else’s device', async () => {
    const { app, store, devices } = build({ userId: 'user-1' });
    await store.registerDevice({ userId: 'user-2', token: TOKEN_A, platform: 'web', label: null });

    const response = await post(app, '/push/devices/remove', { id: devices[0].id });

    expect(await response.json()).toEqual({ removed: false });
    expect(devices[0].revoked_reason).toBeNull();
  });

  it('needs an id or a token', async () => {
    const { app } = build();
    const response = await post(app, '/push/devices/remove', {});
    expect(response.status).toBe(400);
  });
});

describe('POST /push/test', () => {
  it('sends the test kind to the caller’s devices', async () => {
    const { app, store, sent } = build({ userId: 'user-1' });
    await store.registerDevice({ userId: 'user-1', token: TOKEN_A, platform: 'web', label: null });

    const response = await post(app, '/push/test', {});

    expect(await response.json()).toMatchObject({ status: 'sent', accepted: 1 });
    expect(sent).toHaveLength(1);
    expect((sent[0].data as Record<string, string>).kind).toBe('test');
  });

  it('says not_configured, not an error, before the secrets are set', async () => {
    const { app } = build({ configured: false });
    const response = await post(app, '/push/test', {});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'not_configured' });
  });

  it(`allows ${MAX_TESTS_PER_WINDOW} tests in ten minutes, then refuses`, async () => {
    const { app } = build();
    for (let i = 0; i < MAX_TESTS_PER_WINDOW; i += 1) {
      expect((await post(app, '/push/test', {})).status).toBe(200);
    }
    const refused = await post(app, '/push/test', {});
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('counts a test once however many devices it went to', async () => {
    const { app, store } = build({ userId: 'user-1' });
    for (const token of [TOKEN_A, TOKEN_B]) {
      await store.registerDevice({ userId: 'user-1', token, platform: 'web', label: null });
    }
    for (let i = 0; i < MAX_TESTS_PER_WINDOW; i += 1) {
      expect((await post(app, '/push/test', {})).status).toBe(200);
    }
    expect((await post(app, '/push/test', {})).status).toBe(429);
  });
});
