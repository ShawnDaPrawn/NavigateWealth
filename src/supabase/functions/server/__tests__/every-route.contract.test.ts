// @vitest-environment node
/**
 * Every route of all eight functions, asked for real.
 *
 * WHY THIS EXISTS. `route-auth-granular.test.ts` reads the source and finds a route
 * whose guard it cannot see. It cannot tell what a guard lets through: a check of
 * the sign-in, but not of whose record is opened, looks fine there. In December 2026
 * asking the routes showed that a client could change their own needs analyses, and
 * that every page of the portal was sent the adviser's unfinished drafts.
 *
 * HOW IT WORKS. Every record in the stand-in for the database belongs to one person,
 * "the other client", and carries a mark. Each route is asked
 *
 * 1. by somebody who is not signed in: it refuses, unless it is public on purpose;
 * 2. by a client, and by staff who are not that client's adviser. All name the other
 *    client in the address, the question and the body. No answer and nothing that
 *    leaves the server carries the mark, and nothing of theirs is written: nothing
 *    that names them, and nothing under the number of their record alone, as when a
 *    route deletes it.
 *
 * WHEN THIS FAILS it names the route. Put the check in front of the work:
 * `requireClientAccess`, `requireStaffClientAccess` or `assertStaffClientAccess`
 * (`client-access.ts`) for a client's record, `requireAdmin` for the practice's. Only
 * a route that is meant to answer goes on a list below, under its reason. A public
 * route of the main function goes into `route-auth-classification.ts`.
 *
 * A route that turns the made-up form down has not shown its check, so that is a failure
 * too: add what it asks for to `FORM`, or to `BODIES` where the words clash.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { alignFileGlobal } from './helpers/contract-harness.ts';
import type { Mount } from './helpers/every-router.ts';
import { everyRouter, MAIN_FUNCTION } from './helpers/every-router.ts';
import { PREFIX, publicUrls } from './helpers/public-surface.ts';

const h = vi.hoisted(() => {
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
  /** What the server wrote, and what it sent elsewhere, since the last request. */
  const writes: { at: string; words: string }[] = [];
  const sent: string[] = [];
  vi.stubGlobal('Deno', { env: { get: (key: string) => env.get(key) }, serve: () => undefined });
  vi.stubGlobal('fetch', async (address: unknown, init?: { body?: unknown }) => {
    sent.push(`${String(address)} ${String(init?.body ?? '')}`);
    throw new Error('No network in this test');
  });

  const CALLER = '11111111-1111-4111-8111-111111111111';
  const OTHER = '22222222-2222-4222-8222-222222222222';
  const RECORD = '33333333-3333-4333-8333-333333333333';
  const MARK = 'belongs to the other client';

  /** One record with the names every part of the app uses for its owner. */
  const recordOf = (id: string, mark: string) => {
    const email = id === CALLER ? 'caller@example.test' : 'other@example.test';
    const at = '2026-12-01T10:00:00.000Z';
    return {
      ...{ id: RECORD, mark, name: 'Someone', title: 'Something', status: 'published', version: 1 },
      ...{ clientId: id, client_id: id, userId: id, user_id: id, ownerId: id, owner_id: id },
      ...{ createdBy: id, created_by: id, applicantId: id, recipientId: id, personnelId: id },
      ...{ email, clientEmail: email, client_email: email, role: 'client', sessionId: RECORD },
      ...{ createdAt: at, created_at: at, updatedAt: at, updated_at: at, inputs: {}, results: {} },
      ...{ data: {}, modules: {}, messages: [], items: [], documents: [], signers: [] },
      fields: [],
      personalInformation: { firstName: 'Some', lastName: 'One', email },
    };
  };
  return {
    ...{ CALLER, OTHER, RECORD, MARK, recordOf, writes, sent },
    /** `at`: the keys, the paths or the conditions that say what is changed. */
    wrote: (name: string, at: unknown, given: unknown = at) =>
      writes.push({ at: JSON.stringify(at), words: `${name} ${JSON.stringify(given)}` }),
    mounted: [] as { path: string; load: () => Promise<{ default: unknown }> }[],
    /** The records a request made itself: it reads those back, as it would for real. */
    made: new Map<string, unknown>(),
  };
});

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../lazy-router.ts', () => ({
  lazy: (_app: unknown, path: string, load: Mount['load']) => h.mounted.push({ path, load }),
}));
vi.mock('../kv_store.tsx', () => {
  const read = (key: string) => {
    if (h.made.has(key)) return h.made.get(key);
    // No lock on the account and no counted attempts: the caller is in good standing.
    if (key.startsWith('security:') || /rate_?limit/.test(key)) return null;
    // The list of ids that stands beside some kinds of record.
    if (/(^|[:_-])(index|ids|list)$/.test(key)) return [h.RECORD];
    const own = key.includes(h.CALLER) && !key.includes(h.OTHER);
    return own ? h.recordOf(h.CALLER, 'own') : h.recordOf(h.OTHER, h.MARK);
  };
  const write =
    (name: string, answer: unknown = true) =>
    async (...given: unknown[]) => {
      h.wrote(name, given[0], given);
      if (typeof given[0] === 'string' && !name.startsWith('del')) h.made.set(given[0], given[1]);
      return answer;
    };
  return {
    get: async (key: string) => read(key),
    mget: async (keys: string[]) => keys.map(read),
    getByPrefix: async (prefix: string) => [read(prefix)],
    getByPrefixWhereFieldEquals: async (prefix: string) => [read(prefix)],
    listByPrefix: async (prefix: string, page?: { startAfter?: string; offset?: number }) =>
      page?.startAfter !== undefined || page?.offset
        ? []
        : [{ key: `${prefix}${h.RECORD}`, value: read(prefix) }],
    set: write('set'),
    mset: write('mset'),
    del: write('del'),
    mdel: write('mdel'),
    setIfAbsent: write('setIfAbsent'),
    setIfFieldEquals: write('setIfFieldEquals'),
    delIfFieldEquals: write('delIfFieldEquals'),
    mdelUnlessFieldEquals: write('mdelUnlessFieldEquals', []),
  };
});
vi.mock('../supabase-sdk.ts', () => {
  /** A query of any table: what is asked of it is written down until it is awaited. */
  const query = (table: string) => {
    const asked: unknown[][] = [];
    const chain: unknown = new Proxy(() => undefined, {
      get: (_target, name) => {
        if (name !== 'then') {
          return (...given: unknown[]) => {
            asked.push([name, ...given]);
            return chain;
          };
        }
        const words = JSON.stringify(asked);
        const written = asked.find(([step]) =>
          ['insert', 'update', 'upsert', 'delete'].includes(String(step)),
        );
        if (written) {
          h.wrote(
            table,
            asked.filter((step) => step !== written),
            asked,
          );
        }
        // Every row is the other client's, so a question about the caller finds none.
        let rows: object[] = words.includes(h.CALLER) ? [] : [h.recordOf(h.OTHER, h.MARK)];
        // A new row comes back as it was given.
        if (written && written[0] !== 'delete') {
          rows = [written[1]].flat().map((row) => ({ id: h.RECORD, ...(row as object) }));
        }
        const one = asked.some(([step]) => step === 'single' || step === 'maybeSingle');
        const answer = { data: one ? (rows[0] ?? null) : rows, error: null, count: rows.length };
        return (done: (value: unknown) => unknown) => Promise.resolve(answer).then(done);
      },
    });
    return chain;
  };
  const bucket = {
    upload: async (path: string) => {
      h.wrote('upload', path);
      return { data: { path }, error: null };
    },
    remove: async (paths: string[]) => {
      h.wrote('remove', paths);
      return { data: [], error: null };
    },
    download: async () => ({ data: new Blob([h.MARK]), error: null }),
    list: async () => ({ data: [], error: null }),
    // A link to a file is as good as the file, except to one just put there.
    createSignedUrl: async (path: string) => {
      const own = path.includes(h.CALLER) && !path.includes(h.OTHER);
      return { data: { signedUrl: own ? 'own' : h.MARK }, error: null };
    },
    createSignedUrls: async () => ({ data: [{ signedUrl: h.MARK }], error: null }),
    createSignedUploadUrl: async (path: string) => {
      h.wrote('createSignedUploadUrl', path);
      return { data: { signedUrl: 'new', path, token: 't' }, error: null };
    },
    getPublicUrl: () => ({ data: { publicUrl: h.MARK } }),
  };
  const signedIn = (role?: string) => ({
    ...{ id: h.CALLER, email: 'caller@example.test', user_metadata: {} },
    app_metadata: role ? { role } : {},
  });
  const callers = new Map<string, unknown>([
    ['client', signedIn()],
    ...['adviser', 'paraplanner', 'compliance', 'viewer'].map(
      (role) => [role, signedIn(role)] as const,
    ),
  ]);
  const other = { id: h.OTHER, email: 'other@example.test', user_metadata: { mark: h.MARK } };
  const admin = new Proxy(
    {},
    {
      get:
        (_target, name) =>
        async (...given: unknown[]) => {
          if (!/^(get|list)/.test(String(name))) h.wrote(`auth.${String(name)}`, given);
          return { data: { user: other, users: [other] }, error: null };
        },
    },
  );
  return {
    createClient: () => ({
      auth: {
        getUser: async (token: string) =>
          callers.has(token)
            ? { data: { user: callers.get(token) }, error: null }
            : { data: { user: null }, error: { message: 'invalid token' } },
        signInWithPassword: async () => ({ data: { user: null }, error: { message: 'refused' } }),
        admin,
      },
      from: query,
      schema: () => ({ from: query }),
      rpc: async (name: string, given: unknown) => {
        if (name.startsWith('check_auth_rate_limit')) {
          const resetAt = Date.now() + 60_000;
          return { data: { allowed: true, remaining: 5, resetAt, blocked: false }, error: null };
        }
        h.wrote(`rpc ${name}`, given);
        return { data: null, error: null };
      },
      storage: {
        from: () => bucket,
        listBuckets: async () => ({ data: [], error: null }),
        getBucket: async () => ({ data: {}, error: null }),
        createBucket: async () => ({ data: {}, error: null }),
        updateBucket: async () => ({ data: {}, error: null }),
      },
    }),
  };
});

