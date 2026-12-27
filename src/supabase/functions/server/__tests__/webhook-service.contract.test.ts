import { createHmac, webcrypto } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import * as hooks from '../webhook-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const send = vi.fn<typeof fetch>();
const dns = vi.fn();
const url = 'https://receiver.example.test/events';
const eventType = 'signer.signed';
const payload = { name: 'Zoë Example' };
const subscribe = (firmId = 'ours') =>
  hooks.createSubscription({ firmId, userId: 'admin', url, events: [eventType] });
const emit = (firmId = 'ours') =>
  hooks.emitWebhookEvent({ firmId, eventType, envelopeId: 'draft', payload });
const flush = hooks.flushWebhookOutbox;
const recent = hooks.listRecentDeliveries;
const pending = 'esign:webhook:outbox:pending';
const idle = { attempted: 0, delivered: 0, retried: 0, deadLettered: 0 };
const now = '2026-03-04T00:00:00.000Z';

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('Deno', { resolveDns: dns.mockReset().mockResolvedValue(['203.0.113.8']) });
  vi.stubGlobal('fetch', send.mockReset().mockResolvedValue(new Response(null, { status: 204 })));
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }).setSystemTime(new Date(now));
  vi.spyOn(Math, 'random').mockReturnValue(0.5); // midpoint of retry jitter
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('queues one copy per active, matching subscription in the emitting firm', async () => {
  const a = await subscribe();
  const b = await subscribe();
  const inactive = await subscribe();
  const other = await subscribe('theirs');
  await hooks.updateSubscription(inactive.id, { active: false });
  const different = await subscribe();
  await hooks.updateSubscription(different.id, { events: ['signer.declined'] });
  await emit('empty');
  expect(await recent()).toEqual([]);
  await emit();
  const items = await recent();
  expect(items.map((d) => d.subscription_id)).toEqual([b.id, a.id]);
  expect(items[0].id).not.toBe(items[1].id);
  expect(items[0].event_id).toBe(items[1].event_id);
  expect(items[0].payload).toEqual({
    event: eventType,
    event_id: items[0].event_id,
    envelope_id: 'draft',
    firm_id: 'ours',
    data: payload,
    emitted_at: now,
  });
  expect(await recent({ limit: 1 })).toEqual([items[0]]);
  expect(await recent({ firmId: 'theirs' })).toEqual([]);
  expect(await recent({ status: 'delivered' })).toEqual([]);
  expect(await hooks.listSubscriptionsByFirm('theirs')).toEqual([other]);
  expect(send).not.toHaveBeenCalled();
});

it('signs the exact outbound JSON using the rotated secret and posts only once', async () => {
  const sub = await subscribe();
  await emit();
  const [item] = await recent();
  const rotated = await hooks.rotateSubscriptionSecret(sub.id);
  expect(rotated?.secret).not.toBe(sub.secret);
  expect(rotated?.secret).toMatch(/^[a-f0-9]{64}$/);
  expect(await hooks.replayDelivery(item.id, 'ours')).toEqual(item);
  expect(await flush()).toEqual({ ...idle, attempted: 1, delivered: 1 });
  const body = JSON.stringify(item.payload);
  const digest = createHmac('sha256', rotated!.secret).update(body).digest('hex');
  expect(send).toHaveBeenCalledWith(
    url,
    expect.objectContaining({
      method: 'POST',
      body,
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'X-Navigate-Signature': 'sha256=' + digest,
        'X-Navigate-Event': eventType,
        'X-Navigate-Delivery-Id': item.id,
        'X-Navigate-Event-Id': item.event_id,
      },
    }),
  );
  const [sent] = await recent();
  expect(sent).toMatchObject({ status: 'delivered', response_code: 204, delivered_at: now });
  expect(await hooks.replayDelivery(item.id, 'ours')).toEqual(sent);
  expect(await flush()).toEqual(idle);
  expect(send).toHaveBeenCalledOnce();
});

it('backs off on redirects and HTTP errors, limits diagnostics and clears the failure on recovery', async () => {
  const sub = await subscribe();
  await emit();
  const redirect = new Response(null, { status: 302 });
  vi.spyOn(redirect, 'text').mockRejectedValueOnce(new Error('Body unavailable'));
  send
    .mockResolvedValueOnce(redirect)
    .mockResolvedValueOnce(new Response('x'.repeat(500), { status: 503 }));
  const retry = { ...idle, attempted: 1, retried: 1 };
  expect(await flush()).toEqual(retry);
  expect(await hooks.getSubscription(sub.id)).toMatchObject({ last_failure_message: 'HTTP 302' });
  vi.advanceTimersByTime(59999);
  expect(await flush()).toEqual(idle);
  vi.advanceTimersByTime(1);
  expect(await flush()).toEqual(retry);
  expect((await recent())[0]).toMatchObject({
    attempts: 2,
    last_error: 'HTTP 503: ' + 'x'.repeat(200),
    next_attempt_at: '2026-03-04T00:03:00.000Z',
  });
  vi.advanceTimersByTime(120000);
  expect((await flush()).delivered).toBe(1);
  const healthy = await hooks.getSubscription(sub.id);
  expect(healthy?.last_failure_message).toBeUndefined();
  expect(healthy?.last_success_at).toBe(new Date().toISOString());
  expect(send.mock.calls[2][1]?.body).toBe(send.mock.calls[0][1]?.body);
});

