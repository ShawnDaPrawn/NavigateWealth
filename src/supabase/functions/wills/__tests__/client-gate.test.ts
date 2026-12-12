/**
 * Who may use the will builder: an admin always, a client only while the
 * builder is switched on for clients, and the routes that are for admins
 * whatever the setting says.
 *
 * Run: npx vitest run src/supabase/functions/wills
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiddlewareHandler } from 'hono';

import { simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});

vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => {}),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));

const kv = vi.hoisted(() => ({
  stored: new Map<string, unknown>(),
  fails: false,
}));

vi.mock('../../server/kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => {
    if (kv.fails) throw new Error('connection refused');
    return kv.stored.get(key);
  }),
  set: vi.fn(async (key: string, value: unknown) => {
    kv.stored.set(key, value);
  }),
}));

const limiter = vi.hoisted(() => ({ charged: [] as string[] }));

vi.mock('../../server/rateLimiter.ts', () => ({
  checkRateLimit: vi.fn(async (_id: string, action: string) => {
    limiter.charged.push(action);
    return { allowed: true, remaining: 1, resetAt: new Date(Date.now() + 60_000) };
  }),
}));

import { createWillsApp } from '../app';
import type { AskClaude } from '../claude';
import { readSetting, WILL_BUILDER_OFF, WILL_BUILDER_SETTING_KEY } from '../setting';
import { memoryFiles, memorySetting, memoryStore } from './memory-store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const ADMIN = '99999999-9999-4999-8999-999999999999';
const NOW = Date.parse('2026-12-12T08:00:00.000Z');
const SOME_WILL = '00000000-0000-4000-8000-000000000001';

/** Stands in for the sign-in check: says who the caller is, as the real one does. */
const signedInAs =
  (userId: string, role = 'client'): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('userRole', role);
    await next();
  };

const client = signedInAs(CLIENT);
const admin = signedInAs(ADMIN, 'admin');

function setUp(enabled = false) {
  const setting = memorySetting(enabled);
  const audit: Array<Record<string, unknown>> = [];
  const ask = vi.fn<AskClaude>(async (question) => question.read({ ready: true }));
  const today = vi.fn(() => TODAY);
  const as = (guard: MiddlewareHandler | null) =>
    createWillsApp({
      guard: guard ?? undefined,
      setting,
      today,
      askFor: () => ask,
      store: memoryStore(() => NOW),
      files: memoryFiles(),
      record: (entry) => audit.push(entry),
      afterResponse: () => {},
      now: () => NOW,
    });
  return { as, setting, audit, ask, today };
}

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** Every route a client could use once the builder is on, and one that does not exist. */
const CLIENT_ROUTES: Array<[string, string, RequestInit | undefined]> = [
  ['POST', '/wills/assess', json({ answers: simpleWill() })],
  ['POST', '/wills/drafts', json({ answers: simpleWill() })],
  ['GET', `/wills/drafts/${SOME_WILL}`, undefined],
  ['GET', `/wills/drafts/${SOME_WILL}/preview.pdf`, undefined],
  ['POST', `/wills/drafts/${SOME_WILL}/issue`, json({})],
  ['GET', `/wills/drafts/${SOME_WILL}/document.pdf`, undefined],
  ['GET', '/wills/anything-else', undefined],
];

beforeEach(() => {
  kv.stored.clear();
  kv.fails = false;
  limiter.charged.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
});

describe('the gate', () => {
  it.each(CLIENT_ROUTES)(
    'refuses a client on %s %s while the builder is off',
    async (_method, path, init) => {
      const { as, today, ask } = setUp(false);

      const response = await as(client).request(path, init);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'WILL_BUILDER_OFF' });
      expect(today).not.toHaveBeenCalled();
      expect(ask).not.toHaveBeenCalled();
      expect(limiter.charged).toEqual([]);
    },
  );

  it('lets a client assess their answers once the builder is on', async () => {
    const { as } = setUp(true);

    const response = await as(client).request('/wills/assess', json({ answers: simpleWill() }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ assessment: { canIssue: true } });
  });

  it('lets an admin through while the builder is off', async () => {
    const { as } = setUp(false);

    const response = await as(admin).request('/wills/assess', json({ answers: simpleWill() }));

    expect(response.status).toBe(200);
  });

  it('reads the setting on every request, so switching it off shuts a client out at once', async () => {
    const { as, setting } = setUp(true);
    const app = as(client);
    const assess = () => app.request('/wills/assess', json({ answers: simpleWill() }));

    expect((await assess()).status).toBe(200);
    setting.current = { ...setting.current, enabled: false };
    expect((await assess()).status).toBe(403);
  });

  it('refuses a caller the sign-in check let through without saying who they are', async () => {
    const { as, today } = setUp(true);
    const nobody: MiddlewareHandler = async (_c, next) => {
      await next();
    };

    const response = await as(nobody).request('/wills/assess', json({ answers: simpleWill() }));

    expect(response.status).toBe(401);
    expect(today).not.toHaveBeenCalled();
  });

  it('refuses a caller with no session before it reads the setting, with the real sign-in check', async () => {
    const setting = memorySetting(true);
    const read = vi.spyOn(setting, 'read');

    const response = await createWillsApp({ setting }).request(
      '/wills/assess',
      json({ answers: simpleWill() }),
    );

    expect(response.status).toBe(401);
    expect(read).not.toHaveBeenCalled();
  });

  it('answers 500, and lets nobody in, when the setting cannot be read', async () => {
    kv.fails = true;
    const app = createWillsApp({ guard: client, today: () => TODAY });

    const response = await app.request('/wills/assess', json({ answers: simpleWill() }));

    expect(response.status).toBe(500);
  });
});

