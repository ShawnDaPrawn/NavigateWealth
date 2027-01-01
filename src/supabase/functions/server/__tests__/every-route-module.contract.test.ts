// @vitest-environment node
/**
 * Every route for staff of all nine functions, asked at the door by a colleague who was
 * given no module, and by one who was given them all.
 *
 * WHY THIS EXISTS. A super admin decides per colleague which modules they may open. For a
 * long time only the browser kept to that: on the server the role was enough, so whoever
 * sent the request by hand read what the sidebar hid. The sign-in check now goes by the
 * module too (`roleHere` in `auth-mw.ts`, `admin-modules.ts`), and this asks every route
 * whether it does.
 *
 * WHEN THIS FAILS it names the route.
 * - It answers a colleague without any module: nothing in it asks for a role. Put
 *   `requireAdmin` in front of it, or ask for the role the sign-in check gives.
 * - It refuses a colleague with every module: it is not in `admin-modules.ts`, so it is open
 *   to a super admin only. Enter it there, or here if that is meant.
 * - It refuses a colleague their own record: its check has to let the person themself through
 *   before it asks for a role.
 * - It lets a colleague change something who may only look, or send, publish, approve or
 *   delete without that right: name its action in `ACTIONS` of `admin-modules.ts`. If it only
 *   reads, enter it there as `open` and below in `THEY_READ`.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { alignFileGlobal } from './helpers/contract-harness.ts';
import { everyRoute } from './helpers/every-router.ts';
import { aboutThemself, askRoute, type Route } from './helpers/made-up-request.ts';
import { moduleActions } from '../../../../shared/personnel-permissions.ts';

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
    modules: {} as Record<string, { access: boolean }> | null,
    /** Leaves the table of actions out, so that only a route's own guard is asked. */
    anyAction: false,
  };
});

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../lazy-router.ts', async (original) => {
  const { lazy } = await original<typeof import('../lazy-router.ts')>();
  return {
    lazy: (...[app, path, load]: Parameters<typeof lazy>) => {
      h.mounted.push({ path, load });
      lazy(app, path, load);
    },
  };
});
vi.mock('../admin-modules.ts', async (original) => {
  const table = await original<typeof import('../admin-modules.ts')>();
  return {
    ...table,
    allows: (...asked: Parameters<typeof table.allows>) => h.anyAction || table.allows(...asked),
  };
});
vi.mock('../kv_store.tsx', async () => ({
  ...(await import('./helpers/contract-harness.ts')).makeKvMock(),
  get: async (key: string) => {
    if (key !== `permissions:${h.CALLER}`) return null;
    if (h.modules === null) throw new Error('The store does not answer');
    return { personnelId: h.CALLER, modules: h.modules };
  },
}));
vi.mock('../supabase-sdk.ts', () => {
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
        getUser: async (role: string) => ({
          data: {
            user: {
              ...{ id: h.CALLER, email: 'caller@example.test', user_metadata: {} },
              app_metadata: role === 'client' ? {} : { role },
            },
          },
          error: null,
        }),
        admin: {},
      },
      from: () => query,
      schema: () => ({ from: () => query }),
      rpc: async () => ({ data: null, error: null }),
      storage: { from: () => query },
    }),
  };
});

/** What every admin has, whatever else they were given. */
const EVERY_ADMIN = [
  ...['GET /admin/stats', 'GET /admin-audit/actors', 'GET /admin-audit/log'],
  ...['GET /kv-cleanup/status', 'POST /kv-cleanup/run', 'GET /profile/all-users'],
  ...['GET /notes', 'POST /notes', 'GET /notes/:id', 'PUT /notes/:id', 'DELETE /notes/:id'],
  'POST /notes/:id/summarise',
  ...['POST /transcription/transcribe', 'GET /integrations/dashboard-stats'],
].map((route) => `main ${route}`);

/** Asked with a body, and nothing changes. */
const THEY_READ = [
  'main POST /brand/guidelines/pdf',
  'main POST /communication/groups/preview',
  'main POST /quality-issues/events/search',
  'main POST /reporting/client-overview-pdf',
  'main POST /tax-planning-fna/client/:clientId/auto-populate',
  'reports POST /reports/policy-summary/:clientId',
];

/** What a colleague who was given everything else may still not do. */
const BY_ACTION = {
  approve: [
    'POST /admin/applications/:applicationId/approve',
    'POST /admin/applications/:applicationId/decline',
  ],
  publish: [
    ...['article', 'image', 'text'].map((kind) => `POST /linkedin/share/${kind}`),
    ...['publish', 'reshare', 'retry-undelivered', 'schedule', 'unpublish'].map(
      (act) => `POST /publications/articles/:id/${act}`,
    ),
  ],
  send: [
    ...['', '/:id/cancel', '/:id/send'].map((rest) => `POST /communication/campaigns${rest}`),
    ...['POST /communication/send', 'POST /communication/upload', 'POST /esign/campaigns'],
    ...['invites', 'recall', 'remind'].map((act) => `POST /esign/envelopes/:envelopeId/${act}`),
    ...['POST /esign/maintenance/bulk-remind', 'POST /esign/maintenance/bulk-void'],
    ...['POST /esign/packet-runs', 'POST /esign/packets', 'DELETE /esign/packets/:id'],
    ...['POST /esign/webhooks', 'PATCH /esign/webhooks/:id', 'DELETE /esign/webhooks/:id'],
    ...['POST /esign/webhooks/:id/rotate-secret', 'POST /esign/webhooks/deliveries/:id/replay'],
    // These name it themselves, and the table has to agree.
    ...['cancel', 'publish', 'resume', 'schedule', 'send-now', 'test'].map(
      (act) => `POST /newsletter-studio/campaigns/:id/${act}`,
    ),
    ...['DELETE /newsletter-studio/campaigns/:id/publish', 'POST /newsletter-studio/process'],
  ],
};

