/**
 * POST /wills/drafts and GET /wills/drafts/:id: a draft is asked for, runs
 * after the response, and is read back by the person it belongs to.
 *
 * Run: npx vitest run src/supabase/functions/wills
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiddlewareHandler } from 'hono';

import { assessWill, planWill } from '../../../../shared/wills/index';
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
const limiter = vi.hoisted(() => ({ allowed: true, charged: [] as string[] }));

vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async (issue: Record<string, unknown>) => {
    recorded.issues.push(issue);
  }),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));

vi.mock('../../server/kv_store.tsx', () => ({ get: vi.fn(async () => null) }));

vi.mock('../../server/rateLimiter.ts', () => ({
  checkRateLimit: vi.fn(async (_id: string, action: string) => {
    limiter.charged.push(action);
    return { allowed: limiter.allowed, remaining: 1, resetAt: new Date(Date.now() + 60_000) };
  }),
}));

import { createWillsApp, WILLS_VERSION } from '../app';
import {
  ClaudeAnswerError,
  ClaudeRequestError,
  WILLS_MODEL_DEFAULT,
  type AskClaude,
} from '../claude';
import { DRAFT_ABANDONED_AFTER_MS, DRAFT_TIME_LIMIT_MS } from '../draft-job';
import { CLIENT_DRAFT_LIMIT, type DraftAllowance } from '../drafts-route';
import type { TellAdviser } from '../held-alert';
import type { StoredWill } from '../store';
import {
  memoryFiles,
  memorySetting,
  memoryStore,
  type MemorySetting,
  type MemoryStore,
} from './memory-store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER_CLIENT = '22222222-2222-4222-8222-222222222222';
const ADMIN = '99999999-9999-4999-8999-999999999999';

/** Stands in for the guard: says who the caller is, as the real one does. */
const signedInAs =
  (userId: string, role = 'client'): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('userRole', role);
    await next();
  };

const labelsIn = (user: string): string[] =>
  [...user.matchAll(/^Item id: (\S+)$/gm)].map((match) => match[1]);

/** Drafts a paragraph that passes the check for every item, and passes every review. */
function drafter() {
  const answers = simpleWill();
  const items = planWill(answers, assessWill(answers, TODAY)).clauses.flatMap((clause) =>
    clause.kind === 'drafted' ? clause.items : [],
  );
  return vi.fn<AskClaude>(async (question) => {
    const labels = labelsIn(question.user);
    if (question.purpose === 'review') {
      return question.read({
        items: labels.map((label) => ({ id: label, verdict: 'pass', problems: [] })),
      });
    }
    return question.read({
      items: labels.map((label) => {
        const item = items[Number(label.replace('item-', '')) - 1];
        return {
          id: label,
          paragraphs: [`I leave my estate to ${item.requiredTokens.join(' and ')}.`],
        };
      }),
    });
  });
}

interface Setup {
  ask?: AskClaude;
  /** `null` leaves the real guard in place. */
  guard?: MiddlewareHandler | null;
  store?: MemoryStore;
  /** Whether clients may use the builder. On, unless a test says otherwise. */
  setting?: MemorySetting;
  /** Counts a client's request for a draft. Allows it, unless a test says otherwise. */
  allowDraft?: (caller: string) => Promise<DraftAllowance>;
  /** Tells the adviser a will is held. Collects the will, unless a test says otherwise. */
  tellAdviser?: TellAdviser;
}

