/**
 * POST /wills/verify: what a person with no session learns from a will's code
 * or its file, and what they cannot.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/verify-route.test.ts
 */
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';

import { assessWill, planWill, writeWill } from '../../../../shared/wills/index';
import { simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';

vi.mock('../../server/rateLimiter.ts', () => ({ checkRateLimit: vi.fn() }));

import { registerVerifyRoute, type VerifyAllowance } from '../verify-route';
import { memoryStore } from './memory-store';

const CLIENT = '11111111-1111-4111-8111-111111111111';
const NOW = Date.parse('2026-12-12T08:00:00Z');
const CODE = 'NW-7K3M-Q9TD-X2HP';
const SHA256 = 'ab'.repeat(32);
const PATH = `${CLIENT}/will/${CODE}.pdf`;

async function setUp({ issued = true }: { issued?: boolean } = {}) {
  const store = memoryStore(() => NOW);
  const answers = simpleWill();
  const assessment = assessWill(answers, TODAY);
  const { id } = await store.create({
    userId: CLIENT,
    createdBy: CLIENT,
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
  const plan = planWill(answers, assessment);
  const drafted = new Map<string, string[]>();
  for (const clause of plan.clauses) {
    if (clause.kind !== 'drafted') continue;
    for (const item of clause.items) {
      drafted.set(item.id, [`I leave my estate to ${item.requiredTokens.join(' and ')}.`]);
    }
  }
  await store.finish(id, { status: 'ready', will: writeWill(answers, plan, drafted) });
  if (issued) {
    await store.issue(id, 'ready', {
      code: CODE,
      issuedBy: CLIENT,
      sha256: SHA256,
      path: PATH,
      bytes: 87_842,
      pages: 3,
    });
  }

  const lookedUp = vi.spyOn(store, 'findIssued');
  const callers: string[] = [];
  const allowance: VerifyAllowance = { allowed: true, resetAt: new Date(NOW + 60_000) };
  const app = new Hono();
  registerVerifyRoute(app, {
    store,
    now: () => NOW,
    allow: async (caller) => {
      callers.push(caller);
      return allowance;
    },
  });
  const ask = (body: unknown, headers: Record<string, string> = {}) =>
    app.request('/wills/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { app, ask, id, answers, lookedUp, callers, allowance };
}

describe('checking a will by its code', () => {
  it('says whose will it is, when it was issued and how many pages it has', async () => {
    const { ask, answers } = await setUp();

    const response = await ask({ code: CODE });

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      verified: true,
      matchedBy: 'code',
      will: {
        code: CODE,
        testator: answers.testator.fullName,
        issuedAt: new Date(NOW).toISOString(),
        pages: 3,
      },
    });
  });

  it('says nothing else: not the will, its owner, its file or where it is kept', async () => {
    const { ask, id, answers } = await setUp();

    const text = await (await ask({ code: CODE })).text();

    for (const secret of [id, CLIENT, SHA256, PATH, answers.testator.idNumber]) {
      expect(text).not.toContain(secret);
    }
  });

  it('reads the code however it was typed from the paper', async () => {
    const { ask } = await setUp();

    for (const typed of ['nw 7k3m q9td x2hp', '7K3MQ9TDX2HP', ' NW-7K3M-Q9TD-X2HP ']) {
      expect(await (await ask({ code: typed })).json()).toMatchObject({
        verified: true,
        will: { code: CODE },
      });
    }
  });

  it('answers a plain no for a code that names no will', async () => {
    const { ask } = await setUp();

    const response = await ask({ code: 'NW-0000-0000-0000' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ verified: false });
  });

  it('does not know a will that was drafted and never issued', async () => {
    const { ask } = await setUp({ issued: false });

    expect(await (await ask({ code: CODE })).json()).toEqual({ verified: false });
    expect(await (await ask({ hash: SHA256 })).json()).toEqual({ verified: false });
  });
});

describe('checking a will by its file', () => {
  it('knows the stored file by its SHA-256, in either case', async () => {
    const { ask } = await setUp();

    for (const hash of [SHA256, SHA256.toUpperCase(), ` ${SHA256} `]) {
      expect(await (await ask({ hash })).json()).toMatchObject({
        verified: true,
        matchedBy: 'file',
        will: { code: CODE, pages: 3 },
      });
    }
  });

  it('answers the same plain no for a file that is not a stored will', async () => {
    const { ask } = await setUp();

    const response = await ask({ hash: 'cd'.repeat(32) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ verified: false });
  });
});

describe('a request that cannot be a check', () => {
  it.each([
    ['no body', '', 'VERIFY_WHAT'],
    ['a body that is not JSON', '{code', 'VERIFY_WHAT'],
    ['neither a code nor a file', {}, 'VERIFY_WHAT'],
    ['both a code and a file', { code: CODE, hash: SHA256 }, 'VERIFY_WHAT'],
    ['a code that is not text', { code: 7 }, 'VERIFY_WHAT'],
    ['a list', [CODE], 'VERIFY_WHAT'],
    ['a code of the wrong length', { code: 'NW-7K3M-Q9TD' }, 'CODE_MALFORMED'],
    ['a code with a letter no code has', { code: 'NW-7K3M-Q9TD-X2HU' }, 'CODE_MALFORMED'],
    ['a fingerprint that is too short', { hash: 'ab'.repeat(31) }, 'HASH_MALFORMED'],
    ['a fingerprint that is not hex', { hash: 'zz'.repeat(32) }, 'HASH_MALFORMED'],
  ])('refuses %s without counting it or reading a will', async (_what, body, code) => {
    const { ask, lookedUp, callers } = await setUp();

    const response = await ask(body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code });
    expect(lookedUp).not.toHaveBeenCalled();
    expect(callers).toEqual([]);
  });
});

describe('the limit on checks', () => {
  it('counts each check against the address the request came from', async () => {
    const { ask, callers } = await setUp();

    await ask({ code: CODE }, { 'CF-Connecting-IP': '203.0.113.7', 'X-Forwarded-For': '10.1.1.1' });
    await ask({ hash: SHA256 }, { 'X-Forwarded-For': '198.51.100.4, 10.0.0.1' });
    await ask({ code: CODE });

    expect(callers).toEqual(['ip:203.0.113.7', 'ip:198.51.100.4', 'ip:unknown']);
  });

  it('turns a caller over the limit away before a will is read, and says when to return', async () => {
    const { ask, lookedUp, allowance } = await setUp();
    allowance.allowed = false;
    allowance.resetAt = new Date(NOW + 90_500);

    const response = await ask({ code: CODE });

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('91');
    expect(await response.json()).toMatchObject({ code: 'TOO_MANY_CHECKS', retryAfterSeconds: 91 });
    expect(lookedUp).not.toHaveBeenCalled();
  });
});