/** A right to change something will do: their module knows no `delete`, or they take a part
 * out of something. */
const DELETED_BY_A_CHANGE = [
  'advice-records DELETE /advice-records/:id',
  'advice-records DELETE /advice-records/:id/files/:file',
  ...[
    ...['/advice-engine/roa/drafts/:draftId', '/ai-intelligence/history', '/ai-management/kb/:id'],
    ...['/compliance/entities/:id', '/compliance/entities/:id/persons/:personId'],
    ...['/compliance/records/lists/:id', '/compliance/records/lists/:id/entries/:reference'],
    ...['/compliance/records/lists/:id/uploads/:uploadId', '/compliance/records/obligations/:id'],
    ...['/compliance/records/registers/:id/:entryId', '/compliance/reports/:id'],
    '/compliance/rmcp/draft',
    '/compliance/subjects/:id/requirements/:requirementId/documents/:docId',
    ...['/esign/branding', '/esign/envelopes/:envelopeId/documents/:documentId'],
    ...['/esign/envelopes/:envelopeId/fields/:fieldId', '/esign/envelopes/:envelopeId/manifest'],
    ...['/form-packs/:id', '/notes/:id', '/quality-issues/filters/:id'],
    ...['/profile/avatar/:userId', '/publications/articles/:articleId/tags/:tagId'],
    '/reporting/definitions/:id',
    '/resources/calculators/:calculatorId/scenarios/:clientId/:scenarioId',
    ...['/submissions/:id', '/todo/attachments/:taskId/:fileId', '/vasco/index'],
  ].map((route) => `main DELETE ${route}`),
];

/** No screen asks these, so they are in no module. */
const SUPER_ADMIN_ONLY = ['/requests', '/openclaw', '/auth', '/csp-report', '/sitemap'];

/** How a route says that it is for a super admin, and for nobody else. */
const FOR_A_SUPER_ADMIN = /FORBIDDEN_SUPER_ADMIN|\[super_admin\]|(only a|forbidden:) super admin/i;

const inNoModule = (name: string) =>
  SUPER_ADMIN_ONLY.some((family) => `${name.split(' ')[2]}/`.startsWith(`${family}/`));

/** Every module, with what may be done in it. Nothing named: everything, as older records are. */
const every = (may?: (actions: readonly string[]) => string[]) =>
  Object.fromEntries(
    Object.entries(moduleActions).map(([name, actions]) => [
      name,
      { access: true, ...(may && { capabilities: ['view', ...may(actions)] }) },
    ]),
  );
const ALL = every();

const answers = async (routes: Route[], as: string) => {
  const given: { name: string; refused: boolean; text: string }[] = [];
  for (const route of routes) {
    const { status, text } = await askRoute(route, as);
    given.push({ name: route.name, refused: [401, 403].includes(status), text });
  }
  return given;
};

/** Every route that turns a client away and not a super admin. */
let forStaff: Route[] = [];
/** Every route that answers a client who asks about themself. */
let aboutOneself: Route[] = [];

beforeAll(async () => {
  await alignFileGlobal();
  const routes = await everyRoute(h.mounted, { throughTheDoor: true });
  const own = routes.map(aboutThemself);
  const toClient = await answers(routes, 'client');
  // Some routes ask the record of a super admin too: whoever is not in `SUPER_ADMIN_EMAILS`.
  h.modules = ALL;
  const toSuperAdmin = await answers(routes, 'super_admin');
  const toThemself = await answers(own, 'client');
  forStaff = routes.filter((_, at) => toClient[at].refused && !toSuperAdmin[at].refused);
  aboutOneself = own.filter((_, at) => !toThemself[at].refused);
}, 120_000);