describe('routes for admins whatever the setting says', () => {
  it.each([
    ['POST', '/wills/drafting/check', json({})],
    ['GET', '/wills/setting', undefined],
    ['POST', '/wills/setting', json({ enabled: false })],
  ] as Array<[string, string, RequestInit | undefined]>)(
    'refuses a client on %s %s with the builder on',
    async (_method, path, init) => {
      const { as, ask, setting, audit } = setUp(true);

      const response = await as(client).request(path, init);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'FORBIDDEN_ADMIN' });
      expect(ask).not.toHaveBeenCalled();
      expect(limiter.charged).toEqual([]);
      expect(setting.current.enabled).toBe(true);
      expect(audit).toEqual([]);
    },
  );

  it('still runs the drafting check for an admin', async () => {
    const { as, ask } = setUp(false);

    const response = await as(admin).request('/wills/drafting/check', json({}));

    expect(response.status).toBe(200);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe('GET /wills/status', () => {
  it.each([false, true])('tells a caller with no session that enabled is %s', async (enabled) => {
    const { as } = setUp(enabled);

    const response = await as(null).request('/wills/status');

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ enabled });
  });

  it('says nothing about who changed the setting, or when', async () => {
    const { as, setting } = setUp();
    await setting.write(true, ADMIN, new Date(NOW).toISOString());

    const body = await (await as(null).request('/wills/status')).json();

    expect(Object.keys(body)).toEqual(['enabled']);
  });
});

describe('the setting', () => {
  it('is off until an admin has switched it on', async () => {
    const { as } = setUp();

    const response = await as(admin).request('/wills/setting');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ enabled: false, updatedAt: null, updatedBy: null });
  });

  it('is switched on by an admin, with who and when, and written to the audit trail', async () => {
    const { as, setting, audit } = setUp();

    const response = await as(admin).request('/wills/setting', json({ enabled: true }));

    const saved = { enabled: true, updatedAt: '2026-12-12T08:00:00.000Z', updatedBy: ADMIN };
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(saved);
    expect(setting.current).toEqual(saved);
    expect(audit).toEqual([
      expect.objectContaining({
        actorId: ADMIN,
        category: 'configuration',
        action: 'will_builder_enabled',
        entityId: 'will_builder',
      }),
    ]);
  });

  it('is switched off again, which is written to the audit trail too', async () => {
    const { as, setting, audit } = setUp(true);

    const response = await as(admin).request('/wills/setting', json({ enabled: false }));

    expect(response.status).toBe(200);
    expect(setting.current.enabled).toBe(false);
    expect(audit.map((entry) => entry.action)).toEqual(['will_builder_disabled']);
  });

  it('writes nothing to the audit trail when the setting is saved as it already was', async () => {
    const { as, audit } = setUp(true);

    const response = await as(admin).request('/wills/setting', json({ enabled: true }));

    expect(response.status).toBe(200);
    expect(audit).toEqual([]);
  });

  it.each([
    ['no body', undefined],
    ['a word for the value', { enabled: 'true' }],
    ['a number for the value', { enabled: 1 }],
    ['another field', { on: true }],
  ])('refuses %s and changes nothing', async (_what, body) => {
    const { as, setting, audit } = setUp();

    const response = await as(admin).request(
      '/wills/setting',
      body === undefined ? { method: 'POST' } : json(body),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'INVALID_SETTING' });
    expect(setting.current).toEqual(WILL_BUILDER_OFF);
    expect(audit).toEqual([]);
  });

  it('is kept under one key in the key-value table, and read back from it', async () => {
    const app = createWillsApp({ guard: admin, record: () => {}, now: () => NOW });

    await app.request('/wills/setting', json({ enabled: true }));

    expect(kv.stored.get(WILL_BUILDER_SETTING_KEY)).toEqual({
      enabled: true,
      updatedAt: '2026-12-12T08:00:00.000Z',
      updatedBy: ADMIN,
    });
    expect(await (await app.request('/wills/status')).json()).toEqual({ enabled: true });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a word', 'on'],
    ['true by itself', true],
    ['a word for enabled', { enabled: 'yes' }],
    ['no enabled', { updatedBy: ADMIN }],
  ])('reads %s in the table as off', (_what, stored) => {
    expect(readSetting(stored)).toEqual(WILL_BUILDER_OFF);
  });

  it('reads a saved value whose other fields are missing', () => {
    expect(readSetting({ enabled: true })).toEqual({
      enabled: true,
      updatedAt: null,
      updatedBy: null,
    });
  });
});