function setUp({
  ask = drafter(),
  guard = signedInAs(CLIENT),
  store,
  setting = memorySetting(true),
  allowDraft,
  tellAdviser,
}: Setup = {}) {
  const clock = { now: Date.now() };
  const wills = store ?? memoryStore(() => clock.now);
  const finishBy: number[] = [];
  const work: Promise<void>[] = [];
  const files = memoryFiles();
  const audit: Array<{ action: string; actorId: string }> = [];
  const told: StoredWill[] = [];
  // The model answers only once the test says the draft may run, so a test can
  // look at a will while it is still being drafted.
  let start = () => {};
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const held: AskClaude = async (question) => {
    await started;
    return ask(question);
  };
  const app = createWillsApp({
    guard: guard ?? undefined,
    today: () => TODAY,
    askFor: (time) => {
      finishBy.push(time);
      return held;
    },
    store: wills,
    files,
    setting,
    allowDraft,
    record: (entry) => audit.push(entry),
    afterResponse: (promise) => void work.push(promise),
    now: () => clock.now,
    tellAdviser:
      tellAdviser ??
      (async (will) => {
        told.push(will);
      }),
  });
  const as = (other: MiddlewareHandler) =>
    setUp({ ask, guard: other, store: wills, setting, allowDraft, tellAdviser }).app;
  const drafted = () => {
    start();
    return Promise.all(work);
  };
  return { app, ask, store: wills, files, setting, audit, finishBy, clock, as, drafted, told };
}

