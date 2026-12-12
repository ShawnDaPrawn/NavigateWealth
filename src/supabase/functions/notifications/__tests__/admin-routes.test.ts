/**
 * The admin view of one client's push notifications: who may see it, that it
 * never shows a token, and that a revoke touches only that client's device.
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

import { createNotificationsApp } from '../app';
import { createFakeStore, createScriptedSender, type FakeDevice, TOKEN_A, TOKEN_B } from './fakes';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const DEVICE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_DEVICE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function device(id: string, userId: string, token: string): FakeDevice {
  return {
    id,
    user_id: userId,
    platform: 'web',
    token,
    label: 'Chrome on Android',
    created_at: '2026-12-01T08:00:00Z',
    last_seen_at: '2026-12-11T08:00:00Z',
    failure_count: 0,
    revoked_reason: null,
    last_success_at: '2026-12-11T09:00:00Z',
  };
}

const signedIn: MiddlewareHandler = async (c, next) => {
  c.set('userId', 'admin-1');
  await next();
};

function build(isAdmin: boolean) {
  const fake = createFakeStore();
  fake.devices.push(device(DEVICE, CLIENT, TOKEN_A), device(OTHER_DEVICE, OTHER, TOKEN_B));
  const adminGuard: MiddlewareHandler = async (c, next) => {
    if (!isAdmin) return c.json({ error: 'Forbidden', code: 'FORBIDDEN_ADMIN' }, 403);
    await next();
  };
  const app = createNotificationsApp({
    guard: signedIn,
    adminGuard,
    cronGuard: async (c) => c.json({}, 401),
    store: () => fake.store,
    sender: () => createScriptedSender().sender,
    webConfig: () => null,
  });
  return { app, fake };
}

describe('GET /notifications/admin/users/:userId/push', () => {
  it('is refused to someone who is not an admin', async () => {
    const { app } = build(false);
    const res = await app.request(`/notifications/admin/users/${CLIENT}/push`);
    expect(res.status).toBe(403);
  });

  it('lists the client’s devices without tokens, their history and their outbox', async () => {
    const { app, fake } = build(true);
    await fake.store.log([
      {
        user_id: CLIENT,
        device_id: DEVICE,
        platform: 'web',
        kind: 'esign_request',
        status: 'accepted',
        error: null,
        provider_message_id: 'm1',
        request_id: null,
      },
    ]);
    fake.enqueue(CLIENT, 'esign_reminder');
    fake.enqueue(OTHER, 'esign_request');

    const res = await app.request(`/notifications/admin/users/${CLIENT}/push`);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.devices).toEqual([
      {
        id: DEVICE,
        platform: 'web',
        label: 'Chrome on Android',
        createdAt: '2026-12-01T08:00:00Z',
        lastSeenAt: '2026-12-11T08:00:00Z',
        lastSuccessAt: '2026-12-11T09:00:00Z',
        failureCount: 0,
      },
    ]);
    expect(JSON.stringify(body)).not.toContain(TOKEN_A);
    expect(body.history).toHaveLength(1);
    expect(body.history[0]).toMatchObject({
      kind: 'esign_request',
      label: 'Document to sign',
      status: 'accepted',
    });
    expect(body.outbox).toEqual([
      expect.objectContaining({ kind: 'esign_reminder', label: 'Signature reminder' }),
    ]);
  });

  it('refuses a user id that is not a uuid', async () => {
    const { app } = build(true);
    const res = await app.request('/notifications/admin/users/not-a-user/push');
    expect(res.status).toBe(400);
  });
});

describe('POST /notifications/admin/users/:userId/push/devices/:deviceId/revoke', () => {
  const revoke = (app: ReturnType<typeof build>['app'], userId: string, deviceId: string) =>
    app.request(`/notifications/admin/users/${userId}/push/devices/${deviceId}/revoke`, {
      method: 'POST',
    });

  it('stops sending to the client’s device, recorded as an admin revoke', async () => {
    const { app, fake } = build(true);
    const res = await revoke(app, CLIENT, DEVICE);
    expect(res.status).toBe(200);
    expect(fake.devices.find((d) => d.id === DEVICE)!.revoked_reason).toBe('admin');
  });

  it('does nothing to another client’s device named under this client', async () => {
    const { app, fake } = build(true);
    const res = await revoke(app, CLIENT, OTHER_DEVICE);
    expect(res.status).toBe(404);
    expect(fake.devices.find((d) => d.id === OTHER_DEVICE)!.revoked_reason).toBeNull();
  });

  it('is refused to someone who is not an admin', async () => {
    const { app, fake } = build(false);
    const res = await revoke(app, CLIENT, DEVICE);
    expect(res.status).toBe(403);
    expect(fake.devices.find((d) => d.id === DEVICE)!.revoked_reason).toBeNull();
  });
});
