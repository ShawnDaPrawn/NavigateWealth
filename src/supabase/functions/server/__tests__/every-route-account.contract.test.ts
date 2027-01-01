// @vitest-environment node
/**
 * Every route of all eight functions, asked by somebody whose sign-in is good and whose
 * account may not be used just now.
 *
 * WHY THIS EXISTS. Suspending an account does not take back a token that was already
 * issued, so "suspended" is real only where a route asks. Every route asks the same
 * function (`verifyBearer` in `auth-mw.ts`), but each answers in its own words, and the
 * answer matters. Told "sign in again", a suspended person goes round a loop that cannot
 * succeed. Told "server error", the app tries the same thing again and somebody looks for
 * a fault that is not there. Told `TWO_FACTOR_REQUIRED`, the app asks for the code.
 *
 * WHEN THIS FAILS it names the route and its answer. Let the refusal through with its own
 * status and code: a guard in front of the handler (`requireAuth`, `requireAdmin`) does
 * that by itself, `fnaErrorResponse` and `authErrorResponse` do it in a `catch`.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { alignFileGlobal } from './helpers/contract-harness.ts';
import type { Mount } from './helpers/every-router.ts';
import { everyRoute } from './helpers/every-router.ts';
import { askRoute, type Route } from './helpers/made-up-request.ts';

const h = await vi.hoisted(async () => {
  const { CALLER } = await import('./helpers/made-up-request.ts');
  const env = new Map([
    ['SUPABASE_URL', 'https://example.invalid'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'test-key'],
    ['SUPABASE_ANON_KEY', 'test-anon'],
    ['PORTAL_WORKER_SECRET', 'test-worker'],
    ['OPENCLAW_GATEWAY_SECRET', 'test-gateway'],
    ['CRON_SECRET', 'test-cron'],
    ['OPENAI_API_KEY', 'test-openai'],
  ]);
  vi.stubGlobal('Deno', { env: { get: (key: string) => env.get(key) }, serve: () => undefined });
  vi.stubGlobal('fetch', async () => {
    throw new Error('No network in this test');
  });
  return {
    CALLER,
    mounted: [] as { path: string; load: () => Promise<{ default: unknown }> }[],
    /** What is on file about the caller's account; `null` is a store that does not answer. */
    account: {} as object | null,
    signInServiceIsDown: false,
  };
});

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../lazy-router.ts', () => ({
  lazy: (_app: unknown, path: string, load: Mount['load']) => h.mounted.push({ path, load }),
}));
vi.mock('../kv_store.tsx', async () => ({
  ...(await import('./helpers/contract-harness.ts')).makeKvMock(),
  get: async (key: string) => {
    if (key !== `security:${h.CALLER}`) return null;
    if (h.account === null) throw new Error('The store does not answer');
    return h.account;
  },
}));
vi.mock('../supabase-sdk.ts', () => {
  // Nothing past the check is asked for anything: an empty database will do.
  const query: unknown = new Proxy(() => undefined, {
    get: (_target, name) =>
      name === 'then'
        ? (done: (value: unknown) => unknown) =>
            Promise.resolve({ data: null, error: null, count: 0 }).then(done)
        : () => query,
  });
  return {
    createClient: () => ({
      auth: {
        getUser: async (role: string) =>
          h.signInServiceIsDown
            ? { data: { user: null }, error: { name: 'AuthRetryableFetchError', message: 'down' } }
            : {
                data: {
                  user: {
                    ...{ id: h.CALLER, email: 'caller@example.test', user_metadata: {} },
                    app_metadata: role === 'client' ? {} : { role },
                  },
                },
                error: null,
              },
        admin: {},
      },
      from: () => query,
      schema: () => ({ from: () => query }),
      rpc: async () => ({ data: null, error: null }),
      storage: { from: () => query },
    }),
  };
});

/** Those a person signs in to. A scheduled job and another system show a key of their own. */
const guarded: Route[] = [];

beforeAll(async () => {
  await alignFileGlobal();
  const turnsAway = async (route: Route, as?: string) => (await askRoute(route, as)).status === 401;
  for (const route of await everyRoute(h.mounted)) {
    if ((await turnsAway(route)) && !(await turnsAway(route, 'admin'))) guarded.push(route);
  }
}, 120_000);

/** Open in any state of the account, and why. The sign-in itself is still checked. */
const OPEN_IN_ANY_STATE: Record<string, string> = {
  'main POST /auth/logout': 'whoever is turned away may still sign out',
  'main POST /auth/password-change': 'a password reset ends in the middle of the emailed code',
  'main POST /security/:userId/2fa/send-code': 'sends the code the account is waiting for',
  'main POST /security/:userId/2fa/verify-code': 'takes the code the account is waiting for',
};

const STATES = [
  { what: 'is suspended', account: { suspended: true }, status: 403, code: 'ACCOUNT_SUSPENDED' },
  { what: 'is closed', account: { deleted: true }, status: 403, code: 'ACCOUNT_DELETED' },
  {
    what: 'still has to enter its code',
    account: { twoFactorEnabled: true },
    status: 403,
    code: 'TWO_FACTOR_REQUIRED',
  },
  { what: 'cannot be looked up', account: null, status: 503, code: 'SECURITY_STATE_UNAVAILABLE' },
];

/** Every route that answers this caller with something else. */
async function othersThan(status: number, code: string, open: string[] = []) {
  const others: string[] = [];
  for (const as of ['client', 'admin']) {
    for (const route of guarded) {
      const answer = await askRoute(route, as);
      const asExpected = answer.status === status && answer.text.includes(code);
      if (asExpected === open.includes(route.name)) {
        others.push(`${as}: ${route.name} ${answer.status} ${answer.text.slice(0, 120)}`);
      }
    }
  }
  return others;
}

beforeEach(() => {
  h.account = {};
  h.signInServiceIsDown = false;
});

describe('every route that asks for a sign-in', () => {
  it('is asked (so a broken scan cannot pass)', () => {
    expect(guarded.length).toBeGreaterThan(900);
  });

  it.each(STATES)(
    'says so when the account $what',
    async ({ account, status, code }) => {
      h.account = account;
      expect(await othersThan(status, code, Object.keys(OPEN_IN_ANY_STATE))).toEqual([]);
    },
    60_000,
  );

  it('asks to try again when the sign-in service does not answer', async () => {
    h.signInServiceIsDown = true;
    expect(await othersThan(503, 'AUTH_UNAVAILABLE')).toEqual([]);
  }, 60_000);
});
