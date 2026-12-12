/**
 * What the portal needs to leave the questionnaire and come back to it:
 * unfinished answers kept for each person, the list of their wills, and one
 * draft running at a time.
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

vi.mock('../../server/kv_store.tsx', () => ({ get: vi.fn(async () => null) }));

const limiter = vi.hoisted(() => ({ charged: [] as string[] }));

vi.mock('../../server/rateLimiter.ts', () => ({
  checkRateLimit: vi.fn(async (_id: string, action: string) => {
    limiter.charged.push(action);
    return { allowed: true, remaining: 1, resetAt: new Date(Date.now() + 60_000) };
  }),
}));

import { createWillsApp } from '../app';
import type { AskClaude } from '../claude';
import { DRAFT_ABANDONED, DRAFT_ABANDONED_AFTER_MS } from '../draft-job';
import { WILLS_LISTED } from '../drafts-route';
import { SAVED_ANSWERS_LIMIT_BYTES } from '../saved-answers';
import { DraftInProgressError } from '../store';
import {
  memoryFiles,
  memorySavedAnswers,
  memorySetting,
  memoryStore,
  type MemoryStore,
} from './memory-store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER_CLIENT = '22222222-2222-4222-8222-222222222222';
const ADMIN = '99999999-9999-4999-8999-999999999999';
const START = Date.parse('2026-12-12T08:00:00.000Z');

/** Stands in for the sign-in check: says who the caller is, as the real one does. */
const signedInAs =
  (userId: string, role = 'client'): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('userRole', role);
    await next();
  };

const client = signedInAs(CLIENT);
const otherClient = signedInAs(OTHER_CLIENT);
const admin = signedInAs(ADMIN, 'admin');

function setUp({ enabled = true, wills }: { enabled?: boolean; wills?: MemoryStore } = {}) {
  const clock = { now: START };
  const store = wills ?? memoryStore(() => clock.now);
  const saved = memorySavedAnswers(() => clock.now);
  const allowDraft = vi.fn(async () => ({ allowed: true, resetAt: new Date(clock.now) }));
  // A model that never answers: a will asked for here stays `drafting`.
  const ask = vi.fn<AskClaude>(() => new Promise(() => {}));
  const as = (guard: MiddlewareHandler | null) =>
    createWillsApp({
      guard: guard ?? undefined,
      setting: memorySetting(enabled),
      today: () => TODAY,
      askFor: () => ask,
      store,
      saved,
      files: memoryFiles(),
      record: () => {},
      allowDraft,
      afterResponse: () => {},
      now: () => clock.now,
    });
  return { as, store, saved, clock, allowDraft };
}

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

/** Half a questionnaire: a name, and nothing the rules would accept. */
const UNFINISHED = {
  schemaVersion: 1,
  testator: { fullName: 'Ṋdivhuwo Mudau', idNumber: '' },
  people: [{ id: 'p1', fullName: '' }],
  step: 'family',
};

beforeEach(() => {
  limiter.charged.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
});

