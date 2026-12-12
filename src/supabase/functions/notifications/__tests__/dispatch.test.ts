/**
 * POST /notifications/push/dispatch: who may call it, and what it does with
 * each row of `push_outbox` it claims.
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
import { dispatchDuePushes, MAX_DISPATCH_ATTEMPTS, retryDelayMs } from '../dispatch-route';
import type { FcmOutcome } from '../fcm';
import { createFakeStore, createScriptedSender, TOKEN_A, TOKEN_B } from './fakes';

const NOW = Date.parse('2026-12-12T10:00:00Z');

/** Stands in for requireCronAuth: only the header value 'cron-ok' passes. */
const cronToken: MiddlewareHandler = async (c, next) => {
  if (c.req.header('x-nw-cron-auth') !== 'cron-ok') {
    return c.json({ error: 'cron auth required', code: 'CRON_AUTH_REQUIRED' }, 401);
  }
  await next();
};

/** A session guard that must never be reached by the dispatch route. */
const noSession: MiddlewareHandler = async (c) =>
  c.json({ error: 'sign in', code: 'AUTH_REQUIRED' }, 401);

async function withDevice(fake: ReturnType<typeof createFakeStore>, userId: string, token: string) {
  await fake.store.registerDevice({ userId, token, platform: 'web', label: null });
}

function deps(
  fake: ReturnType<typeof createFakeStore>,
  sender: ReturnType<typeof createScriptedSender>['sender'] | null,
) {
  return { store: () => fake.store, sender: () => sender, now: () => NOW };
}

describe('dispatch route access', () => {
  function build() {
    const fake = createFakeStore();
    const scripted = createScriptedSender();
    const app = createNotificationsApp({
      guard: noSession,
      cronGuard: cronToken,
      store: () => fake.store,
      sender: () => scripted.sender,
      webConfig: () => null,
    });
    return { app, fake, scripted };
  }

  it('refuses a call without the cron token', async () => {
    const { app, fake } = build();
    fake.enqueue('user-1', 'esign_request');
    const res = await app.request('/notifications/push/dispatch', { method: 'POST' });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe('CRON_AUTH_REQUIRED');
    expect(fake.outbox[0].status).toBe('pending');
  });

  it('answers the cron token without a session', async () => {
    const { app, fake, scripted } = build();
    await withDevice(fake, 'user-1', TOKEN_A);
    fake.enqueue('user-1', 'esign_request');
    const res = await app.request('/notifications/push/dispatch', {
      method: 'POST',
      headers: { 'x-nw-cron-auth': 'cron-ok' },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ claimed: 1, sent: 1, skipped: 0, retrying: 0, failed: 0 });
    expect(scripted.sent).toHaveLength(1);
  });

  it('keeps the device routes behind the session guard', async () => {
    const { app } = build();
    const res = await app.request('/notifications/push/devices', {
      headers: { 'x-nw-cron-auth': 'cron-ok' },
    });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe('AUTH_REQUIRED');
  });
});

