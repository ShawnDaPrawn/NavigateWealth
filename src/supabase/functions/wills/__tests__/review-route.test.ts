/**
 * GET /wills/review: the wills held for an adviser, for an admin to read and
 * release. A client never sees the list, whatever the setting says.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/review-route.test.ts
 */
import { Hono, type MiddlewareHandler } from 'hono';
import { describe, expect, it } from 'vitest';

import { assessWill, type WillAnswers, type WrittenWill } from '../../../../shared/wills/index';
import { bequest, simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';
import { registerReviewRoute, REVIEW_LISTED } from '../review-route';
import type { DraftResult } from '../store';
import { memoryStore } from './memory-store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const OTHER_CLIENT = '22222222-2222-4222-8222-222222222222';
const ADMIN = '99999999-9999-4999-8999-999999999999';

const signedInAs =
  (userId: string, role = 'client'): MiddlewareHandler =>
  async (c, next) => {
    c.set('userId', userId);
    c.set('userRole', role);
    await next();
  };

const WRITTEN = {
  title: 'Last Will and Testament',
  opening: 'I,',
  clauses: [],
} as unknown as WrittenWill;

/** Answers the rules hold for an adviser: a business interest is left. */
function heldAnswers(fullName: string): WillAnswers {
  const answers = simpleWill({ bequests: [bequest({ type: 'business_interest' })] });
  answers.testator.fullName = fullName;
  return answers;
}

function setUp() {
  let clock = Date.parse('2026-12-12T08:00:00Z');
  const store = memoryStore(() => clock);

  /** A will for this person that ended the way the test says, an hour after the last. */
  async function stored(userId: string, answers: WillAnswers, result: DraftResult) {
    clock += 60 * 60 * 1000;
    const assessment = assessWill(answers, TODAY);
    const { id } = await store.create({
      userId,
      createdBy: userId,
      answers,
      assessment: {
        complexity: assessment.complexity,
        canIssue: assessment.canIssue,
        heldForReview: assessment.heldForReview,
        issues: assessment.issues,
      },
      engineVersion: 'test',
      model: 'test',
    });
    await store.finish(id, result);
    return id;
  }

  const askAs = (guard: MiddlewareHandler) => {
    const app = new Hono();
    app.use('/wills/*', guard);
    registerReviewRoute(app, { store });
    return app.request('/wills/review');
  };

  return { store, stored, askAs };
}

describe('GET /wills/review', () => {
  it('lists every client’s will that waits for an adviser, the longest waiting first', async () => {
    const { stored, askAs } = setUp();
    const first = await stored(CLIENT, heldAnswers('Anna Held'), {
      status: 'held_for_review',
      will: WRITTEN,
    });
    await stored(OTHER_CLIENT, simpleWill(), { status: 'ready', will: WRITTEN });
    const second = await stored(OTHER_CLIENT, heldAnswers('Ben Held'), {
      status: 'held_for_review',
      will: WRITTEN,
    });

    const response = await askAs(signedInAs(ADMIN, 'admin'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = (await response.json()) as {
      wills: Array<{
        id: string;
        userId: string;
        name: string;
        complexity: string;
        reasons: Array<{ code: string; severity: string; title: string }>;
        draftedAt: string;
      }>;
    };
    expect(body.wills.map((will) => [will.id, will.userId, will.name])).toEqual([
      [first, CLIENT, 'Anna Held'],
      [second, OTHER_CLIENT, 'Ben Held'],
    ]);
    expect(body.wills[0].complexity).toBe('complex');
    expect(body.wills[0].draftedAt).toBe('2026-12-12T09:00:00.000Z');
    // Why it waits, and nothing else the rules said about the answers.
    expect(body.wills[0].reasons.map((reason) => reason.code)).toEqual(['BUSINESS_INTEREST']);
    expect(body.wills[0].reasons.every((reason) => reason.severity === 'review')).toBe(true);
  });

  it('shows nothing of the will’s text or the answers', async () => {
    const { stored, askAs } = setUp();
    await stored(CLIENT, heldAnswers('Anna Held'), { status: 'held_for_review', will: WRITTEN });

    const body = await (await askAs(signedInAs(ADMIN, 'admin'))).json();

    expect(Object.keys(body.wills[0]).sort()).toEqual(
      ['complexity', 'createdAt', 'draftedAt', 'id', 'name', 'reasons', 'userId'].sort(),
    );
  });

  it('is an empty list when no will waits', async () => {
    const { stored, askAs } = setUp();
    await stored(CLIENT, simpleWill(), { status: 'ready', will: WRITTEN });

    expect(await (await askAs(signedInAs(ADMIN, 'admin'))).json()).toEqual({ wills: [] });
  });

  it('lists no more than it says it will', async () => {
    const { store, askAs } = setUp();
    const asked: number[] = [];
    const listHeld = store.listHeld.bind(store);
    store.listHeld = (limit) => {
      asked.push(limit);
      return listHeld(limit);
    };

    await askAs(signedInAs(ADMIN, 'admin'));

    expect(asked).toEqual([REVIEW_LISTED]);
  });

  it('refuses a client, even one whose own will waits', async () => {
    const { stored, askAs } = setUp();
    await stored(CLIENT, heldAnswers('Anna Held'), { status: 'held_for_review', will: WRITTEN });

    const response = await askAs(signedInAs(CLIENT));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'FORBIDDEN_ADMIN' });
  });
});

describe('the store’s list of held wills', () => {
  it('holds only wills held for an adviser, oldest draft first, up to the limit', async () => {
    const { store, stored } = setUp();
    const ids: string[] = [];
    for (const name of ['One', 'Two', 'Three']) {
      ids.push(
        await stored(CLIENT, heldAnswers(name), { status: 'held_for_review', will: WRITTEN }),
      );
      await stored(OTHER_CLIENT, simpleWill(), { status: 'failed', failure: 'AI_TOO_SLOW' });
    }

    expect((await store.listHeld(2)).map((will) => will.id)).toEqual(ids.slice(0, 2));
  });
});