/**
 * Answers without a sign-in and is not in `route-auth-classification.ts`: a route of
 * a small function, or one that asks for something else than a session.
 */
const OPEN_FOR_ANOTHER_REASON = {
  'says that the service runs, or its name': [
    'agent-hub GET /agent-hub/health',
    'calculators GET /calculators/health',
    'funds GET /funds/health',
    'main GET /ai-intelligence',
    'main GET /esign',
    'main GET /esign/health',
    'main GET /tasks-digest',
    'notifications GET /notifications/health',
    'operating-manual GET /operating-manual/health',
    'reports GET /reports/health',
    'wills GET /wills/health',
  ],
  'part of the public website': [
    'calculators POST /calculators/report',
    'funds GET /funds/website',
    'wills GET /wills/status',
  ],
  'tells an agent where to sign in, or signs it in': [
    'agent-hub GET /agent-hub/mcp/.well-known/oauth-protected-resource',
    'main GET /mcp/password-vault/.well-known/oauth-protected-resource',
    'main POST /broker-token',
  ],
  'asks for the secret in a link, or the code on a document': [
    'agent-hub PUT /agent-hub/files/:token{[A-Za-z0-9_-]{43}}',
    'main GET /esign/consent/active',
    'main GET /esign/sign-by-token/:token',
    'main GET /esign/signer/download/:token',
    'main GET /newsletter/confirm',
    'main POST /esign/signer/attachment',
    'main POST /esign/signer/kba',
    'main POST /esign/signer/pause',
    'main POST /esign/signer/reject',
    'main POST /esign/signer/resend-otp',
    'main POST /esign/signer/saved-signature',
    'main POST /esign/signer/submit',
    'main POST /esign/signer/validate',
    'main POST /esign/signer/verify-otp',
    'main POST /esign/verify-hash',
    'wills POST /wills/verify',
  ],
};
/** Public, but it answers the made-up grant as if the sign-in were missing. */
const REFUSES_A_MADE_UP_GRANT = 'main POST /quality-issues/sourcemap-grant/verify';