describe('dispatchDuePushes', () => {
  it('sends the catalogued words for the kind, and marks the row sent', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender();
    await withDevice(fake, 'user-1', TOKEN_A);
    fake.enqueue('user-1', 'esign_request');

    const summary = await dispatchDuePushes(deps(fake, scripted.sender));

    expect(summary.sent).toBe(1);
    expect(fake.outbox[0].status).toBe('sent');
    const data = scripted.sent[0].data as Record<string, string>;
    expect(data.kind).toBe('esign_request');
    expect(data.body).toBe('You have a document waiting for your signature.');
    expect(data.link).toBe('/e-signatures');
  });

  it('skips a kind the catalogue does not know, without sending', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender();
    await withDevice(fake, 'user-1', TOKEN_A);
    fake.enqueue('user-1', 'not_a_kind');

    await dispatchDuePushes(deps(fake, scripted.sender));

    expect(fake.outbox[0]).toMatchObject({ status: 'skipped', result: 'unknown_kind' });
    expect(scripted.sent).toHaveLength(0);
  });

  it('skips a closed or suspended account, without sending', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender();
    await withDevice(fake, 'user-1', TOKEN_A);
    fake.closed.add('user-1');
    fake.enqueue('user-1', 'esign_request');

    await dispatchDuePushes(deps(fake, scripted.sender));

    expect(fake.outbox[0]).toMatchObject({ status: 'skipped', result: 'account_closed' });
    expect(scripted.sent).toHaveLength(0);
  });

  it('skips when the person has no device left, or push is not configured', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender();
    fake.enqueue('user-1', 'esign_request');
    await dispatchDuePushes(deps(fake, scripted.sender));
    expect(fake.outbox[0]).toMatchObject({ status: 'skipped', result: 'no_devices' });

    const unconfigured = createFakeStore();
    await withDevice(unconfigured, 'user-2', TOKEN_B);
    unconfigured.enqueue('user-2', 'esign_reminder');
    await dispatchDuePushes(deps(unconfigured, null));
    expect(unconfigured.outbox[0]).toMatchObject({ status: 'skipped', result: 'not_configured' });
  });

  it('puts a failed send back with a growing wait, then gives up', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender({
      [TOKEN_A]: { status: 'retry', httpStatus: 503, code: 'UNAVAILABLE' },
    });
    await withDevice(fake, 'user-1', TOKEN_A);
    const row = fake.enqueue('user-1', 'esign_request');

    const first = await dispatchDuePushes(deps(fake, scripted.sender));
    expect(first.retrying).toBe(1);
    expect(row.status).toBe('pending');
    expect(row.next_attempt_at).toBe(new Date(NOW + retryDelayMs(1)).toISOString());

    for (let attempt = 2; attempt <= MAX_DISPATCH_ATTEMPTS; attempt += 1) {
      await dispatchDuePushes(deps(fake, scripted.sender));
    }
    expect(row.attempts).toBe(MAX_DISPATCH_ATTEMPTS);
    expect(row.status).toBe('failed');
    expect(scripted.sent).toHaveLength(MAX_DISPATCH_ATTEMPTS);
  });

  it('retries only the device that failed, not the one that took it', async () => {
    const fake = createFakeStore();
    const outcomes: Record<string, FcmOutcome> = {
      [TOKEN_B]: { status: 'retry', httpStatus: 503, code: 'UNAVAILABLE' },
    };
    const scripted = createScriptedSender(outcomes);
    await withDevice(fake, 'user-1', TOKEN_A);
    await withDevice(fake, 'user-1', TOKEN_B);
    const browser = fake.devices.find((d) => d.token === TOKEN_A)!;
    const row = fake.enqueue('user-1', 'esign_request');

    const first = await dispatchDuePushes(deps(fake, scripted.sender));
    expect(first).toMatchObject({ sent: 0, retrying: 1 });
    expect(row.status).toBe('pending');
    expect(row.delivered_device_ids).toEqual([browser.id]);

    delete outcomes[TOKEN_B];
    const second = await dispatchDuePushes(deps(fake, scripted.sender));
    expect(second).toMatchObject({ sent: 1, retrying: 0 });
    expect(row).toMatchObject({ status: 'sent', result: 'accepted:2' });
    expect(scripted.sent.filter((m) => m.token === TOKEN_A)).toHaveLength(1);
    expect(scripted.sent.filter((m) => m.token === TOKEN_B)).toHaveLength(2);
  });

  it('marks a row sent when some device took it, once the others run out of tries', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender({
      [TOKEN_B]: { status: 'retry', httpStatus: 503, code: 'UNAVAILABLE' },
    });
    await withDevice(fake, 'user-1', TOKEN_A);
    await withDevice(fake, 'user-1', TOKEN_B);
    const row = fake.enqueue('user-1', 'esign_request');

    for (let attempt = 1; attempt <= MAX_DISPATCH_ATTEMPTS; attempt += 1) {
      await dispatchDuePushes(deps(fake, scripted.sender));
    }

    expect(row.status).toBe('sent');
    expect(row.result).toBe(`accepted:1, failed after ${MAX_DISPATCH_ATTEMPTS} attempts`);
    expect(scripted.sent.filter((m) => m.token === TOKEN_A)).toHaveLength(1);
    expect(scripted.sent.filter((m) => m.token === TOKEN_B)).toHaveLength(MAX_DISPATCH_ATTEMPTS);
  });

  it('does not retry when every device refused it for good', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender({
      [TOKEN_A]: { status: 'unregistered', httpStatus: 404, code: 'UNREGISTERED' },
    });
    await withDevice(fake, 'user-1', TOKEN_A);
    const row = fake.enqueue('user-1', 'esign_request');

    const summary = await dispatchDuePushes(deps(fake, scripted.sender));

    expect(summary.failed).toBe(1);
    expect(row).toMatchObject({ status: 'failed', result: 'rejected:1' });
  });

  it('treats a store error for one row as a retry and goes on to the next', async () => {
    const fake = createFakeStore();
    const scripted = createScriptedSender();
    await withDevice(fake, 'user-2', TOKEN_B);
    const broken = fake.enqueue('user-1', 'esign_request');
    const fine = fake.enqueue('user-2', 'esign_request');
    const gate = fake.store.recipientGate;
    fake.store.recipientGate = async (userId) => {
      if (userId === 'user-1') throw new Error('kv down');
      return gate(userId);
    };

    const summary = await dispatchDuePushes({ ...deps(fake, scripted.sender), log: () => {} });

    expect(summary).toMatchObject({ claimed: 2, sent: 1, retrying: 1 });
    expect(broken.status).toBe('pending');
    expect(fine.status).toBe('sent');
  });

  it('waits 2, 4 and 8 minutes between tries', () => {
    expect([1, 2, 3].map((n) => retryDelayMs(n) / 60_000)).toEqual([2, 4, 8]);
  });
});
