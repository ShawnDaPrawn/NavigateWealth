/**
 * POST /wills/draft: who may ask for a draft, what they get, and what they are
 * told when there is none.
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

import { createWillsApp } from '../app';
import { ClaudeAnswerError, ClaudeRequestError, type AskClaude } from '../claude';
import { DRAFT_TIME_LIMIT_MS } from '../draft-route';

const allow: MiddlewareHandler = async (_c, next) => {
  await next();
};

/** Drafts a paragraph that passes the check for every item, and passes every review. */
function drafter() {
  const answers = simpleWill();
  const items = planWill(answers, assessWill(answers, TODAY)).clauses.flatMap((clause) =>
    clause.kind === 'drafted' ? clause.items : [],
  );
  const ask = vi.fn<AskClaude>(async (question) => {
    // A request names each item by its place in the will: item-1, item-2, ...
    const labels = [...question.user.matchAll(/^Item id: (\S+)$/gm)].map((match) => match[1]);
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
  return ask;
}

/** `guard: null` leaves the real guard in place. */
function appThat(ask: AskClaude, guard: MiddlewareHandler | null = allow) {
  const finishBy: number[] = [];
  const app = createWillsApp({
    guard: guard ?? undefined,
    today: () => TODAY,
    askFor: (time) => {
      finishBy.push(time);
      return ask;
    },
  });
  return { app, finishBy };
}

function draft(app: ReturnType<typeof createWillsApp>, body: unknown) {
  return app.request('/wills/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  denoEnv.clear();
  recorded.issues.length = 0;
  limiter.allowed = true;
  limiter.charged.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
});

describe('POST /wills/draft', () => {
  it('returns the will written out, and meters the request', async () => {
    const ask = drafter();
    const { app, finishBy } = appThat(ask);
    const before = Date.now();

    const response = await draft(app, { answers: simpleWill() });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe('ready');
    expect(body.will.title).toBe('Last Will and Testament');
    expect(JSON.stringify(body.will)).toContain('Lerato Mokoena');
    expect(JSON.stringify(body.will)).not.toMatch(/\[\[|\]\]/);
    expect(limiter.charged).toContain('ai_daily_ip');
    expect(finishBy[0]).toBeGreaterThanOrEqual(before + DRAFT_TIME_LIMIT_MS);
    // The platform ends a request that has sent nothing for 150 seconds.
    expect(DRAFT_TIME_LIMIT_MS).toBeLessThan(150_000);
  });

  it('says what blocks the will, and asks no model, when the answers have a blocker', async () => {
    const ask = drafter();
    const answers = simpleWill();
    answers.residue.heirs = [{ personId: 'sister', sharePercent: 60 }];

    const response = await draft(appThat(ask).app, { answers });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'blocked',
      assessment: { canIssue: false },
    });
    expect(ask).not.toHaveBeenCalled();
  });

  it('refuses a caller with no session before anything is metered or asked', async () => {
    const ask = drafter();

    const response = await draft(appThat(ask, null).app, { answers: simpleWill() });

    expect(response.status).toBe(401);
    expect(limiter.charged).toHaveLength(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it('refuses a caller who has used their allowance', async () => {
    limiter.allowed = false;
    const ask = drafter();

    const response = await draft(appThat(ask).app, { answers: simpleWill() });

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'AI_USAGE_LIMIT' });
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    ['answers of the wrong shape', { answers: { schemaVersion: 1 } }, 'INVALID_ANSWERS'],
    ['no answers', {}, 'INVALID_ANSWERS'],
    ['a body that is not JSON', '{nope', 'INVALID_JSON'],
  ])('refuses %s without asking a model', async (_what, body, code) => {
    const ask = drafter();

    const response = await draft(appThat(ask).app, body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    [new ClaudeRequestError('not_configured', 'sk-ant-secret'), 503, 'AI_NOT_CONFIGURED'],
    [new ClaudeRequestError('model_unavailable', 'sk-ant-secret'), 502, 'AI_MODEL_UNAVAILABLE'],
    [new ClaudeRequestError('busy', 'sk-ant-secret'), 503, 'AI_BUSY'],
    [new ClaudeRequestError('too_slow', 'sk-ant-secret'), 504, 'AI_TOO_SLOW'],
    [new ClaudeRequestError('unavailable', 'sk-ant-secret'), 502, 'AI_UNAVAILABLE'],
    [new ClaudeAnswerError('declined', 'sk-ant-secret'), 502, 'AI_ANSWER_UNUSABLE'],
  ])('tells the caller $problem as a code, and records it', async (error, status, code) => {
    const ask: AskClaude = async () => {
      throw error;
    };

    const response = await draft(appThat(ask).app, { answers: simpleWill() });

    expect(response.status).toBe(status);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ code });
    expect(text).not.toContain('sk-ant-secret');
    expect(recorded.issues).toHaveLength(1);
    expect(JSON.stringify(recorded.issues)).not.toContain('sk-ant-secret');
  });

  it('says drafting is not set up when the function has no key', async () => {
    const app = createWillsApp({ guard: allow, today: () => TODAY });

    const response = await draft(app, { answers: simpleWill() });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'AI_NOT_CONFIGURED' });
  });

  it('lets a fault of our own become a recorded 500, not a provider error', async () => {
    const ask: AskClaude = async () => {
      throw new Error('a bug in the drafting code');
    };

    const response = await draft(appThat(ask).app, { answers: simpleWill() });

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('a bug in the drafting code');
    expect(recorded.issues).toHaveLength(1);
  });
});