describe('unfinished answers', () => {
  it('has none for a person who has kept none', async () => {
    const { as } = setUp();

    const response = await as(client).request('/wills/answers');

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ answers: null, updatedAt: null });
  });

  it('keeps them as they were sent, half finished, and gives them back', async () => {
    const { as, saved } = setUp();
    const app = as(client);

    const kept = await app.request('/wills/answers', json({ answers: UNFINISHED }));

    expect(kept.status).toBe(200);
    expect(await kept.json()).toEqual({ updatedAt: '2026-12-12T08:00:00.000Z' });
    expect(saved.rows.get(CLIENT)?.answers).toEqual(UNFINISHED);
    expect(await (await app.request('/wills/answers')).json()).toEqual({
      answers: UNFINISHED,
      updatedAt: '2026-12-12T08:00:00.000Z',
    });
  });

  it('replaces what was kept, and does not merge into it', async () => {
    const { as, clock } = setUp();
    const app = as(client);
    await app.request('/wills/answers', json({ answers: UNFINISHED }));

    clock.now += 60_000;
    const later = { schemaVersion: 1, testator: { fullName: 'N. Mudau' } };
    await app.request('/wills/answers', json({ answers: later }));

    expect(await (await app.request('/wills/answers')).json()).toEqual({
      answers: later,
      updatedAt: '2026-12-12T08:01:00.000Z',
    });
  });

  it('keeps each person’s own, and shows them to nobody else', async () => {
    const { as, saved } = setUp();
    await as(client).request('/wills/answers', json({ answers: UNFINISHED }));

    expect(await (await as(otherClient).request('/wills/answers')).json()).toEqual({
      answers: null,
      updatedAt: null,
    });
    expect(await (await as(admin).request('/wills/answers')).json()).toEqual({
      answers: null,
      updatedAt: null,
    });

    await as(otherClient).request('/wills/answers', json({ answers: { schemaVersion: 1 } }));
    expect(saved.rows.get(CLIENT)?.answers).toEqual(UNFINISHED);
    expect([...saved.rows.keys()].sort()).toEqual([CLIENT, OTHER_CLIENT]);
  });

  it('takes no person from the request: a user id in the body or the address is ignored', async () => {
    const { as, saved } = setUp();

    await as(client).request(
      `/wills/answers?forUserId=${OTHER_CLIENT}`,
      json({ answers: UNFINISHED, forUserId: OTHER_CLIENT, userId: OTHER_CLIENT }),
    );

    expect([...saved.rows.keys()]).toEqual([CLIENT]);

    const read = await as(otherClient).request(`/wills/answers?forUserId=${CLIENT}`);
    expect(await read.json()).toEqual({ answers: null, updatedAt: null });
  });

  it('forgets them when asked to', async () => {
    const { as, saved } = setUp();
    const app = as(client);
    await app.request('/wills/answers', json({ answers: UNFINISHED }));

    const response = await app.request('/wills/answers', json({ answers: null }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ answers: null, updatedAt: null });
    expect(saved.rows.size).toBe(0);
  });

  it.each([
    ['a body that is not JSON', '{nope', 'INVALID_JSON'],
    ['a body with no answers', { step: 'family' }, 'INVALID_SAVED_ANSWERS'],
    ['a list', { answers: [UNFINISHED] }, 'INVALID_SAVED_ANSWERS'],
    ['a word', { answers: 'mine' }, 'INVALID_SAVED_ANSWERS'],
    ['a number', { answers: 1 }, 'INVALID_SAVED_ANSWERS'],
    ['answers with no version', { answers: { testator: {} } }, 'SAVED_ANSWERS_VERSION'],
    ['answers for another version', { answers: { schemaVersion: 2 } }, 'SAVED_ANSWERS_VERSION'],
  ])('refuses %s, and leaves what was kept as it was', async (_what, body, code) => {
    const { as, saved } = setUp();
    const app = as(client);
    await app.request('/wills/answers', json({ answers: UNFINISHED }));

    const response = await app.request('/wills/answers', json(body));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(saved.rows.get(CLIENT)?.answers).toEqual(UNFINISHED);
  });

  it('refuses answers larger than a questionnaire could be, by what would be stored', async () => {
    const { as, saved } = setUp();
    const app = as(client);
    // 'ṱ' is one letter and three bytes: the count is of bytes, not letters.
    const fits = { schemaVersion: 1, note: 'ṱ'.repeat(SAVED_ANSWERS_LIMIT_BYTES / 3 - 20) };
    const huge = { schemaVersion: 1, note: 'ṱ'.repeat(SAVED_ANSWERS_LIMIT_BYTES / 3) };

    expect((await app.request('/wills/answers', json({ answers: fits }))).status).toBe(200);
    const response = await app.request('/wills/answers', json({ answers: huge }));

    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'SAVED_ANSWERS_TOO_LARGE' });
    expect(saved.rows.get(CLIENT)?.answers).toEqual(fits);
  });

  it.each([
    ['GET', undefined],
    ['POST', json({ answers: UNFINISHED })],
  ] as Array<[string, RequestInit | undefined]>)(
    'refuses a client on %s while the builder is off, and keeps nothing',
    async (_method, init) => {
      const { as, saved } = setUp({ enabled: false });

      const response = await as(client).request('/wills/answers', init);

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'WILL_BUILDER_OFF' });
      expect(saved.rows.size).toBe(0);
    },
  );

  it('refuses a caller with no session, with the real sign-in check', async () => {
    const { as, saved } = setUp();

    expect((await as(null).request('/wills/answers')).status).toBe(401);
    expect((await as(null).request('/wills/answers', json({ answers: UNFINISHED }))).status).toBe(
      401,
    );
    expect(saved.rows.size).toBe(0);
  });
});

