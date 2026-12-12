/**
 * POST /wills/drafting/check: whether Claude answers, who may ask, and what a
 * caller is told about each way it can fail.
 *
 * Run: npx vitest run src/supabase/functions/wills
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiddlewareHandler } from 'hono';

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
import { CHECK_TIME_LIMIT_MS } from '../check-route';
import {
  ClaudeAnswerError,
  ClaudeRequestError,
  WILLS_MODEL_DEFAULT,
  type AskClaude,
} from '../claude';

/** Stands in for the sign-in check: the caller is a signed-in admin. */
const allow: MiddlewareHandler = async (c, next) => {
  c.set('userId', '99999999-9999-4999-8999-999999999999');
  c.set('userRole', 'admin');
  await next();
};

/** `guard: null` leaves the real guard in place. */
function appThat(ask: AskClaude, guard: MiddlewareHandler | null = allow) {
  const finishBy: number[] = [];
  const app = createWillsApp({
    guard: guard ?? undefined,
    askFor: (time) => {
      finishBy.push(time);
      return ask;
    },
  });
  return { app, finishBy };
}

const check = (app: ReturnType<typeof createWillsApp>) =>
  app.request('/wills/drafting/check', { method: 'POST' });

beforeEach(() => {
  denoEnv.clear();
  recorded.issues.length = 0;
  limiter.allowed = true;
  limiter.charged.length = 0;
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
});

describe('POST /wills/drafting/check', () => {
  it('asks one question about nobody, and says the model answered', async () => {
    const ask = vi.fn<AskClaude>(async (question) => question.read({ ready: true }));
    const { app, finishBy } = appThat(ask);
    const before = Date.now();

    const response = await check(app);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ready: true, model: WILLS_MODEL_DEFAULT });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toMatchObject({ purpose: 'check', user: 'Are you ready?' });
    expect(finishBy[0]).toBeGreaterThanOrEqual(before + CHECK_TIME_LIMIT_MS);
    expect(limiter.charged).toContain('ai_daily_ip');
  });

  it('names the model an operator has chosen', async () => {
    denoEnv.set('WILLS_CLAUDE_MODEL', 'some-other-model');
    const ask: AskClaude = async (question) => question.read({ ready: true });

    const response = await check(appThat(ask).app);

    expect(await response.json()).toMatchObject({ model: 'some-other-model' });
  });

  it('refuses a caller with no session before anything is metered or asked', async () => {
    const ask = vi.fn<AskClaude>(async (question) => question.read({ ready: true }));

    const response = await check(appThat(ask, null).app);

    expect(response.status).toBe(401);
    expect(limiter.charged).toHaveLength(0);
    expect(ask).not.toHaveBeenCalled();
  });

  it('refuses a caller who has used their allowance', async () => {
    limiter.allowed = false;
    const ask = vi.fn<AskClaude>(async (question) => question.read({ ready: true }));

    const response = await check(appThat(ask).app);

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'AI_USAGE_LIMIT' });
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

    const response = await check(appThat(ask).app);

    expect(response.status).toBe(status);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ code });
    expect(text).not.toContain('sk-ant-secret');
    expect(recorded.issues).toHaveLength(1);
    expect(JSON.stringify(recorded.issues)).not.toContain('sk-ant-secret');
  });

  it('says drafting is not set up when the function has no key', async () => {
    const response = await check(createWillsApp({ guard: allow }));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'AI_NOT_CONFIGURED' });
  });

  it('lets a fault of our own become a recorded 500, not a provider error', async () => {
    const ask: AskClaude = async () => {
      throw new Error('a bug in the checking code');
    };

    const response = await check(appThat(ask).app);

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('a bug in the checking code');
    expect(recorded.issues).toHaveLength(1);
  });
});