describe('every route for staff', () => {
  it('is asked (so a broken scan cannot pass)', () => {
    expect(forStaff.length).toBeGreaterThan(850);
    expect(aboutOneself.length).toBeGreaterThan(240);
  });

  it('refuses a colleague who was not given its module', async () => {
    h.modules = {};
    const open = (await answers(forStaff, 'admin')).filter(({ refused }) => !refused);
    expect(open.map(({ name }) => name).sort()).toEqual(EVERY_ADMIN.sort());
  }, 60_000);

  it('answers one who has every module, unless it is meant for a super admin', async () => {
    h.modules = ALL;
    const unexpected = (await answers(forStaff, 'admin')).filter(
      ({ name, refused, text }) => refused && !FOR_A_SUPER_ADMIN.test(text) && !inNoModule(name),
    );
    expect(unexpected).toEqual([]);
  }, 60_000);

  it('leaves a colleague without a module what is their own, as it does a client', async () => {
    h.modules = {};
    const refused = (await answers(aboutOneself, 'admin')).filter(({ refused }) => refused);
    expect(refused).toEqual([]);
  }, 60_000);

  it.each([
    { given: { 'ai-management': { access: true } }, status: 200 },
    { given: { 'ai-management': { access: false }, clients: { access: true } }, status: 403 },
    { given: null, status: 503 },
  ])('goes by what the record says of the module: $given', async ({ given, status }) => {
    h.modules = given;
    const agents = forStaff.find(({ name }) => name === 'main GET /ai-management/agents')!;
    expect((await askRoute(agents, 'admin')).status).toBe(status);
  });
});

describe('every route for staff that changes something', () => {
  /** Those that answer a colleague who was given everything in every module. */
  let changes: Route[] = [];
  beforeAll(async () => {
    h.modules = ALL;
    const asked = forStaff.filter(({ name }) => !/^\S+ GET /.test(name));
    const given = await answers(asked, 'admin');
    changes = asked.filter((_, at) => !given[at].refused);
  }, 60_000);

  /** What a colleague with these actions in every module is refused. */
  const closedTo = async (may: (actions: readonly string[]) => string[]) => {
    h.modules = every(may);
    const given = await answers(changes, 'admin');
    return given.filter(({ refused }) => refused).map(({ name }) => name);
  };

  it('is closed to a colleague who may only look, unless it reads', async () => {
    const closed = await closedTo(() => []);
    const open = changes.map(({ name }) => name).filter((name) => !closed.includes(name));
    expect(closed.length).toBeGreaterThan(400);
    const everyones = EVERY_ADMIN.filter((name) => !name.includes(' GET '));
    expect(open.sort()).toEqual([...everyones, ...THEY_READ].sort());
  }, 60_000);

  it.each(Object.entries(BY_ACTION))(
    'asks for %s',
    async (action, routes) => {
      const closed = await closedTo((actions) => actions.filter((one) => one !== action));
      expect(closed.sort()).toEqual(routes.map((route) => `main ${route}`).sort());
    },
    60_000,
  );

  it('asks for delete where a module knows it, and for a right to change something elsewhere', async () => {
    const closed = await closedTo((actions) => actions.filter((one) => one !== 'delete'));
    const deletes = changes.map(({ name }) => name).filter((name) => name.includes(' DELETE '));
    expect(closed.filter((name) => !deletes.includes(name)).sort()).toEqual([
      ...['main POST /clients/:id/close', 'main POST /clients/retention/purge'],
      'main POST /esign/maintenance/recovery-sweep',
      'main POST /esign/maintenance/retention-sweep',
      'main POST /publications/articles/bulk-delete',
      'main PUT /esign/retention',
    ]);
    const sent = BY_ACTION.send.filter((route) => route.startsWith('DELETE '));
    expect(deletes.filter((name) => !closed.includes(name)).sort()).toEqual(
      [...DELETED_BY_A_CHANGE, ...sent.map((route) => `main ${route}`)].sort(),
    );
  }, 60_000);

  it('asks for no other right than a route that names one itself', async () => {
    const withOnly = async (action: string, routes: Route[], anyAction: boolean) => {
      h.modules = every((actions) => actions.filter((one) => one === action));
      h.anyAction = anyAction;
      const given = await answers(routes, 'admin').finally(() => (h.anyAction = false));
      return routes.filter((_, at) => !given[at].refused);
    };
    const unnamed = await withOnly('none', changes, true);
    const named = changes.filter((route) => !unnamed.includes(route));
    expect(named.length).toBeGreaterThan(50);
    const refused: string[] = [];
    for (const action of new Set(Object.values(moduleActions).flat())) {
      const byItself = await withOnly(action, named, true);
      const here = await withOnly(action, byItself, false);
      const lost = byItself.filter((route) => !here.includes(route));
      refused.push(...lost.map(({ name }) => `${name} with ${action} only`));
    }
    expect(refused).toEqual([]);
  }, 60_000);

  it.each([
    { given: ['view', 'create'], status: 403 },
    { given: ['view', 'create', 'send'], status: 200 },
    { given: undefined, status: 200 },
  ])(
    'goes by E-Sign for an envelope, also where Clients is open: $given',
    async ({ given, status }) => {
      h.modules = { clients: { access: true }, esign: { access: true, capabilities: given } };
      const remind = changes.find(({ name }) =>
        name.endsWith('POST /esign/envelopes/:envelopeId/remind'),
      )!;
      const answer = await askRoute(remind, 'admin');
      expect(answer.status === 403 ? 403 : 200).toBe(status);
      expect(answer.text.includes('FORBIDDEN_ACTION')).toBe(status === 403);
    },
  );
});
