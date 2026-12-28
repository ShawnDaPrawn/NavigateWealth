/**
 * The two screens that let another system work with e-signatures: webhook
 * subscriptions and API keys. The services, validation, rate limit and audit
 * trail run for real on an in-memory store; only sign-in and the network are
 * stood in for.
 */
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({ esignPgRepo: { insertAudit: vi.fn() } }));
vi.mock('../auth-mw.ts', async () => {
  const actual = await vi.importActual<typeof import('../auth-mw.ts')>('../auth-mw.ts');
  return { ...actual, enforceAccountSecurity: vi.fn(async () => undefined) };
});
const people = vi.hoisted(
  () =>
    ({
      admin: { id: 'admin-1', app_metadata: { role: 'admin', firm_id: 'ours' } },
      rival: { id: 'admin-2', app_metadata: { role: 'admin', firm_id: 'theirs' } },
      client: { id: 'client-1', app_metadata: { role: 'client' } },
    }) as Record<string, { id: string; app_metadata: Record<string, string> }>,
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) =>
        people[token]
          ? { data: { user: { ...people[token], user_metadata: {} } }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } },
    },
    rpc: async () => ({
      data: { allowed: true, remaining: 9, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
  }),
}));

const app = new Hono()
  .route('/', (await import('../esign-webhooks-routes.ts')).default)
  .route('/', (await import('../esign-api-keys-routes.ts')).default);