it('dead-letters the eighth failure and allows only the originating firm to replay', async () => {
  await subscribe();
  await emit();
  send.mockRejectedValue(new Error('offline'));
  for (let i = 0; i < 7; i++) {
    expect((await flush()).retried).toBe(1);
    vi.advanceTimersByTime(60000 * 2 ** i);
  }
  expect(await flush()).toEqual({ ...idle, attempted: 1, deadLettered: 1 });
  const [dead] = await hooks.listDeadLetters();
  expect(dead).toMatchObject({ attempts: 8, status: 'dead', last_error: 'offline' });
  expect(await hooks.listDeadLetters('theirs')).toEqual([]);
  expect(await hooks.replayDelivery(dead.id, 'theirs')).toBeNull();
  expect(await hooks.replayDelivery('missing', 'ours')).toBeNull();
  expect(await hooks.listDeadLetters('ours')).toEqual([dead]);
  expect(await flush()).toEqual(idle);
  const replay = await hooks.replayDelivery(dead.id, 'ours');
  expect(replay).toMatchObject({ attempts: 0, status: 'pending', event_id: dead.event_id });
  expect(replay?.last_error).toBeUndefined();
  expect(await hooks.listDeadLetters()).toEqual([]);
  send.mockResolvedValueOnce(new Response(null, { status: 202 }));
  expect((await flush()).delivered).toBe(1);
  expect((await recent())[0].id).toBe(dead.id);
});

it('fails queued deliveries when their subscriptions are paused or removed', async () => {
  const paused = await subscribe();
  const removed = await subscribe();
  await emit();
  await hooks.updateSubscription(paused.id, { active: false });
  expect(await hooks.deleteSubscription(removed.id)).toBe(true);
  expect(await hooks.deleteSubscription(removed.id)).toBe(false);
  expect(await hooks.updateSubscription(removed.id, { active: true })).toBeNull();
  expect(await hooks.rotateSubscriptionSecret(removed.id)).toBeNull();
  expect((await hooks.listSubscriptionsByFirm('ours')).map((s) => s.id)).toEqual([paused.id]);
  expect(await flush()).toEqual(idle);
  expect(await recent({ status: 'failed' })).toHaveLength(2);
  expect(kvStore.get(pending)).toEqual([]);
  expect(send).not.toHaveBeenCalled();
});

it('retries without sending an unsigned payload when signing fails', async () => {
  await subscribe();
  await hooks.emitWebhookEvent({ firmId: 'ours', eventType, payload });
  vi.spyOn(crypto.subtle, 'sign').mockRejectedValueOnce(new Error('Unavailable'));
  expect((await flush()).retried).toBe(1);
  expect((await recent())[0].last_error).toBe('HMAC signing failed: Unavailable');
  expect(send).not.toHaveBeenCalled();
});

it('checks HTTPS at creation and rejects unsafe DNS answers before sending', async () => {
  const params = { firmId: 'ours', userId: 'admin', url: 'http://example.test', events: [] };
  await expect(hooks.createSubscription(params)).rejects.toThrow(/https/);
  expect(kvStore.size).toBe(0);
  await subscribe();
  await emit();
  dns.mockResolvedValue(['127.0.0.1']);
  expect((await flush()).retried).toBe(1);
  expect((await recent())[0].last_error).toContain('private or reserved');
  expect(send).not.toHaveBeenCalled();
});

it('aborts a stalled POST after 15 seconds and schedules another attempt', async () => {
  await subscribe();
  await emit();
  const started = Promise.withResolvers<void>();
  send.mockImplementationOnce(
    (_, init) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('timeout')));
        started.resolve();
      }),
  );
  const run = flush();
  await started.promise;
  vi.advanceTimersByTime(15000);
  expect((await run).retried).toBe(1);
  expect((await recent())[0].last_error).toBe('timeout');
});

it('clears stale entries while respecting the per-tick limit', async () => {
  await subscribe();
  await emit();
  const [item] = await recent();
  const stale = Array.from({ length: 25 }, (_, i) => String(i));
  kvStore.set('esign:webhook:delivery:0', { ...item, id: '0', status: 'delivered' });
  kvStore.set(pending, [...stale, item.id]);
  expect(await flush()).toEqual(idle);
  expect(kvStore.get(pending)).toEqual([item.id]);
  expect((await flush()).delivered).toBe(1);
});

it('sends a new event although a tick of others waits for its next try', async () => {
  await subscribe();
  for (let i = 0; i < 25; i++) await emit();
  send.mockRejectedValue(new Error('Connection refused'));
  expect(await flush()).toEqual({ ...idle, attempted: 25, retried: 25 });
  send.mockResolvedValue(new Response(null, { status: 204 }));
  await emit();
  expect(await flush()).toEqual({ ...idle, attempted: 1, delivered: 1 });
  expect(kvStore.get(pending)).toHaveLength(25);
});

it('keeps storage failures from interrupting the originating signing flow', async () => {
  await subscribe();
  vi.mocked(kv.set).mockRejectedValueOnce(new Error('store offline'));
  await expect(emit()).resolves.toBeUndefined();
  expect(await recent()).toEqual([]);
  expect(await flush()).toEqual(idle);
});