function post(app: ReturnType<typeof createWillsApp>, body: unknown) {
  return app.request('/wills/drafts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const read = (app: ReturnType<typeof createWillsApp>, id: string) =>
  app.request(`/wills/drafts/${id}`);

beforeEach(() => {
  denoEnv.clear();
  recorded.issues.length = 0;
  limiter.allowed = true;
  limiter.charged.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
});

describe('POST /wills/drafts', () => {
  it('stores the answers, answers at once, and drafts after the response', async () => {
    const { app, ask, store, finishBy, drafted } = setUp();
    const before = Date.now();

    const response = await post(app, { answers: simpleWill() });

    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body).toMatchObject({ status: 'drafting', assessment: { canIssue: true } });
    expect(body).not.toHaveProperty('will');
    // What the client typed is kept on the server and not sent back.
    expect(JSON.stringify(body)).not.toContain('8001015009087');
    expect(limiter.charged).toContain('ai_daily_ip');
    expect(store.rows.get(body.id)).toMatchObject({
      userId: CLIENT,
      createdBy: CLIENT,
      status: 'drafting',
      engineVersion: WILLS_VERSION,
      model: WILLS_MODEL_DEFAULT,
    });

    await drafted();

    expect(ask).toHaveBeenCalled();
    expect(finishBy[0]).toBeGreaterThanOrEqual(before + DRAFT_TIME_LIMIT_MS);
    // The platform stops a worker 400 seconds after it started.
    expect(DRAFT_TIME_LIMIT_MS).toBeLessThan(400_000);
    const stored = store.rows.get(body.id);
    expect(stored?.status).toBe('ready');
    expect(JSON.stringify(stored?.will)).toContain('Lerato Mokoena');
    expect(JSON.stringify(stored?.will)).not.toMatch(/\[\[|\]\]/);
  });

  it('refuses answers with a blocker: nothing is stored and no model is asked', async () => {
    const { app, ask, store } = setUp();
    const answers = simpleWill();
    answers.residue.heirs = [{ personId: 'sister', sharePercent: 60 }];

    const response = await post(app, { answers });

    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body).toMatchObject({ code: 'ANSWERS_BLOCKED', assessment: { canIssue: false } });
    expect(body.assessment.issues.map((issue: { code: string }) => issue.code)).toContain(
      'RESIDUE_NOT_100',
    );
    expect(store.rows.size).toBe(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it('refuses a caller with no session before anything is metered or stored', async () => {
    const { app, ask, store } = setUp({ guard: null });

    const response = await post(app, { answers: simpleWill() });

    expect(response.status).toBe(401);
    expect(limiter.charged).toHaveLength(0);
    expect(store.rows.size).toBe(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it('refuses a caller who has used their allowance', async () => {
    limiter.allowed = false;
    const { app, store } = setUp();

    const response = await post(app, { answers: simpleWill() });

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'AI_USAGE_LIMIT' });
    expect(store.rows.size).toBe(0);
  });

  it('counts a client’s request for a draft, by who they are', async () => {
    const counted: string[] = [];
    const allowDraft = async (caller: string) => {
      counted.push(caller);
      return { allowed: true, resetAt: new Date(Date.now() + 60_000) };
    };
    const { app } = setUp({ allowDraft });

    expect((await post(app, { answers: simpleWill() })).status).toBe(202);
    expect(counted).toEqual([`user:${CLIENT}`]);
  });

  it('refuses a client who has asked for as many drafts as a day allows', async () => {
    const setup = setUp({
      allowDraft: async () => ({
        allowed: false,
        resetAt: new Date(setup.clock.now + 3 * 60 * 60_000),
      }),
    });
    const { app, store, ask } = setup;

    const response = await post(app, { answers: simpleWill() });

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe(String(3 * 60 * 60));
    expect(await response.json()).toMatchObject({
      code: 'TOO_MANY_DRAFTS',
      retryAfterSeconds: 3 * 60 * 60,
    });
    expect(store.rows.size).toBe(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it('does not count a request whose answers cannot make a will', async () => {
    const allowDraft = vi.fn(async () => ({ allowed: true, resetAt: new Date() }));
    const { app } = setUp({ allowDraft });
    const blocked = simpleWill();
    blocked.residue.heirs = [{ personId: 'sister', sharePercent: 60 }];

    expect((await post(app, { answers: blocked })).status).toBe(422);
    expect((await post(app, { answers: { schemaVersion: 1 } })).status).toBe(400);
    expect(allowDraft).not.toHaveBeenCalled();
  });

  it('does not count an admin’s request against the client limit', async () => {
    const allowDraft = vi.fn(async () => ({ allowed: false, resetAt: new Date() }));
    const { app } = setUp({ guard: signedInAs(ADMIN, 'admin'), allowDraft });

    expect((await post(app, { answers: simpleWill(), forUserId: CLIENT })).status).toBe(202);
    expect(allowDraft).not.toHaveBeenCalled();
  });

  it('counts a client under its own name with the limiter, five a day', async () => {
    const { app } = setUp();

    await post(app, { answers: simpleWill() });

    expect(limiter.charged).toContain('WILL_DRAFT');
    expect(CLIENT_DRAFT_LIMIT).toEqual({
      maxAttempts: 5,
      windowMs: 24 * 60 * 60 * 1000,
      blockDurationMs: 24 * 60 * 60 * 1000,
    });
  });

  it.each([
    ['answers of the wrong shape', { answers: { schemaVersion: 1 } }, 'INVALID_ANSWERS'],
    ['no answers', {}, 'INVALID_ANSWERS'],
    ['a body that is not JSON', '{nope', 'INVALID_JSON'],
    [
      'a person who is not a user id',
      { answers: simpleWill(), forUserId: 'me' },
      'INVALID_USER_ID',
    ],
  ])('refuses %s and stores nothing', async (_what, body, code) => {
    const { app, store } = setUp();

    const response = await post(app, body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(store.rows.size).toBe(0);
  });

  it('lets an admin ask for a client’s will, and nobody else', async () => {
    const admin = setUp({ guard: signedInAs(ADMIN, 'admin') });
    const forClient = await post(admin.app, { answers: simpleWill(), forUserId: CLIENT });
    expect(forClient.status).toBe(202);
    const { id } = await forClient.json();
    expect(admin.store.rows.get(id)).toMatchObject({ userId: CLIENT, createdBy: ADMIN });

    const client = setUp();
    const forSomeoneElse = await post(client.app, {
      answers: simpleWill(),
      forUserId: OTHER_CLIENT,
    });
    expect(forSomeoneElse.status).toBe(403);
    expect(client.store.rows.size).toBe(0);

    // Naming yourself is not asking for someone else's.
    const forSelf = await post(client.app, { answers: simpleWill(), forUserId: CLIENT });
    expect(forSelf.status).toBe(202);
  });

  it('says so when the person has no account, and asks no model', async () => {
    const { app, ask, store } = setUp({ guard: signedInAs(ADMIN, 'admin') });
    store.unknownUsers.add(OTHER_CLIENT);

    const response = await post(app, { answers: simpleWill(), forUserId: OTHER_CLIENT });

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'UNKNOWN_USER' });
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('a draft that runs after the response', () => {
  it('stores a will the rules hold for an adviser as held', async () => {
    const { app, store, drafted } = setUp();
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;

    const { id } = await (await post(app, { answers })).json();
    await drafted();

    expect(store.rows.get(id)).toMatchObject({ status: 'held_for_review' });
    expect(store.rows.get(id)?.will).not.toBeNull();
  });

  it('tells the adviser once a held will is stored, and names whose it is', async () => {
    const { app, store, drafted, told } = setUp();
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;

    const { id } = await (await post(app, { answers })).json();
    expect(told).toHaveLength(0);
    await drafted();

    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ id, userId: CLIENT });
    expect(told[0].answers.testator.fullName).toBe(answers.testator.fullName);
    expect(store.rows.get(id)?.status).toBe('held_for_review');

    // An admin drafting for a client: it is still the client's adviser.
    const admin = setUp({ guard: signedInAs(ADMIN, 'admin'), store });
    const forClient = await post(admin.app, { answers, forUserId: OTHER_CLIENT });
    expect(forClient.status).toBe(202);
    await admin.drafted();
    expect(admin.told).toHaveLength(1);
    expect(admin.told[0]).toMatchObject({ userId: OTHER_CLIENT, createdBy: ADMIN });
  });

  it('tells nobody about a will that is ready, or that has no draft', async () => {
    const fails: AskClaude = async () => {
      throw new ClaudeRequestError('busy', 'busy');
    };
    const ready = setUp();
    await post(ready.app, { answers: simpleWill() });
    await ready.drafted();
    expect(ready.told).toHaveLength(0);

    const held = simpleWill();
    held.circumstances.hasForeignAssets = true;
    const failed = setUp({ ask: fails });
    await post(failed.app, { answers: held });
    await failed.drafted();
    expect(failed.told).toHaveLength(0);
  });

  it('tells nobody about a held draft that ended after it was given up on', async () => {
    const { app, store, clock, drafted, told } = setUp();
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;
    const { id } = await (await post(app, { answers })).json();

    clock.now += DRAFT_ABANDONED_AFTER_MS + 1_000;
    await read(app, id);
    await drafted();

    expect(store.rows.get(id)?.status).toBe('failed');
    expect(told).toHaveLength(0);
  });

  it('keeps the held will when telling the adviser fails', async () => {
    const { app, store, drafted } = setUp({
      tellAdviser: async () => {
        throw new Error('the mail server is away');
      },
    });
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;
    const { id } = await (await post(app, { answers })).json();

    await expect(drafted()).resolves.toBeDefined();
    expect(store.rows.get(id)?.status).toBe('held_for_review');
  });

  it('shows a held will to an admin, and not to its owner until an adviser has read it', async () => {
    const { app, as, drafted } = setUp();
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;
    const { id } = await (await post(app, { answers })).json();
    await drafted();

    const owner = await (await read(app, id)).json();
    expect(owner).toMatchObject({ status: 'held_for_review' });
    expect(owner).not.toHaveProperty('will');

    const admin = await (await read(as(signedInAs(ADMIN, 'admin')), id)).json();
    expect(admin.will.title).toBe('Last Will and Testament');
  });

  it('stores why there is no will when two drafts fail', async () => {
    const ask: AskClaude = async (question) =>
      question.read({
        items: labelsIn(question.user).map((label) => ({
          id: label,
          paragraphs: ['I leave everything I have to my family.'],
        })),
      });
    const { app, store, drafted } = setUp({ ask });

    const { id } = await (await post(app, { answers: simpleWill() })).json();
    await drafted();

    const stored = store.rows.get(id);
    expect(stored).toMatchObject({ status: 'needs_adviser', will: null });
    expect(stored?.findings?.[0]).toMatchObject({ itemId: 'residue', source: 'check' });
    expect(recorded.issues).toHaveLength(0);
  });

  it.each([
    [new ClaudeRequestError('not_configured', 'sk-ant-secret'), 'AI_NOT_CONFIGURED'],
    [new ClaudeRequestError('busy', 'sk-ant-secret'), 'AI_BUSY'],
    [new ClaudeRequestError('too_slow', 'sk-ant-secret'), 'AI_TOO_SLOW'],
    [new ClaudeAnswerError('declined', 'sk-ant-secret'), 'AI_ANSWER_UNUSABLE'],
  ])('stores Claude’s failure as a code, and records it', async (error, code) => {
    const ask: AskClaude = async () => {
      throw error;
    };
    const { app, store, drafted } = setUp({ ask });

    const { id } = await (await post(app, { answers: simpleWill() })).json();
    await drafted();

    expect(store.rows.get(id)).toMatchObject({ status: 'failed', failure: code, will: null });
    expect(recorded.issues).toHaveLength(1);
    expect(recorded.issues[0]).toMatchObject({ path: '/wills/drafts', userId: CLIENT });
    expect(String((recorded.issues[0].error as Error).message)).toContain(code);
    expect(String((recorded.issues[0].error as Error).message)).not.toContain('sk-ant-secret');
  });

  it('stores a fault of its own as failed, and records the fault itself', async () => {
    const ask: AskClaude = async () => {
      throw new TypeError('a bug in the will builder');
    };
    const { app, store, drafted } = setUp({ ask });

    const { id } = await (await post(app, { answers: simpleWill() })).json();
    await drafted();

    expect(store.rows.get(id)).toMatchObject({ status: 'failed', failure: 'DRAFT_FAILED' });
    expect((recorded.issues[0].error as Error).message).toBe('a bug in the will builder');
  });

  it('does not reject when the result cannot be stored', async () => {
    const { app, store, drafted } = setUp();
    store.finish = async () => {
      throw new Error('the database is away');
    };

    const { id } = await (await post(app, { answers: simpleWill() })).json();

    await expect(drafted()).resolves.toBeDefined();
    expect(store.rows.get(id)?.status).toBe('drafting');
  });
});

describe('GET /wills/drafts/:id', () => {
  it('shows the will to the person it belongs to, once drafted', async () => {
    const { app, drafted } = setUp();
    const { id } = await (await post(app, { answers: simpleWill() })).json();

    const during = await (await read(app, id)).json();
    expect(during).toMatchObject({ id, status: 'drafting', draftedAt: null });

    await drafted();
    const response = await read(app, id);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ id, status: 'ready', assessment: { canIssue: true } });
    expect(body.will.title).toBe('Last Will and Testament');
    expect(body.draftedAt).not.toBeNull();
    expect(body).not.toHaveProperty('answers');
    expect(body).not.toHaveProperty('findings');
    expect(body).not.toHaveProperty('failure');
  });

  it('is not there for anyone else, and is there for an admin', async () => {
    const { app, as, drafted } = setUp();
    const { id } = await (await post(app, { answers: simpleWill() })).json();
    await drafted();

    const stranger = await read(as(signedInAs(OTHER_CLIENT)), id);
    expect(stranger.status).toBe(404);
    expect(await stranger.json()).toMatchObject({ code: 'WILL_NOT_FOUND' });

    const admin = await read(as(signedInAs(ADMIN, 'super_admin')), id);
    expect(admin.status).toBe(200);
  });

  it.each([
    ['an id that is not one', 'not-a-uuid'],
    ['a will that does not exist', '00000000-0000-4000-8000-999999999999'],
  ])('answers 404 for %s', async (_what, id) => {
    const response = await read(setUp().app, id);

    expect(response.status).toBe(404);
  });

  it('refuses a caller with no session', async () => {
    const { app } = setUp({ guard: null });

    expect((await read(app, '00000000-0000-4000-8000-000000000001')).status).toBe(401);
    // The PDF of a will, issuing it and its document are behind the same check.
    const will = '/wills/drafts/00000000-0000-4000-8000-000000000001';
    expect((await app.request(`${will}/preview.pdf`)).status).toBe(401);
    expect((await app.request(`${will}/issue`, { method: 'POST' })).status).toBe(401);
    expect((await app.request(`${will}/document.pdf`)).status).toBe(401);
  });

  it('serves the drafted will as a PDF', async () => {
    const { app, drafted } = setUp();
    const { id } = await (await post(app, { answers: simpleWill() })).json();
    await drafted();

    const pdf = await app.request(`/wills/drafts/${id}/preview.pdf`);

    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('Content-Type')).toBe('application/pdf');
  });

  it('marks a draft whose worker was stopped as failed, and a late ending changes nothing', async () => {
    const { app, store, clock, drafted } = setUp();
    const { id } = await (await post(app, { answers: simpleWill() })).json();

    clock.now += DRAFT_ABANDONED_AFTER_MS - 1_000;
    expect(await (await read(app, id)).json()).toMatchObject({ status: 'drafting' });

    clock.now += 2_000;
    expect(await (await read(app, id)).json()).toMatchObject({
      status: 'failed',
      failure: 'DRAFT_ABANDONED',
    });

    // The worker was not stopped after all, and ends with a will.
    await drafted();
    expect(store.rows.get(id)).toMatchObject({
      status: 'failed',
      failure: 'DRAFT_ABANDONED',
      will: null,
    });
  });
});

describe('from answers to an issued will', () => {
  it('drafts, issues once, and then serves the stored document and no draft', async () => {
    const { app, files, audit, drafted } = setUp();
    const { id } = await (await post(app, { answers: simpleWill() })).json();
    await drafted();

    const issued = await app.request(`/wills/drafts/${id}/issue`, { method: 'POST' });
    expect(issued.status).toBe(201);
    const { issue } = await issued.json();
    expect(issue.code).toMatch(/^NW-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);

    // The will now reads as issued, with what was issued and not where it is kept.
    const shown = await (await read(app, id)).json();
    expect(shown).toMatchObject({ id, status: 'issued', issue });
    expect(shown.will.clauses.length).toBeGreaterThan(0);
    expect(Object.keys(shown.issue).sort()).toEqual([
      'bytes',
      'code',
      'issuedAt',
      'pages',
      'sha256',
    ]);

    const document = await app.request(`/wills/drafts/${id}/document.pdf`);
    expect(document.status).toBe(200);
    expect(new Uint8Array(await document.arrayBuffer())).toEqual([...files.stored.values()][0]);

    const preview = await app.request(`/wills/drafts/${id}/preview.pdf`);
    expect(preview.status).toBe(409);
    expect(await preview.json()).toMatchObject({ code: 'WILL_ISSUED' });

    expect(audit).toMatchObject([{ action: 'will_issued', actorId: CLIENT }]);
  });

  it('lets a person with no session check the issued will by its code and by its file', async () => {
    const { app, store, drafted } = setUp();
    const answers = simpleWill();
    const { id } = await (await post(app, { answers })).json();
    await drafted();
    const { issue } = await (
      await app.request(`/wills/drafts/${id}/issue`, { method: 'POST' })
    ).json();
    const file = new Uint8Array(
      await (await app.request(`/wills/drafts/${id}/document.pdf`)).arrayBuffer(),
    );
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
    const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');

    // The real guard, and no session: every other route here answers 401.
    const stranger = setUp({ guard: null, store }).app;
    const check = (body: unknown) =>
      stranger.request('/wills/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    limiter.charged.length = 0;

    const known = { code: issue.code, testator: answers.testator.fullName, pages: issue.pages };
    const byCode = await check({ code: issue.code.toLowerCase().replaceAll('-', ' ') });
    expect(byCode.status).toBe(200);
    expect(await byCode.json()).toMatchObject({ verified: true, matchedBy: 'code', will: known });
    expect(await (await check({ hash })).json()).toMatchObject({
      verified: true,
      matchedBy: 'file',
      will: known,
    });

    // One byte changed is another file.
    file[file.length - 1] ^= 1;
    const changed = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
    const changedHash = Array.from(changed, (byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(await (await check({ hash: changedHash })).json()).toEqual({ verified: false });

    expect(limiter.charged).toEqual(['WILL_VERIFY', 'WILL_VERIFY', 'WILL_VERIFY']);
    expect((await stranger.request(`/wills/drafts/${id}`)).status).toBe(401);
  });

  it('turns a person away from the public check once they are over its limit', async () => {
    const { app } = setUp({ guard: null });
    limiter.allowed = false;

    const response = await app.request('/wills/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'NW-0000-0000-0000' }),
    });

    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await response.json()).toMatchObject({ code: 'TOO_MANY_CHECKS' });
  });
});
