// @vitest-environment node
/**
 * Every route of all eight functions, asked while the database does not answer.
 *
 * WHY THIS EXISTS. In December 2026 asking them that way showed 35 routes that
 * answered a failed read with "none", with a zero or with "not found": the
 * dashboard said that the practice had no open task, an editor opened on the
 * built-in fields instead of the practice's own, and the bell of the e-signature
 * module wrote its list back without everything that had been on it. Another 300
 * put the database's own words on the screen.
 *
 * HOW IT WORKS. The stand-in below fails every request to the database, the file
 * store and the accounts, except those of the sign-in guard. A route whose request
 * failed has to say that it failed.
 *
 * WHEN THIS FAILS it names the route. Let the error through (a `catch` that answers
 * `[]`, `null` or a default is the usual reason), or tell "not there" from "not
 * read". Only a route that is meant to answer all the same goes on the list below,
 * under its reason.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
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
    // Without its secret a machine's door, or the assistant, says "not set up" instead.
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
    THE_DATABASE: 'canceling statement due to statement timeout on relation "a_table"',
    mounted: [] as { path: string; load: () => Promise<{ default: unknown }> }[],
    /** How many requests failed since the last question. */
    failed: 0,
  };
});

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../lazy-router.ts', () => ({
  lazy: (_app: unknown, path: string, load: Mount['load']) => h.mounted.push({ path, load }),
}));
// The real key-value store runs on this: what it says about a failure is part of the test.
vi.mock('../supabase-sdk.ts', () => {
  const failure = () => {
    h.failed += 1;
    return { data: null, error: { message: h.THE_DATABASE, code: '57014' }, count: null };
  };
  const fails = async () => failure();
  /** A query of any table. The guards' own reads find nothing: the caller is in good standing. */
  const query = () => {
    let guard = false;
    let removes = false;
    const chain: unknown = new Proxy(() => undefined, {
      get: (_target, name) => {
        if (name === 'then') {
          const answer = guard && !removes ? { data: null, error: null, count: 0 } : failure();
          return (done: (value: unknown) => unknown) => Promise.resolve(answer).then(done);
        }
        return (...given: unknown[]) => {
          removes ||= name === 'delete';
          guard ||= given.some((key) => typeof key === 'string' && /^security:|limit/.test(key));
          return chain;
        };
      },
    });
    return chain;
  };
  const everything = new Proxy({}, { get: () => fails });
  const accounts = new Proxy(
    {},
    { get: () => async () => ({ ...failure(), data: { user: null, users: [] } }) },
  );
  return {
    createClient: () => ({
      auth: {
        // The token names the role.
        getUser: async (role: string) => ({
          data: {
            user: {
              ...{ id: h.CALLER, email: 'caller@example.test', user_metadata: {} },
              app_metadata: { role },
            },
          },
          error: null,
        }),
        admin: accounts,
      },
      from: query,
      schema: () => ({ from: query }),
      rpc: async (name: string) => {
        if (!name.startsWith('check_auth_rate_limit')) return failure();
        const resetAt = Date.now() + 60_000;
        return { data: { allowed: true, remaining: 5, resetAt, blocked: false }, error: null };
      },
      storage: {
        ...{ from: () => everything, listBuckets: fails, getBucket: fails },
        ...{ createBucket: fails, updateBucket: fails },
      },
    }),
  };
});

/** Answers although the database did not. */
const ON_PURPOSE: Record<string, string> = {
  'main GET /profile/avatar/:userId': 'a photograph that cannot be shown is shown as initials',
  'main GET /vasco/status': 'visitors cannot ask while the switch cannot be read',
  'main POST /auth/logout': 'the device forgets the person whatever the server can do',
  'main POST /auth/password-change': 'the password is changed; it says that no session was ended',
  'main POST /communication/send': 'it says for each person that nothing was sent',
  'main POST /esign/maintenance/expiry-sweep': 'it lists what failed',
  'main POST /esign/maintenance/reminder-sweep': 'it lists what failed',
  'main POST /linktree/click/:id': 'a click that is not counted must not hold up the visitor',
  'main POST /publications/import': 'the made-up file holds nothing to bring in',
  'main POST /resources/admin/legal-documents/migrate-priority': 'it lists what failed',
};

/** What some routes ask for in the address before they read anything. */
const QUESTION = {
  ...{ email: 'other@example.test', type: 'last_will', slug: 'some', token: 'a'.repeat(40) },
  ...{ from: '2026-01-01', to: '2026-12-31', start: '2026-01-01', end: '2026-12-31' },
  ...{ q: 'some', query: 'some', search: 'some' },
};

const routes: Route[] = [];
beforeAll(async () => {
  await alignFileGlobal();
  routes.push(...(await everyRoute(h.mounted)));
}, 120_000);

describe('every route of all eight functions, while the database fails', () => {
  it('says that it failed, in words that are not the database’s', async () => {
    const hidden: string[] = [];
    const passedOn: string[] = [];
    let reached = 0;
    for (const route of routes) {
      h.failed = 0;
      const { status, text } = await askRoute(route, 'super_admin', QUESTION);
      if (text.includes(h.THE_DATABASE)) passedOn.push(`${route.name} ${text.slice(0, 200)}`);
      if (h.failed === 0) continue;
      reached += 1;
      if (status < 400 || status === 404) hidden.push(route.name);
    }
    // So a guard that stops everything cannot pass.
    expect(reached).toBeGreaterThan(850);
    expect(passedOn).toEqual([]);
    expect(hidden.sort()).toEqual(Object.keys(ON_PURPOSE).sort());
  }, 60_000);
});