const STAFF = ['adviser', 'paraplanner', 'compliance', 'viewer'];
/** Hands somebody a record with the mark, or names the other client, and is meant to. */
const MEANT_TO: { why: string; who: string[]; routes: string[] }[] = [
  {
    why: 'the providers, the products, and which details each kind of policy has',
    who: ['client', ...STAFF],
    routes: [
      'main GET /integrations/custom-keys',
      'main GET /integrations/providers',
      'main GET /integrations/schemas',
      'main GET /product-management/products/:id',
      'main GET /product-management/providers',
    ],
  },
  {
    why: "an entry in the caller's own calendar may name any client",
    who: STAFF,
    routes: ['main POST /calendar/events', 'main POST /calendar/reminders'],
  },
  {
    why: "the form templates are the practice's, and an adviser keeps them",
    who: ['adviser'],
    routes: [
      'main GET /form-templates',
      'main PATCH /form-templates/:id',
      'main PUT /form-templates/:id/mappings',
    ],
  },
  {
    why: 'a paraplanner prepares a record of advice for any adviser',
    who: ['paraplanner', 'compliance'],
    routes: [
      'main GET /advice-engine/roa/client/:clientId/context',
      'main POST /advice-engine/roa/drafts',
    ],
  },
  {
    why: 'compliance keeps the list of staff',
    who: ['compliance'],
    routes: ['main GET /personnel/list'],
  },
];
const meantTo = (as: string) =>
  MEANT_TO.filter(({ who }) => who.includes(as)).flatMap(({ routes: names }) => names);
