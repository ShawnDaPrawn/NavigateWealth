/**
 * The `wills` function's app: who it answers, what it refuses, and what it
 * says about a set of answers.
 *
 * Run: npx vitest run src/supabase/functions/wills
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiddlewareHandler } from 'hono';

import { simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';

const denoEnv = new Map<string, string>();

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: (key: string) => denoEnv.get(key) } });
});

vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});

const recorded = vi.hoisted(() => ({ issues: [] as Array<Record<string, unknown>> }));

vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async (issue: Record<string, unknown>) => {
    recorded.issues.push(issue);
  }),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));

vi.mock('../../server/kv_store.tsx', () => ({ get: vi.fn(async () => null) }));

import { createWillsApp, WILLS_BODY_LIMIT_BYTES, WILLS_VERSION } from '../app';
import { memoryStore } from './memory-store';

/** Stands in for the sign-in check: the caller is a signed-in admin. */
const allow: MiddlewareHandler = async (c, next) => {
  c.set('userId', '99999999-9999-4999-8999-999999999999');
  c.set('userRole', 'admin');
  await next();
};

function assess(app: ReturnType<typeof createWillsApp>, body: unknown, headers = {}) {
  return app.request('/wills/assess', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  denoEnv.clear();
  recorded.issues.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('health', () => {
  it('answers without a session, and says which function it is', async () => {
    const response = await createWillsApp().request('/wills/health');

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'healthy',
      service: 'wills',
      version: WILLS_VERSION,
    });
  });

  it('gives every response a request id, and keeps one that looks like ours', async () => {
    const app = createWillsApp();

    const fresh = await app.request('/wills/health');
    expect(fresh.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);

    const kept = await app.request('/wills/health', {
      headers: { 'x-request-id': 'abc12345-from-the-browser' },
    });
    expect(kept.headers.get('x-request-id')).toBe('abc12345-from-the-browser');

    const replaced = await app.request('/wills/health', {
      headers: { 'x-request-id': 'bad id\twith spaces' },
    });
    expect(replaced.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('who may call it', () => {
  it('refuses a caller with no session, with the real guard', async () => {
    const response = await assess(createWillsApp(), { answers: simpleWill() });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'AUTH_REQUIRED' });
  });

  it('puts the guard in front of every route but health, known or not', async () => {
    const app = createWillsApp();

    expect((await app.request('/wills/anything-else')).status).toBe(401);
    expect((await app.request('/wills/assess')).status).toBe(401);
  });

  it('does not run a route the guard turned away', async () => {
    const today = vi.fn(() => TODAY);
    const forbid: MiddlewareHandler = async (c) => c.json({ code: 'FORBIDDEN_ADMIN' }, 403);

    const response = await assess(createWillsApp({ guard: forbid, today }), {
      answers: simpleWill(),
    });

    expect(response.status).toBe(403);
    expect(today).not.toHaveBeenCalled();
  });

  it('puts the guard in front of the adviser’s list, and lists for an admin', async () => {
    expect((await createWillsApp().request('/wills/review')).status).toBe(401);

    const response = await createWillsApp({ guard: allow, store: memoryStore() }).request(
      '/wills/review',
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ wills: [] });
  });

  it('answers 404 outside its own prefix', async () => {
    const response = await createWillsApp({ guard: allow }).request('/make-server-91ed8379/health');

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('POST /wills/assess', () => {
  const app = () => createWillsApp({ guard: allow, today: () => TODAY });

  it('passes a sound, simple will', async () => {
    const response = await assess(app(), { answers: simpleWill() });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      assessment: { complexity: 'simple', canIssue: true, heldForReview: false, issues: [] },
    });
  });

  it('names the blocker when the answers cannot make a will', async () => {
    const answers = simpleWill();
    answers.residue.heirs = [{ personId: 'sister', sharePercent: 60 }];

    const response = await assess(app(), { answers });
    const { assessment } = await response.json();

    expect(response.status).toBe(200);
    expect(assessment.canIssue).toBe(false);
    expect(assessment.issues).toContainEqual(
      expect.objectContaining({ code: 'RESIDUE_NOT_100', severity: 'blocker' }),
    );
  });

  it('assesses on the day it is given: a testator who turns 16 tomorrow cannot sign today', async () => {
    const answers = simpleWill();
    answers.testator = { ...answers.testator, idType: 'passport', idNumber: 'A1234567' };
    answers.testator.dateOfBirth = '2010-12-12';
    const on = (day: string) =>
      assess(createWillsApp({ guard: allow, today: () => day }), { answers }).then((response) =>
        response.json(),
      );

    expect((await on('2026-12-11')).assessment.canIssue).toBe(false);
    expect((await on('2026-12-12')).assessment.canIssue).toBe(true);
  });

  it('says where the answers are the wrong shape, and assesses nothing', async () => {
    const answers = { ...simpleWill(), people: [{ id: 'sister' }] };

    const response = await assess(app(), { answers });
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.code).toBe('INVALID_ANSWERS');
    expect(body.errors.map((error: { path: string }) => error.path)).toContain('people.0.fullName');
    expect(body).not.toHaveProperty('assessment');
  });

  it('refuses a body with no answers, and a body that is not JSON', async () => {
    const empty = await assess(app(), {});
    expect(empty.status).toBe(400);
    expect((await empty.json()).code).toBe('INVALID_ANSWERS');

    const garbled = await assess(app(), '{"answers":');
    expect(garbled.status).toBe(400);
    expect((await garbled.json()).code).toBe('INVALID_JSON');
  });

  it('refuses a body larger than a questionnaire could be, before reading it', async () => {
    const response = await assess(
      app(),
      { answers: simpleWill() },
      { 'content-length': String(WILLS_BODY_LIMIT_BYTES + 1) },
    );

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });
});

describe('when something breaks', () => {
  it('answers 500 without the error text, keeps the request id, and records it once', async () => {
    const app = createWillsApp({
      guard: allow,
      today: () => {
        throw new Error('the clock fell over');
      },
    });

    const response = await assess(app, { answers: simpleWill() });
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(body).toContain('INTERNAL_ERROR');
    expect(body).not.toContain('the clock fell over');
    expect(response.headers.get('x-request-id')).toBeTruthy();
    expect(response.headers.get('x-nw-issue-recorded')).toBeNull();
    expect(recorded.issues).toHaveLength(1);
    expect(recorded.issues[0]).toMatchObject({
      path: '/wills/assess',
      method: 'POST',
      statusCode: 500,
      requestId: response.headers.get('x-request-id'),
    });
    expect((recorded.issues[0].error as Error).message).toBe('the clock fell over');
  });

  it('records nothing for a refusal', async () => {
    await assess(createWillsApp(), { answers: simpleWill() });
    await assess(createWillsApp({ guard: allow, today: () => TODAY }), {});

    expect(recorded.issues).toHaveLength(0);
  });
});

describe('CORS', () => {
  const preflight = (origin: string) =>
    createWillsApp().request('/wills/assess', {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });

  it('answers the origins the main function answers, and no other', async () => {
    denoEnv.set('NW_ALLOWED_ORIGINS', 'https://www.navigatewealth.co');

    const ours = await preflight('https://www.navigatewealth.co');
    expect(ours.headers.get('access-control-allow-origin')).toBe('https://www.navigatewealth.co');
    expect(ours.headers.get('access-control-allow-headers')).toContain('Authorization');

    const app = await preflight('capacitor://localhost');
    expect(app.headers.get('access-control-allow-origin')).toBe('capacitor://localhost');

    const theirs = await preflight('https://elsewhere.example');
    expect(theirs.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('reflects the origin when the allow-list is not set, as the main function does', async () => {
    const response = await preflight('https://preview.example');

    expect(response.headers.get('access-control-allow-origin')).toBe('https://preview.example');
  });
});
