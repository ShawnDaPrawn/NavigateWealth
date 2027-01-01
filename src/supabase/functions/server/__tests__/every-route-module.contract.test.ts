// @vitest-environment node
/**
 * Every route for staff of all eight functions, asked at the door by a colleague who was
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
  ...['POST /notes/:id/convert-to-task', 'POST /transcription/transcribe'],
  'GET /integrations/dashboard-stats',
].map((route) => `main ${route}`);

/** No screen asks these, so they are in no module. */
const SUPER_ADMIN_ONLY = ['/requests', '/openclaw', '/auth', '/csp-report', '/sitemap'];

/** Checked by `authenticateUser` (`fna-auth.ts`), which does not know of modules yet. */
const BY_ROLE_ALONE = [
  ...['/fna', '/ina', '/fna-intake', '/estate-planning-fna', '/medical-fna', '/retirement-fna'],
  ...['/risk-planning-fna', '/tax-planning-fna', '/form-templates', '/prefill', '/tax-agent'],
  '/will-chat',
];

/** How a route says that it is for a super admin, and for nobody else. */
const FOR_A_SUPER_ADMIN = /FORBIDDEN_SUPER_ADMIN|\[super_admin\]|(only a|forbidden:) super admin/i;

const familyIn = (families: string[], name: string) =>
  families.find((family) => `${name.split(' ')[2]}/`.startsWith(`${family}/`));

const ALL = Object.fromEntries(Object.keys(moduleActions).map((name) => [name, { access: true }]));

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
    const open = (await answers(forStaff, 'admin'))
      .filter(({ refused }) => !refused)
      .map(({ name }) => familyIn(BY_ROLE_ALONE, name) ?? name);
    expect([...new Set(open)].sort()).toEqual([...EVERY_ADMIN, ...BY_ROLE_ALONE].sort());
  }, 60_000);

  it('answers one who has every module, unless it is meant for a super admin', async () => {
    h.modules = ALL;
    const unexpected = (await answers(forStaff, 'admin')).filter(
      ({ name, refused, text }) =>
        refused && !FOR_A_SUPER_ADMIN.test(text) && !familyIn(SUPER_ADMIN_ONLY, name),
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