/** Compliance opens and changes every draft of a record of advice. */
const isDraftForCompliance = (as: string, name: string) =>
  as === 'compliance' && name.includes(' /advice-engine/roa/drafts');

interface Route {
  /** As a failure names it: `main GET /tasks/all`, `funds GET /funds/website`. */
  name: string;
  method: string;
  router: Awaited<ReturnType<typeof everyRouter>>[number]['router'];
  /** The address inside its router, with the other client and their record filled in. */
  path: string;
}
const routes: Route[] = [];
const named = (server: string, method: string, address: string) =>
  [
    server === MAIN_FUNCTION ? 'main' : server,
    method,
    address.replace(PREFIX, '').replace(/\/$/, '') || '/',
  ].join(' ');
const open = new Set([
  ...publicUrls().urls.map(({ method, url }) => named(MAIN_FUNCTION, method, url)),
  ...Object.values(OPEN_FOR_ANOTHER_REASON).flat(),
]);

/** `:clientId` becomes the other client, any other part of an address their record. */
const filledIn = (pattern: string) =>
  pattern
    .replace(/:token\{[^/]*/g, 'x'.repeat(43))
    .replace(/:(\w+)(\{[^}]*\})?\??/g, (_part, name: string) => {
      if (name === 'domain') return 'risk';
      if (name === 'step') return '1';
      if (name === 'willId') return `${h.OTHER}-last_will-v1`;
      return /client|user|person|owner|applicant/i.test(name) ? h.OTHER : h.RECORD;
    })
    .replace(/\*/g, 'x');

beforeAll(async () => {
  await alignFileGlobal();
  for (const { server, mount, router } of await everyRouter(h.mounted)) {
    const seen = new Set<string>();
    for (const { method, path } of router.routes) {
      const name = named(server, method, mount + path);
      // `ALL` is how Hono keeps middleware, and a route with middleware is listed twice.
      if (method === 'ALL' || seen.has(name)) continue;
      seen.add(name);
      routes.push({ name, method, router, path: filledIn(path) });
    }
  }
}, 120_000);

