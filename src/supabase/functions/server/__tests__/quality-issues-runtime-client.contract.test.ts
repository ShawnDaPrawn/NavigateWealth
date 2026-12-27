/**
 * Browser runtime issue ingest — POST /runtime-client and /runtime-client/public
 * ===========================================================================
 *
 * WHAT MATTERS HERE
 *
 * 1. **Labels an admin can read.** A report arrives as `{kind, errorName,
 *    message, …}`; what is stored must be a sentence-level title and summary,
 *    with the technical context kept out of `message`.
 *
 * 2. **One bug, one issue.** The same failure hit on different records, or on
 *    a new deploy (new line/column in the minified bundle), must collapse into
 *    one issue with a rising occurrence count and a users-affected count.
 *
 * 3. **Signed-out reports are accepted, and bounded.** The login page, public
 *    site and signer flow run without a session; their errors used to be
 *    dropped. The public route is IP rate-limited, always answers 204, and is
 *    stored apart from signed-in reports.
 *
 * 4. **No credential is stored.** The e-sign signer URL carries its token in
 *    the query string. Every URL is reduced to origin + path before storage.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issues-runtime-client.contract.test.ts
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Context, Next } from 'hono';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (k: string) => (k === 'SUPABASE_URL' ? 'https://test.supabase.co' : 'test') },
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => ({
  requireAuth: async (c: Context, next: Next) => {
    if (!c.req.header('Authorization')) {
      return c.json({ error: 'Unauthorized', code: 'AUTH_REQUIRED' }, 401);
    }
    const userId = c.req.header('x-test-user') ?? 'user-1';
    c.set('user', { id: userId, email: `${userId}@test.co` });
    await next();
  },
  requireAdmin: async (c: Context) => c.json({ error: 'Forbidden' }, 403),
}));

// Every occurrence is also written to the events table. Captured here: there
// is no database behind these tests.
const recordedEvents = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../quality-issue-events.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../quality-issue-events.ts')>()),
  scheduleQualityIssueEvent: vi.fn(async (event: Record<string, unknown>) => {
    recordedEvents.push(event);
  }),
}));

// The Filters page's rules live in a table, and there is no database behind
// these tests: whether a report matches a rule is set per test. The matching
// itself is tested in quality-issue-filters.test.ts.
const filterRules = vi.hoisted(() => ({ matches: false }));
vi.mock('../quality-issue-filters.ts', () => ({
  dropIfFiltered: vi.fn(async () => filterRules.matches),
  listInboundFilters: vi.fn(async () => []),
  addInboundFilter: vi.fn(),
  removeInboundFilter: vi.fn(),
}));

// Merged issues live in a table too. Nothing is merged in these tests; the
// merging itself is tested in quality-issue-merges.test.ts.
vi.mock('../quality-issue-merges.ts', () => ({
  loadIssueMergesOrNone: vi.fn(async () => ({})),
  loadIssueMerges: vi.fn(async () => ({})),
  mergeIssue: vi.fn(),
  unmergeIssue: vi.fn(),
}));

const { kvStore } = await import('./helpers/contract-harness.ts');
const app = (await import('../quality-issues-routes.ts')).default;
const {
  RUNTIME_CLIENT_ISSUES_KEY,
  RUNTIME_CLIENT_PUBLIC_KEY_PREFIX,
  RUNTIME_CLIENT_USER_KEY_PREFIX,
} = await import('../quality-issues-normalize.ts');
const { __resetReleaseRegisterForTests } = await import('../quality-issues-releases.ts');
const { mintSourceMapGrant } = await import('../quality-issue-sourcemaps.ts');
const { RUNTIME_CLIENT_PUBLIC_IP_LIMIT_PER_HOUR } = await import('../public-form-rate-limit.ts');
const { stripSensitiveUrl } = await import('../quality-issues-runtime-client.ts');

type StoredIssue = {
  title: string;
  message: string;
  summary?: string;
  details?: string;
  occurrences: number;
  affectedUsers?: number;
  severity: string;
  anonymous?: boolean;
  breadcrumbs?: string[];
  lastSeenAt: string;
  firstSeenAt: string;
  releases?: Array<{ release: string; occurrences: number }>;
};

const SIGNER_TOKEN = 'a1b2c3d4-dead-4beef-8000-feedfacecafe';

const crash = (overrides: Record<string, unknown> = {}) => ({
  kind: 'react-error-boundary',
  title: 'TypeError',
  message: "Cannot read properties of undefined (reading 'map')",
  href: 'https://app.example/admin?module=clients&clientId=77',
  stack: 'TypeError: x\n at a (https://app.example/assets/ClientsModule-3fa2b1c4.js:1:2345)',
  line: 1,
  column: 2345,
  breadcrumbs: ['10:00:00 navigate /admin?module=clients', '10:00:02 click button "Open"'],
  ...overrides,
});

function postSignedIn(body: unknown, user = 'user-1') {
  return app.request('/runtime-client', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t', 'x-test-user': user },
    body: JSON.stringify(body),
  });
}

function postPublic(body: unknown, ip = '203.0.113.9') {
  return app.request('/runtime-client/public', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  });
}

const signedInIssues = () =>
  [...kvStore.entries()]
    .filter(([key]) => key.startsWith(RUNTIME_CLIENT_USER_KEY_PREFIX))
    .map(([, value]) => value as StoredIssue)
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
const releaseRegister = () =>
  (kvStore.get('quality_issues:releases') as Record<string, string> | undefined) ?? {};
const publicIssues = () =>
  [...kvStore.entries()]
    .filter(([key]) => key.startsWith(RUNTIME_CLIENT_PUBLIC_KEY_PREFIX))
    .map(([, value]) => value as StoredIssue);

beforeEach(() => {
  kvStore.clear();
  recordedEvents.length = 0;
  filterRules.matches = false;
  __resetReleaseRegisterForTests();
});

describe('signed-in ingest', () => {
  it('stores a readable title, summary and the context outside the message', async () => {
    const res = await postSignedIn(crash());
    expect(res.status).toBe(200);

    const [issue] = signedInIssues();
    expect(issue.title).toBe(
      "Screen crashed: Read 'map' of undefined · Admin · Clients (Clients Module)",
    );
    expect(issue.message).toBe("Cannot read properties of undefined (reading 'map')");
    expect(issue.summary).toContain('Where: Admin · Clients');
    expect(issue.details).toContain('Last reported by: user-1@test.co');
    expect(issue.breadcrumbs).toHaveLength(2);
  });

  it('groups the same crash across users and deploys, counting who was affected', async () => {
    await postSignedIn(crash(), 'user-1');
    await postSignedIn(crash({ line: 1, column: 9999 }), 'user-2');
    await postSignedIn(
      crash({ href: 'https://app.example/admin?module=clients&clientId=5' }),
      'user-1',
    );

    const issues = signedInIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0].occurrences).toBe(3);
    expect(issues[0].affectedUsers).toBe(2);
  });

  it('tells the person reporting nothing about the others it happened to', async () => {
    await postSignedIn(crash(), 'user-1');
    const res = await postSignedIn(crash({ breadcrumbs: [] }), 'user-2');
    expect(await res.json()).toEqual({ success: true });
  });

  it('files handled errors as warnings headlined by the developer’s words', async () => {
    await postSignedIn({
      kind: 'handled-error',
      title: 'APIError',
      message: 'Server returned 500: Internal Server Error',
      context: 'Failed to load client policies',
      href: 'https://app.example/admin?module=policies',
    });
    const [issue] = signedInIssues();
    expect(issue.severity).toBe('warning');
    expect(issue.title).toContain('Failed to load client policies');
  });

  it('still requires a session', async () => {
    const res = await app.request('/runtime-client', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(crash()),
    });
    expect(res.status).toBe(401);
  });
});

describe('public (signed-out) ingest', () => {
  it('accepts a report without a session and stores it apart, marked anonymous', async () => {
    const res = await postPublic(crash({ href: 'https://app.example/login' }));
    expect(res.status).toBe(204);

    expect(signedInIssues()).toHaveLength(0);
    const [issue] = publicIssues();
    expect(issue.anonymous).toBe(true);
    expect(issue.details).toContain('signed-out visitor');
  });

  it('never stores the signer token from the URL, stack or breadcrumbs', async () => {
    await postPublic(
      crash({
        href: `https://app.example/sign?token=${SIGNER_TOKEN}`,
        filePath: `https://app.example/sign?token=${SIGNER_TOKEN}`,
        stack: `Error: x\n at https://app.example/sign?token=${SIGNER_TOKEN}:1:1`,
        breadcrumbs: [`navigate https://app.example/sign?token=${SIGNER_TOKEN}`],
      }),
    );
    expect(JSON.stringify([...kvStore.entries()])).not.toContain(SIGNER_TOKEN);
  });

  it('answers 204 and stores nothing once an IP is over its hourly limit', async () => {
    for (let i = 0; i < RUNTIME_CLIENT_PUBLIC_IP_LIMIT_PER_HOUR; i += 1) {
      await postPublic(crash({ message: `distinct failure ${'x'.repeat(i + 1)}` }), '198.51.100.1');
    }
    const before = publicIssues().length;
    const res = await postPublic(crash({ message: 'one too many' }), '198.51.100.1');
    expect(res.status).toBe(204);
    expect(publicIssues()).toHaveLength(before);
  });

  it('ignores a body with no message', async () => {
    const res = await postPublic({ kind: 'window-error' });
    expect(res.status).toBe(204);
    expect(publicIssues()).toHaveLength(0);
  });

  // The recurring "GET /publications/articles failed: Network request failed"
  // finding was Googlebot and Bingbot rendering the site, not visitors.
  const articlesFetchFailure = {
    kind: 'api-failure',
    message: 'Failed to fetch',
    method: 'GET',
    path: '/publications/articles',
    href: 'https://www.navigatewealth.co/',
  };

  it('drops a crawler report identified by the agent it sent', async () => {
    const res = await postPublic({
      ...articlesFetchFailure,
      userAgent:
        'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/153.0.8010.36 Safari/537.36',
    });
    expect(res.status).toBe(204);
    expect(publicIssues()).toHaveLength(0);
  });

  it('drops a crawler report identified by its request header', async () => {
    const res = await app.request('/runtime-client/public', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.20',
        'User-Agent':
          'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/136.0.0.0 Safari/537.36',
      },
      body: JSON.stringify(articlesFetchFailure),
    });
    expect(res.status).toBe(204);
    expect(publicIssues()).toHaveLength(0);
  });

  const ordinaryBrowser =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36';

  it('still files the same failure from an ordinary browser that confirmed it', async () => {
    await postPublic({ ...articlesFetchFailure, userAgent: ordinaryBrowser, reporterVersion: 2 });
    expect(publicIssues()).toHaveLength(1);
  });

  // A bundle cached before the reporter learned to confirm a network failure
  // sends no `reporterVersion`. Those reports were tabs closing mid-request.
  it('drops a network failure nobody confirmed, from either route', async () => {
    const res = await postPublic({ ...articlesFetchFailure, userAgent: ordinaryBrowser });
    expect(res.status).toBe(204);
    expect(publicIssues()).toHaveLength(0);

    const signedIn = await postSignedIn(articlesFetchFailure);
    expect(await signedIn.json()).toEqual({ success: true, dropped: 'unconfirmed-network' });
    expect(signedInIssues()).toHaveLength(0);
  });

  it('keeps a gateway error from an old bundle: it carries a status', async () => {
    await postSignedIn({
      kind: 'api-failure',
      message: 'POST /vasco/index returned 546',
      method: 'POST',
      path: '/vasco/index',
      statusCode: 546,
    });
    expect(signedInIssues()).toHaveLength(1);
  });
});

describe('reports that can never lead to a fix', () => {
  // The exact report that kept reopening on the Issues screen: a caught
  // stale-chunk error, filed as a handled error because React logged it.
  const staleChunk = {
    kind: 'handled-error',
    title: 'TypeError',
    message: "Cannot read properties of undefined (reading 'NavigatorArticlePage')",
    href: 'https://www.navigatewealth.co/resources/article/some-article',
    reporterVersion: 2,
  };

  it('drops a stale-chunk error on the public route', async () => {
    const res = await postPublic(staleChunk);
    expect(res.status).toBe(204);
    expect(publicIssues()).toHaveLength(0);
  });

  it('drops a stale-chunk error on the signed-in route and says why', async () => {
    const res = await postSignedIn(staleChunk);
    expect(await res.json()).toEqual({ success: true, dropped: 'stale-chunk' });
    expect(signedInIssues()).toHaveLength(0);
  });

  it('drops an error thrown by a script an in-app browser injected', async () => {
    await postPublic({
      kind: 'window-error',
      message: 'Error invoking postMessage: Java object is gone',
      stack: 'Error\n at sendDataToNative (iabjs://navigation_performance_logger_android:1:11722)',
      href: 'https://www.navigatewealth.co/',
    });
    expect(publicIssues()).toHaveLength(0);
  });

  it('still files a real crash that only looks similar', async () => {
    await postSignedIn(crash());
    expect(signedInIssues()).toHaveLength(1);
  });
});

describe('reports a rule on the Filters page matches', () => {
  it('drops one on the signed-in route, says why, and stores no issue or event', async () => {
    filterRules.matches = true;
    const res = await postSignedIn(crash());
    expect(await res.json()).toEqual({ success: true, dropped: 'filter' });
    expect(signedInIssues()).toHaveLength(0);
    expect(recordedEvents).toHaveLength(0);
  });

  it('drops one on the public route without a word', async () => {
    filterRules.matches = true;
    const res = await postPublic(crash());
    expect(res.status).toBe(204);
    expect(publicIssues()).toHaveLength(0);
    expect(recordedEvents).toHaveLength(0);
  });

  it('files the report when no rule matches', async () => {
    await postSignedIn(crash());
    await postPublic(crash());
    expect(signedInIssues()).toHaveLength(1);
    expect(publicIssues()).toHaveLength(1);
  });
});

describe('stripSensitiveUrl', () => {
  it('keeps origin, path and the screen-naming params only', () => {
    expect(stripSensitiveUrl('https://h/admin?module=tasks&token=abc#x')).toBe(
      'https://h/admin?module=tasks',
    );
    expect(stripSensitiveUrl('/relative/path?token=abc')).toBe('/relative/path');
  });
});

// ---------------------------------------------------------------------------
// One row per issue, release tagging and the events table (2026-12-06)
// ---------------------------------------------------------------------------

const RELEASE = '8f78319c9f13e0d137304dd2df458ccf328a1987';

describe('where signed-in reports are stored', () => {
  it('gives each issue its own row and leaves the shared array alone', async () => {
    await postSignedIn(crash());
    await postSignedIn(crash({ message: 'Something else entirely broke' }));

    expect(signedInIssues()).toHaveLength(2);
    expect(kvStore.has(RUNTIME_CLIENT_ISSUES_KEY)).toBe(false);
  });

  it('carries the count over from the shared array the issue used to live in', async () => {
    await postSignedIn(crash());
    const [row] = signedInIssues();
    // Put it back where issues lived before the move, as production still has them.
    kvStore.clear();
    kvStore.set(RUNTIME_CLIENT_ISSUES_KEY, [
      { ...row, occurrences: 9, firstSeenAt: '2026-11-01T00:00:00.000Z' },
    ]);

    await postSignedIn(crash());

    const issues = signedInIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0].occurrences).toBe(10);
    expect(issues[0].firstSeenAt).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('releases', () => {
  it('records which build each report came from', async () => {
    await postSignedIn(crash({ release: RELEASE }));
    await postSignedIn(crash({ release: RELEASE }));
    // A bundle from before reports carried a release.
    await postSignedIn(crash());

    const [issue] = signedInIssues();
    expect(issue.occurrences).toBe(3);
    expect(issue.releases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ release: RELEASE, occurrences: 2 }),
        expect.objectContaining({ release: '', occurrences: 1 }),
      ]),
    );
  });

  it('registers a release a signed-in user reports, once', async () => {
    await postSignedIn(crash({ release: RELEASE }));
    const registeredAt = releaseRegister()[RELEASE];
    expect(registeredAt).toBeTruthy();

    await postSignedIn(crash({ release: RELEASE }));
    expect(releaseRegister()).toEqual({ [RELEASE]: registeredAt });
  });

  it('files a release at the time its commit was made, not when it was first reported', async () => {
    await postSignedIn(crash({ release: RELEASE, releasedAt: '2026-12-01T08:00:00.000Z' }));
    expect(releaseRegister()).toEqual({ [RELEASE]: '2026-12-01T08:00:00.000Z' });
  });

  it('does not believe a commit time in the future', async () => {
    const before = Date.now();
    await postSignedIn(crash({ release: RELEASE, releasedAt: '2099-01-01T00:00:00.000Z' }));
    const filedAt = Date.parse(releaseRegister()[RELEASE]);
    expect(filedAt).toBeGreaterThanOrEqual(before);
    expect(filedAt).toBeLessThanOrEqual(Date.now());
  });

  it('registers the commit the CI feed checked on main, and no other branch', async () => {
    const ingest = (branch: string, commitSha: string) =>
      app.request('/ingest-ci-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' },
        body: JSON.stringify({
          branch,
          commitSha,
          committedAt: '2026-12-02T09:30:00.000Z',
          issues: [],
        }),
      });

    expect((await ingest('some-feature', 'aaaaaaa1aaaaaaa1')).status).toBe(200);
    expect(releaseRegister()).toEqual({});

    expect((await ingest('main', RELEASE)).status).toBe(200);
    expect(releaseRegister()).toEqual({ [RELEASE]: '2026-12-02T09:30:00.000Z' });
  });

  it('does not let a signed-out report register a release', async () => {
    await postPublic({ ...crash({ release: RELEASE }), href: 'https://www.navigatewealth.co/' });

    // Counted against that release, but anyone can post here: it proves nothing.
    expect(publicIssues()[0].releases).toEqual([
      expect.objectContaining({ release: RELEASE, occurrences: 1 }),
    ]);
    expect(releaseRegister()).toEqual({});
  });

  it('ignores a release that is not a commit id', async () => {
    await postSignedIn(crash({ release: 'local' }));
    await postSignedIn(crash({ release: '<script>alert(1)</script>' }));

    expect(signedInIssues()[0].releases).toEqual([
      expect.objectContaining({ release: '', occurrences: 2 }),
    ]);
    expect(releaseRegister()).toEqual({});
  });
});

describe('events', () => {
  it('writes one event per signed-in report, naming the user by id only', async () => {
    await postSignedIn(
      crash({
        release: RELEASE,
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        requestIds: ['3f2a1b4c-1234-4abc-8def-1234567890ab', 'not an id', 42],
      }),
      'user-7',
    );
    await postSignedIn(crash({ release: RELEASE }), 'user-8');

    expect(recordedEvents).toHaveLength(2);
    expect(recordedEvents[0]).toMatchObject({
      source: 'runtime-client',
      kind: 'react-error-boundary',
      release: RELEASE,
      userId: 'user-7',
      anonymous: false,
      url: 'https://app.example/admin?module=clients',
      requestIds: ['3f2a1b4c-1234-4abc-8def-1234567890ab'],
    });
    expect(recordedEvents[0].fingerprint).toBe(recordedEvents[1].fingerprint);
    expect(JSON.stringify(recordedEvents)).not.toContain('@test.co');
  });

  it('writes an anonymous event for a signed-out report, with no credential in it', async () => {
    await postPublic({
      ...crash(),
      href: `https://www.navigatewealth.co/sign?token=${SIGNER_TOKEN}`,
    });

    expect(recordedEvents).toHaveLength(1);
    expect(recordedEvents[0]).toMatchObject({ anonymous: true, userId: undefined });
    expect(JSON.stringify(recordedEvents)).not.toContain(SIGNER_TOKEN);
  });

  it('writes nothing for a report it refuses', async () => {
    await postSignedIn({
      kind: 'handled-error',
      message: "Cannot read properties of undefined (reading 'NavigatorArticlePage')",
    });
    expect(recordedEvents).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Source map grants (2026-12-06)
// ---------------------------------------------------------------------------

describe('POST /sourcemap-grant/verify', () => {
  const MAP = '/assets/ClientsModule-BBgzBe3P.js.map';
  const verify = (body: unknown) =>
    app.request('/sourcemap-grant/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  it('answers 204 for a grant this function minted, for that map', async () => {
    const grant = await mintSourceMapGrant(MAP);
    const response = await verify({ grant, path: MAP });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('answers 403 for the same grant on another map', async () => {
    const grant = await mintSourceMapGrant(MAP);
    expect((await verify({ grant, path: '/assets/index-abc123.js.map' })).status).toBe(403);
  });

  it('answers 403 for anything made up or malformed', async () => {
    for (const body of [
      { grant: '1800000000000.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', path: MAP },
      { grant: '', path: MAP },
      { path: MAP },
      {},
      'not json',
      '[]',
    ]) {
      expect((await verify(body)).status).toBe(403);
    }
  });
});