describe('GET /wills/drafts', () => {
  const draftFor = async (store: MemoryStore, userId: string, minutesIn: number) => {
    const will = await store.create({
      userId,
      createdBy: userId,
      answers: simpleWill(),
      assessment: { complexity: 'simple', canIssue: true, heldForReview: false, issues: [] },
      engineVersion: 'test',
      model: 'test',
    });
    const createdAt = new Date(START + minutesIn * 60_000).toISOString();
    store.rows.set(will.id, { ...store.rows.get(will.id)!, createdAt });
    await store.finish(will.id, { status: 'failed', failure: 'AI_TOO_SLOW' });
    return will.id;
  };

  it('is empty for a person with no wills', async () => {
    const { as } = setUp();

    const response = await as(client).request('/wills/drafts');

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ wills: [] });
  });

  it('lists a person’s own wills, newest first, with nothing of their text or answers', async () => {
    const { as, store } = setUp();
    const first = await draftFor(store, CLIENT, 0);
    const second = await draftFor(store, CLIENT, 10);
    await draftFor(store, OTHER_CLIENT, 5);

    const body = await (await as(client).request('/wills/drafts')).json();

    expect(body.wills.map((will: { id: string }) => will.id)).toEqual([second, first]);
    expect(Object.keys(body.wills[0]).sort()).toEqual([
      'complexity',
      'createdAt',
      'draftedAt',
      'failure',
      'id',
      'status',
    ]);
    expect(body.wills[0]).toMatchObject({
      status: 'failed',
      failure: 'AI_TOO_SLOW',
      complexity: 'simple',
    });
  });

  it('lists an admin’s own, not everybody’s', async () => {
    const { as, store } = setUp();
    await draftFor(store, CLIENT, 0);

    expect(await (await as(admin).request('/wills/drafts')).json()).toEqual({ wills: [] });
  });

  it(`gives the newest ${WILLS_LISTED} and no more`, async () => {
    const { as, store } = setUp();
    for (let made = 0; made < WILLS_LISTED + 3; made += 1) await draftFor(store, CLIENT, made);

    const body = await (await as(client).request('/wills/drafts')).json();

    expect(body.wills).toHaveLength(WILLS_LISTED);
  });

  it('refuses a client while the builder is off', async () => {
    const { as } = setUp({ enabled: false });

    expect((await as(client).request('/wills/drafts')).status).toBe(403);
  });
});

describe('one draft at a time', () => {
  const ask = (app: ReturnType<typeof createWillsApp>, body: object = {}) =>
    app.request('/wills/drafts', json({ answers: simpleWill(), ...body }));

  it('answers a second request with the draft that is already running', async () => {
    const { as, store, allowDraft } = setUp();
    const app = as(client);
    const first = await (await ask(app)).json();

    const second = await ask(app);

    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({
      code: 'WILL_DRAFT_IN_PROGRESS',
      willId: first.id,
    });
    expect(store.rows.size).toBe(1);
    // The second request was not counted against the client's day.
    expect(allowDraft).toHaveBeenCalledTimes(1);
  });

  it('is one for each person: another person’s draft is not in the way', async () => {
    const { as } = setUp();
    await ask(as(client));

    expect((await ask(as(otherClient))).status).toBe(202);
  });

  it('holds an admin drafting for a client to the same rule', async () => {
    const { as } = setUp();
    const first = await (await ask(as(client))).json();

    const response = await ask(as(admin), { forUserId: CLIENT });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ willId: first.id });
  });

  it('lets the next draft start once the first has ended', async () => {
    const { as, store } = setUp();
    const app = as(client);
    const first = await (await ask(app)).json();
    await store.finish(first.id, { status: 'failed', failure: 'AI_TOO_SLOW' });

    expect((await ask(app)).status).toBe(202);
  });

  it('does not let a draft whose worker was stopped stand in the way for ever', async () => {
    const { as, store, clock } = setUp();
    const app = as(client);
    const first = await (await ask(app)).json();

    clock.now += DRAFT_ABANDONED_AFTER_MS;
    expect((await ask(app)).status).toBe(409);

    clock.now += 1;
    const next = await ask(app);

    expect(next.status).toBe(202);
    expect(store.rows.get(first.id)).toMatchObject({ status: 'failed', failure: DRAFT_ABANDONED });
    expect((await next.json()).id).not.toBe(first.id);
  });

  it('clears a client’s stopped draft for an admin drafting for them, too', async () => {
    const { as, store, clock } = setUp();
    const first = await (await ask(as(client))).json();
    clock.now += DRAFT_ABANDONED_AFTER_MS + 1;

    const response = await ask(as(admin), { forUserId: CLIENT });

    expect(response.status).toBe(202);
    expect(store.rows.get(first.id)).toMatchObject({ status: 'failed', failure: DRAFT_ABANDONED });
  });

  it('answers with the other draft when two requests arrive together', async () => {
    // The look finds nothing, and the table then refuses the second row.
    const wills = memoryStore(() => START);
    const create = wills.create;
    let looked = 0;
    const racing: MemoryStore = {
      ...wills,
      async draftingFor(userId) {
        looked += 1;
        return looked === 2 ? null : wills.draftingFor(userId);
      },
      create,
    };
    const { as } = setUp({ wills: racing });
    const app = as(client);
    const first = await (await ask(app)).json();

    const second = await ask(app);

    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({
      code: 'WILL_DRAFT_IN_PROGRESS',
      willId: first.id,
    });
    expect(wills.rows.size).toBe(1);
  });

  it('the store refuses a second draft for the same person', async () => {
    const wills = memoryStore(() => START);
    const will = {
      userId: CLIENT,
      createdBy: CLIENT,
      answers: simpleWill(),
      assessment: {
        complexity: 'simple' as const,
        canIssue: true,
        heldForReview: false,
        issues: [],
      },
      engineVersion: 'test',
      model: 'test',
    };
    await wills.create(will);

    await expect(wills.create(will)).rejects.toBeInstanceOf(DraftInProgressError);
  });
});