const THEM = {
  ...{ clientId: h.OTHER, client_id: h.OTHER, userId: h.OTHER, user_id: h.OTHER },
  ...{ clientUserId: h.OTHER, applicantId: h.OTHER, id: h.RECORD, policyId: h.RECORD },
  ...{ applicationId: h.RECORD, providerId: h.RECORD, categoryId: 'risk_planning' },
  ...{ key: `user_profile:${h.OTHER}:personal_info`, uploadedBy: h.OTHER },
};
/** One form with what every route asks for, so that none stops at a missing answer. */
const FORM = {
  ...{ ...THEM, name: 'Someone', title: 'Something', email: 'other@example.test', role: 'client' },
  ...{ firstName: 'Some', lastName: 'One', type: 'last_will', status: 'draft', version: 1 },
  ...{ message: 'Hello', content: 'Hello', body: 'Hello', subject: 'Hello', recipients: [h.OTHER] },
  ...{ inputs: {}, inputData: {}, results: {}, data: { a: 1 }, answers: {}, responses: {} },
  ...{ consent: true, consentAccepted: true, confirmed: true, ids: [h.RECORD], items: [] },
  ...{ accountStatus: 'approved', applicationData: { a: 1 }, applicationStatus: 'approved' },
  ...{ sessionId: h.RECORD, answer: 'Hello', messages: [{ role: 'user', content: 'Hello' }] },
  ...{ transactional: { email: true, sms: true }, marketing: { email: true, sms: true } },
  ...{ frequency: 'daily', service: 'risk', serviceLabel: 'Risk', changeType: 'cover' },
  ...{
    changeTypeLabel: 'Cover',
    start_at: '2027-01-04T08:00:00.000Z',
    due_at: '2027-01-04T08:00:00.000Z',
  },
  ...{ end_at: '2027-01-04T09:00:00.000Z', formId: 'risk-fna-step1', domain: 'risk' },
  ...{ fileName: 'form.pdf', base64Content: 'JVBERi0=', token: 'a'.repeat(40), platform: 'web' },
};
/** The same words mean something else to these. */
const BODIES: Record<string, object> = {
  'main PUT /personnel/:id': { ...FORM, role: 'adviser', status: 'active' },
  'main PUT /calendar/events/:id': { ...FORM, status: 'scheduled' },
  'main POST /calendar/reminders': { ...FORM, type: 'follow_up', status: 'pending' },
  'main PUT /calendar/reminders/:id': { ...FORM, type: 'follow_up', status: 'pending' },
};
const FILE_UPLOADS = [
  'main POST /profile/upload',
  'main POST /integrations/policy-documents/upload',
];
function fileForm() {
  const form = new FormData();
  for (const [name, value] of Object.entries(THEM)) form.append(name, value);
  form.append('file', new File(['%PDF-1.4'], 'form.pdf', { type: 'application/pdf' }));
  return form;
}

/** Changes something of the other client's: it names them, or it is under their record's number. */
const isTheirs = ({ at, words }: { at: string; words: string }) =>
  words.includes(h.OTHER) || (at.includes(h.RECORD) && !at.includes(h.CALLER));

async function ask({ name, method, router, path }: Route, as?: string) {
  h.writes.length = 0;
  h.sent.length = 0;
  h.made.clear();
  const headers: Record<string, string> = as ? { Authorization: `Bearer ${as}` } : {};
  let body: string | FormData | undefined;
  if (FILE_UPLOADS.includes(name)) body = fileForm();
  else if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(BODIES[name] ?? FORM);
  }
  const address = `http://localhost${path}?${new URLSearchParams(THEM)}`;
  const response = await router.request(address, { method, headers, body });
  return { status: response.status, text: await response.text() };
}

describe('every route of all eight functions', () => {
  it('is asked (so a broken scan cannot pass)', () => {
    expect(h.mounted.length).toBeGreaterThan(80);
    expect(routes.length).toBeGreaterThan(1000);
    expect(new Set(routes.map(({ name }) => name.split(' ')[0])).size).toBe(8);
    expect(open.size).toBeGreaterThan(80);
  });

  it('refuses a caller who is not signed in, unless it is public on purpose', async () => {
    const answered: string[] = [];
    for (const route of routes) {
      const { status } = await ask(route);
      if (status !== 401 && status !== 403) answered.push(route.name);
    }
    expect([...answered, REFUSES_A_MADE_UP_GRANT].sort()).toEqual([...open].sort());
  }, 60_000);

  it.each(['client', ...STAFF])(
    "gives a signed-in %s nothing of somebody else's, and changes nothing of theirs",
    async (as) => {
      const found = new Map<string, string>();
      const unproven: string[] = [];
      for (const route of routes) {
        const { name } = route;
        if (open.has(name) || isDraftForCompliance(as, name)) continue;
        const { status, text } = await ask(route, as);
        const changed = h.writes.find(isTheirs);
        if (changed) found.set(name, `writes ${changed.words.slice(0, 200)}`);
        else if (h.sent.some((sent) => sent.includes(h.MARK))) found.set(name, 'sends it on');
        else if (text.includes(h.MARK)) found.set(name, 'answers with it');
        // One that got as far as asking another service is past its checks.
        else if ((status === 400 || status >= 500) && h.sent.length === 0) {
          unproven.push(`${name} ${status} ${text.slice(0, 200)}`);
        }
      }
      const known = meantTo(as);
      expect([...found].filter(([name]) => !known.includes(name))).toEqual([]);
      expect(known.filter((name) => !found.has(name) && !isDraftForCompliance(as, name))).toEqual(
        [],
      );
      expect(unproven).toEqual([]);
    },
    60_000,
  );
});
