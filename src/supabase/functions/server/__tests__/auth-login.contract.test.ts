// @vitest-environment node
/**
 * POST /auth/login, against a limiter that really counts.
 *
 * `auth-routes.contract.test.ts` fixes each limiter decision by hand. The
 * tests here are about a sequence of attempts, so the Postgres function is
 * replaced by the same counting, kept under the same keys.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { CLEAN_IP, SUPER_ADMIN, resetAuthMocks, supa } from './helpers/auth-routes-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/auth-routes-harness.ts')).makeSupabaseMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));

const app = (await import('../auth-routes.ts')).default;

const STRANGER = 'stranger@example.com';
const PASSWORDS: Record<string, string> = {
  [STRANGER]: 'Strangers-Own-1',
  [SUPER_ADMIN]: 'Owners-Real-1',
};

const login = (email: string, password: string, ip = CLEAN_IP) =>
  app.request('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ email, password }),
  });

/** How often GoTrue was asked whether a password fits this address. */
const guessesAt = (email: string) =>
  supa.signInWithPassword.mock.calls.filter(([creds]) => creds.email === email).length;

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  resetAuthMocks();
  supa.rpc.mockImplementation(async (_fn: string, args: Record<string, unknown>) => {
    const key = `ratelimit:${args.p_action}:${args.p_identifier}`;
    const attempts = ((kvStore.get(key) as { attempts: number })?.attempts ?? 0) + 1;
    kvStore.set(key, { attempts });
    const allowed = attempts <= (args.p_max_attempts as number);
    return { data: { allowed, remaining: 0, resetAt: Date.now(), blocked: !allowed }, error: null };
  });
  supa.signInWithPassword.mockImplementation(async ({ email, password }) =>
    PASSWORDS[email] === password
      ? { data: { user: { id: email, email }, session: { access_token: 'at' } }, error: null }
      : { data: { user: null, session: null }, error: { message: 'Invalid', status: 400 } },
  );
});

describe("guessing at the owner's password", () => {
  it('stops after five, even when the guesser signs in to their own account in between', async () => {
    for (let round = 0; round < 5; round += 1) {
      for (let guess = 0; guess < 4; guess += 1)
        await login(SUPER_ADMIN, `guess-${round}-${guess}`);
      expect((await login(STRANGER, PASSWORDS[STRANGER])).status).toBe(200);
    }
    expect(guessesAt(SUPER_ADMIN)).toBe(5);
  });

  it('does not lock the owner out anywhere else', async () => {
    for (let guess = 0; guess < 10; guess += 1) await login(SUPER_ADMIN, `guess-${guess}`);
    expect((await login(SUPER_ADMIN, PASSWORDS[SUPER_ADMIN])).status).toBe(429);
    expect((await login(SUPER_ADMIN, PASSWORDS[SUPER_ADMIN], '196.25.1.8')).status).toBe(200);
  });

  it("starts the owner's count again once they sign in", async () => {
    for (let day = 0; day < 3; day += 1) {
      for (let slip = 0; slip < 4; slip += 1) await login(SUPER_ADMIN, 'typing-mistake');
      expect((await login(SUPER_ADMIN, PASSWORDS[SUPER_ADMIN])).status).toBe(200);
    }
  });
});

describe('when the sign-in service does not answer', () => {
  it.each([
    ['cannot be reached', { message: 'error sending request for url', status: 0 }],
    ['is failing', { message: 'HTTP 503', status: 503 }],
    ['is turning everybody away', { message: 'Request rate limit reached', status: 429 }],
  ])('does not call the password wrong because it %s', async (_label, error) => {
    supa.signInWithPassword.mockResolvedValue({ data: { user: null, session: null }, error });
    const res = await login(STRANGER, PASSWORDS[STRANGER]);
    expect(res.status).toBe(503);
    const known = await res.json();
    expect(known.code).toBe('SIGN_IN_UNAVAILABLE');
    expect(JSON.stringify(known)).not.toContain(error.message);
    // The same words for an address nobody here has.
    expect(await (await login('nobody@example.com', 'guess')).json()).toEqual(known);
  });

  it('says the same when the call itself breaks', async () => {
    supa.signInWithPassword.mockRejectedValue(new TypeError('boom'));
    expect((await login(STRANGER, PASSWORDS[STRANGER])).status).toBe(503);
  });

  // It asks people to try again, and five tries used to lock them out for half an hour.
  it.each([STRANGER, SUPER_ADMIN])('does not count the tries of %s', async (email) => {
    for (let slip = 0; slip < 3; slip += 1) await login(email, 'typing-mistake');
    const answers = vi.mocked(supa.signInWithPassword).getMockImplementation()!;
    for (let round = 0; round < 6; round += 1) {
      const down = { data: null, error: { message: 'HTTP 503', status: 503 } };
      supa.signInWithPassword.mockImplementationOnce(async () => down);
      expect((await login(email, PASSWORDS[email])).status).toBe(503);
      supa.signInWithPassword.mockRejectedValueOnce(new TypeError('boom'));
      expect((await login(email, PASSWORDS[email])).status).toBe(503);
    }
    supa.signInWithPassword.mockImplementation(answers);

    // The three wrong passwords before it still count.
    expect((await login(email, 'typing-mistake')).status).toBe(401);
    expect((await login(email, 'typing-mistake')).status).toBe(401);
    expect((await login(email, PASSWORDS[email])).status).toBe(429);
  });

  it('never takes back an attempt that somebody else made meanwhile', async () => {
    supa.signInWithPassword.mockImplementationOnce(async () => {
      for (let guess = 0; guess < 3; guess += 1) await login(STRANGER, 'guess');
      return { data: null, error: { message: 'HTTP 503', status: 503 } };
    });
    expect((await login(STRANGER, PASSWORDS[STRANGER])).status).toBe(503);
    expect(kvStore.get(`ratelimit:login:${STRANGER}`)).toEqual({ attempts: 3 });
    expect(kvStore.get(`ratelimit:login:${CLEAN_IP}`)).toEqual({ attempts: 3 });
  });
});

it('signs somebody in also when their counters could not be cleared', async () => {
  const { del } = await import('../kv_store.tsx');
  vi.mocked(del).mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'));
  const answer = await login(STRANGER, PASSWORDS[STRANGER]);
  expect(answer.status).toBe(200);
  expect((await answer.json()).session).toEqual({ access_token: 'at' });
});