async function call(method: string, path: string, body?: unknown, as: string | null = 'admin') {
  const res = await app.request(path, {
    method,
    headers: {
      ...(as ? { Authorization: `Bearer ${as}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: await res.json() };
}
const trail = () =>
  [...kvStore.entries()]
    .filter(([key]) => key.startsWith('esign:audit:'))
    .map(([, event]) => event as { action?: string; actor_id?: string })
    .filter((event) => event?.action);
const actions = () => trail().map((event) => event.action);

const url = 'https://receiver.example.test/events';
const newHook = async (as = 'admin') =>
  (await call('POST', '/webhooks', { url, events: ['signer.signed'] }, as)).body.subscription;
const newKey = async (as = 'admin') =>
  (await call('POST', '/api-keys', { name: 'CRM', scopes: ['envelopes:read'] }, as)).body;

beforeEach(() => {
  kvStore.clear();
  vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => vi.unstubAllGlobals());

describe('who may use them', () => {
  it.each([
    ['POST', '/webhooks'],
    ['GET', '/webhooks'],
    ['PATCH', '/webhooks/x'],
    ['POST', '/webhooks/x/rotate-secret'],
    ['DELETE', '/webhooks/x'],
    ['GET', '/webhooks/deliveries'],
    ['GET', '/webhooks/dead-letters'],
    ['POST', '/webhooks/deliveries/x/replay'],
    ['POST', '/api-keys'],
    ['GET', '/api-keys'],
    ['PATCH', '/api-keys/x'],
    ['POST', '/api-keys/x/rotate'],
    ['DELETE', '/api-keys/x'],
  ])('%s %s is for signed-in staff', async (method, path) => {
    expect((await call(method, path, undefined, null)).status).toBe(401);
    expect((await call(method, path, undefined, 'nobody')).status).toBe(401);
    expect((await call(method, path, undefined, 'client')).status).toBe(403);
    expect(kvStore.size).toBe(0);
  });
});

describe('webhook subscriptions', () => {
  it('shows the signing secret when it is made, and never again', async () => {
    const made = await newHook();
    expect(made.secret).toBeTruthy();
    expect(made).toMatchObject({ url, events: ['signer.signed'], firm_id: 'ours' });

    const listed = await call('GET', '/webhooks');
    expect(listed.body.subscriptions).toHaveLength(1);
    expect(listed.body.subscriptions[0]).toMatchObject({ id: made.id, url });
    expect(JSON.stringify(listed.body)).not.toContain(made.secret);

    const renamed = await call('PATCH', `/webhooks/${made.id}`, { description: 'CRM' });
    expect(renamed.body.subscription.description).toBe('CRM');
    expect(JSON.stringify(renamed.body)).not.toContain(made.secret);
    expect(actions()).toEqual(['webhook_subscription_created', 'webhook_subscription_updated']);
    expect(trail()[0].actor_id).toBe('admin-1');
  });

  it.each([
    [
      'an address without https',
      { url: 'http://receiver.example.test', events: ['signer.signed'] },
    ],
    ['an address inside the network', { url: 'https://127.0.0.1/x', events: ['signer.signed'] }],
    ['no address', { events: ['signer.signed'] }],
    ['no events', { url, events: [] }],
    ['only events that do not exist', { url, events: ['client.created'] }],
  ])('refuses %s', async (_what, body) => {
    expect((await call('POST', '/webhooks', body)).status).toBe(400);
    expect(actions()).toEqual([]);
  });

  it('changes the address, events and state, and refuses an unsafe address', async () => {
    const { id } = await newHook();
    const changed = await call('PATCH', `/webhooks/${id}`, {
      url: 'https://other.example.test/in',
      events: ['envelope.completed', 'made.up'],
      active: false,
    });
    expect(changed.body.subscription).toMatchObject({
      url: 'https://other.example.test/in',
      events: ['envelope.completed'],
      active: false,
    });
    expect((await call('PATCH', `/webhooks/${id}`, { url: 'https://10.0.0.1' })).status).toBe(400);
    expect((await call('GET', '/webhooks')).body.subscriptions[0].url).toBe(
      'https://other.example.test/in',
    );
  });

  it('gives a new secret on request', async () => {
    const { id, secret } = await newHook();
    const rotated = await call('POST', `/webhooks/${id}/rotate-secret`);
    expect(rotated.body.subscription.secret).toBeTruthy();
    expect(rotated.body.subscription.secret).not.toBe(secret);
    expect(actions()).toContain('webhook_subscription_secret_rotated');
  });

  it('removes one', async () => {
    const { id } = await newHook();
    expect((await call('DELETE', `/webhooks/${id}`)).body).toEqual({ success: true });
    expect((await call('GET', '/webhooks')).body.subscriptions).toEqual([]);
    expect(actions()).toContain('webhook_subscription_deleted');
  });

  it('keeps one firm out of another firm’s subscriptions and deliveries', async () => {
    const { id } = await newHook();
    kvStore.set('esign:webhook:delivery:d1', {
      id: 'd1',
      firm_id: 'ours',
      subscription_id: id,
      event_type: 'signer.signed',
      status: 'dead',
      attempts: 8,
      created_at: '2026-03-04T00:00:00.000Z',
    });
    kvStore.set('esign:webhook:outbox:dlq', ['d1']);

    for (const [method, path] of [
      ['PATCH', `/webhooks/${id}`],
      ['POST', `/webhooks/${id}/rotate-secret`],
      ['DELETE', `/webhooks/${id}`],
    ]) {
      expect((await call(method, path, undefined, 'rival')).status, `${method} ${path}`).toBe(403);
      expect((await call(method, path.replace(id, 'gone'))).status, `${method} gone`).toBe(404);
    }
    expect((await call('GET', '/webhooks', undefined, 'rival')).body.subscriptions).toEqual([]);
    expect((await call('GET', '/webhooks/dead-letters', undefined, 'rival')).body).toEqual({
      deliveries: [],
    });
    expect((await call('POST', '/webhooks/deliveries/d1/replay', undefined, 'rival')).status).toBe(
      404,
    );
    expect((await call('GET', '/webhooks/dead-letters')).body.deliveries).toHaveLength(1);

    const replayed = await call('POST', '/webhooks/deliveries/d1/replay');
    expect(replayed.body.delivery).toMatchObject({ id: 'd1', status: 'pending', attempts: 0 });
    expect((await call('GET', '/webhooks/dead-letters')).body.deliveries).toEqual([]);
    expect(actions()).toContain('webhook_delivery_replayed');
  });
});

describe('API keys', () => {
  it('shows the token when it is made, and stores and lists only its shape', async () => {
    const { key, token } = await newKey();
    expect(token).toMatch(/^navsig_[a-z0-9]{9}_[a-f0-9]{48}$/);
    expect(key).toMatchObject({ name: 'CRM', firm_id: 'ours', active: true });

    const listed = await call('GET', '/api-keys');
    expect(listed.body.keys).toHaveLength(1);
    const secret = token.split('_')[2];
    expect(JSON.stringify([key, listed.body])).not.toContain(secret);
    expect(JSON.stringify([key, listed.body])).not.toContain('hashed_secret');
    expect(JSON.stringify([...kvStore])).not.toContain(secret);
    expect(actions()).toEqual(['api_key_created']);
  });

  it('refuses a key without a name', async () => {
    expect((await call('POST', '/api-keys', { name: '  ' })).status).toBe(400);
    expect((await call('GET', '/api-keys')).body.keys).toEqual([]);
  });

  it('renames, limits, ends and switches off a key', async () => {
    const { key } = await newKey();
    const patch = { name: ' Reporting ', active: false, scopes: ['envelopes:read'] };
    const until = '2027-01-31T00:00:00.000Z';
    const changed = await call('PATCH', `/api-keys/${key.id}`, { ...patch, expiresAt: until });
    expect(changed.body.key).toMatchObject({
      name: 'Reporting',
      active: false,
      scopes: ['envelopes:read'],
      expires_at: until,
    });
    const endless = await call('PATCH', `/api-keys/${key.id}`, { expiresAt: null });
    expect(endless.body.key.expires_at).toBeUndefined();
    expect(actions()).toEqual(['api_key_created', 'api_key_updated', 'api_key_updated']);
  });

  it('adds a second key on rotation, so the old one works until it is removed', async () => {
    const { key, token } = await newKey();
    const next = await call('POST', `/api-keys/${key.id}/rotate`);
    expect(next.body.token).not.toBe(token);
    expect(next.body.key.id).not.toBe(key.id);
    expect((await call('GET', '/api-keys')).body.keys).toHaveLength(2);

    expect((await call('DELETE', `/api-keys/${key.id}`)).body).toEqual({ success: true });
    const left = (await call('GET', '/api-keys')).body.keys;
    expect(left.filter((k: { active: boolean }) => k.active)).toHaveLength(1);
    expect(actions()).toEqual(['api_key_created', 'api_key_rotated', 'api_key_deleted']);
  });

  it('keeps one firm out of another firm’s keys', async () => {
    const { key } = await newKey();
    expect((await call('GET', '/api-keys', undefined, 'rival')).body.keys).toEqual([]);
    for (const [method, path] of [
      ['PATCH', `/api-keys/${key.id}`],
      ['POST', `/api-keys/${key.id}/rotate`],
      ['DELETE', `/api-keys/${key.id}`],
    ]) {
      expect((await call(method, path, undefined, 'rival')).status, `${method} ${path}`).toBe(403);
      expect((await call(method, path.replace(key.id, 'gone'))).status, `${method} gone`).toBe(404);
    }
    expect((await call('GET', '/api-keys')).body.keys).toHaveLength(1);
  });
});
