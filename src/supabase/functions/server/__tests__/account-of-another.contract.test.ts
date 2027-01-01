// @vitest-environment node
/**
 * Every route for staff, asked by an admin about the account of somebody else.
 *
 * WHY THIS EXISTS. A super admin decides per colleague which modules they may open. Whoever
 * can set a colleague's password, move their sign-in address, switch off their second step or
 * suspend them has got round that: for a while Clients was enough for all four. A colleague's
 * account is now for whoever has Personnel, a client's for whoever has Clients, and a super
 * admin's for a super admin (`ensureCanAdministerTarget` in `security-shared.ts`).
 *
 * WHEN THIS FAILS it names the route.
 * - It changes an account and is not in `CHANGES`: put `ensureCanAdministerTarget` in front of
 *   it, or a check of its own, and enter it here.
 * - It changed the account of somebody whom the caller may not touch: that check is missing
 *   or comes too late.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { alignFileGlobal } from './helpers/contract-harness.ts';
import { everyRoute } from './helpers/every-router.ts';
import { askRoute, OTHER, RECORD, type Route } from './helpers/made-up-request.ts';
import { moduleActions } from '../../../../shared/personnel-permissions.ts';

type Grants = Record<string, { access: boolean; capabilities?: string[] }>;

const h = await vi.hoisted(async () => {
  const { CALLER, OTHER } = await import('./helpers/made-up-request.ts');
  vi.stubGlobal('Deno', { env: { get: () => 'test' }, serve: () => undefined });
  vi.stubGlobal('fetch', async () => {
    throw new Error('No network in this test');
  });
  /** Rows that decide whether and as whom somebody signs in. */
  const rows = [`security:${OTHER}`, `permissions:${OTHER}`, `email_change:${OTHER}`];
  const changed: string[] = [];
  return {
    CALLER,
    OTHER,
    changed,
    mounted: [] as { path: string; load: () => Promise<{ default: unknown }> }[],
    modules: {} as Record<string, { access: boolean; capabilities?: string[] }>,
    /** Whose account it is: the role it carries, and what stands about it in the store. */
    role: undefined as string | undefined,
    stored: {} as Record<string, unknown>,
    /** The service of the accounts does not answer. */
    down: false,
    /** Passes a call on, and notes it when it is about the account. */
    noting:
      <T>(what: string, call: (...given: never[]) => T) =>
      (...given: unknown[]): T => {
        const named = [given[0]].flat();
        if (named.some((one) => one === OTHER || rows.includes(String(one)))) changed.push(what);
        return call(...(given as never[]));
      },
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
vi.mock('../rateLimiter.ts', async (original) => ({
  ...(await original<typeof import('../rateLimiter.ts')>()),
  checkRateLimit: async () => ({ allowed: true }),
}));
vi.mock('../kv_store.tsx', async () => {
  const store = (await import('./helpers/contract-harness.ts')).makeKvMock();
  const reads = ['get', 'mget', 'getByPrefix', 'getByPrefixWhereFieldEquals', 'listByPrefix'];
  return {
    ...Object.fromEntries(
      Object.entries(store).map(([name, call]) => [
        name,
        reads.includes(name) ? call : h.noting('its record', call as never),
      ]),
    ),
    get: async (key: string) =>
      key === `permissions:${h.CALLER}`
        ? { personnelId: h.CALLER, modules: h.modules }
        : (h.stored[key] ?? null),
  };
});
vi.mock('../supabase-sdk.ts', () => {
  const query: unknown = new Proxy(() => undefined, {
    get: (_target, name) =>
      name === 'then'
        ? (done: (value: unknown) => unknown) =>
            Promise.resolve({ data: null, error: null, count: 0 }).then(done)
        : () => query,
  });
  const person = () => ({
    ...{ id: h.OTHER, email: 'other@example.test', user_metadata: {} },
    app_metadata: h.role ? { role: h.role } : {},
  });
  const done = async () => ({ data: { user: person(), properties: {} }, error: null });
  return {
    createClient: () => ({
      auth: {
        getUser: async (role: string) => ({
          data: {
            user: {
              ...{ id: h.CALLER, email: 'caller@example.test', user_metadata: {} },
              app_metadata: { role },
            },
          },
          error: null,
        }),
        admin: {
          getUserById: async () =>
            h.down ? { data: null, error: { status: 500, message: 'Down' } } : done(),
          listUsers: async () => ({ data: { users: [person()], total: 1 }, error: null }),
          updateUserById: h.noting('the account', done),
          deleteUser: h.noting('the account', done),
          createUser: done,
          generateLink: done,
          inviteUserByEmail: done,
          signOut: done,
        },
      },
      from: () => query,
      schema: () => ({ from: () => query }),
      rpc: async () => ({ data: null, error: null }),
      storage: { from: () => query },
    }),
  };
});

/** What changes an account that is named to it, and who comes through its door. */
const CHANGES = {
  'POST /auth/confirm-email': 'a super admin',
  'DELETE /clients/:id': 'clients',
  'POST /clients/:id/close': 'clients',
  'POST /clients/:id/reinstate': 'clients',
  'POST /clients/:id/suspend': 'clients',
  'POST /clients/:id/unsuspend': 'clients',
  'PUT /clients/:id': 'clients',
  'PUT /personnel/:id': 'personnel',
  'PUT /personnel/permissions/:personnelId': 'personnel',
  'POST /security/:userId/2fa': 'both',
  'POST /security/:userId/email-change/request': 'both',
  'POST /security/:userId/password': 'both',
  'POST /security/:userId/suspend': 'both',
};

/** Says what a colleague may do. It is nothing to others: a client has no role that it could
 * be for, and a super admin has every module without it. */
const RIGHTS = 'PUT /personnel/permissions/:personnelId';

/** What these routes ask for, beside the usual form. */
const MORE = {
  ...{ currentPassword: 'not asked of staff', newPassword: 'twelve or more characters' },
  ...{ newEmail: 'new@example.test', enabled: false, suspended: true, role: 'viewer' },
  ...{ reason: 'A review of the account', metadata: { role: 'viewer' } },
};

/** The same request about the one account, whatever name the address gives it. */
const aboutTheAccount = (route: Route): Route => ({
  ...route,
  router: {
    request: (address, init) => {
      const theirs = (text: string) => text.replaceAll(RECORD, OTHER);
      let { body } = init ?? {};
      // This one refuses any other word.
      if (route.name.includes('/permissions/')) body = JSON.stringify({ modules: {} });
      else if (typeof body === 'string') {
        body = JSON.stringify({ ...JSON.parse(theirs(body)), ...MORE });
      }
      return route.router.request(theirs(address), { ...init, body });
    },
  },
});

const file = {
  [`user_profile:${OTHER}:personal_info`]: { userId: OTHER, accountStatus: 'approved' },
};
const onTheTeam = (role: string) => ({ [`personnel:profile:${OTHER}`]: { id: OTHER, role } });
const PEOPLE = {
  'a client': { role: undefined, stored: file },
  'a colleague': { role: 'adviser', stored: onTheTeam('adviser') },
  'a colleague whose record is gone': { role: 'admin', stored: {} },
  'somebody invited before the account had a role': {
    role: undefined,
    stored: onTheTeam('adviser'),
  },
  'a super admin': { role: 'super_admin', stored: { ...file, ...onTheTeam('super_admin') } },
};
type Whose = keyof typeof PEOPLE;

const given = (modules: readonly string[], may?: (actions: readonly string[]) => string[]) =>
  Object.fromEntries(
    Object.entries(moduleActions).map(([name, actions]) => [
      name,
      {
        access: modules.includes(name),
        ...(may && { capabilities: ['view', ...may(actions)] }),
      },
    ]),
  ) as Grants;
const ALL = Object.keys(moduleActions);

let routes: Route[] = [];
/** The routes that change this account when this caller asks them. */
async function touched(whose: Whose, as: string, modules: Grants, asked = routes) {
  Object.assign(h, { role: PEOPLE[whose].role, modules });
  const names = new Set<string>();
  // Open and closed: an account is closed once, and only a closed one is brought back.
  for (const deleted of [false, true]) {
    h.stored = { ...PEOPLE[whose].stored, [`security:${OTHER}`]: { deleted } };
    for (const route of asked) {
      h.changed.length = 0;
      await askRoute(route, as);
      if (h.changed.length > 0) names.add(route.name.replace('main ', ''));
    }
  }
  return [...names].sort();
}

const at = (...doors: string[]) =>
  Object.entries(CHANGES)
    .filter(([, door]) => doors.includes(door))
    .map(([name]) => name)
    .sort();

beforeAll(async () => {
  await alignFileGlobal();
  const every = await everyRoute(h.mounted, { throughTheDoor: true });
  routes = every.filter(({ method }) => method !== 'GET').map(aboutTheAccount);
  // Ask all of them once, as somebody who may do anything; from there only what matters.
  const names = await touched('a colleague', 'super_admin', given(ALL));
  expect(names).toEqual(Object.keys(CHANGES).sort());
  routes = routes.filter(({ name }) => names.includes(name.replace('main ', '')));
}, 120_000);

beforeEach(() => {
  h.down = false;
});

describe('the account of somebody else', () => {
  it.each(['a colleague', 'a colleague whose record is gone'] as const)(
    'is not for Clients, or anything else but Personnel: %s',
    async (whose) => {
      const others = given(ALL.filter((name) => name !== 'personnel'));
      expect(await touched(whose, 'admin', others)).toEqual([]);
      const reached = await touched(whose, 'admin', given(ALL));
      // Not through the routes of Clients, whatever else the caller has.
      expect(reached).toEqual(expect.arrayContaining(at('both')));
      expect(reached.filter((name) => at('clients').includes(name))).toEqual([]);
    },
  );

  it('is a colleague also before they opened their invitation', async () => {
    const invited = 'somebody invited before the account had a role';
    expect(await touched(invited, 'admin', given(['clients']))).toEqual([]);
    expect(await touched(invited, 'admin', given(['personnel']))).toEqual(at('personnel', 'both'));
  });

  it('is not for Personnel when it is a client', async () => {
    const others = given(ALL.filter((name) => name !== 'clients'));
    expect(await touched('a client', 'admin', others)).toEqual([RIGHTS]);
    expect(await touched('a client', 'admin', given(['clients']))).toEqual(at('clients', 'both'));
  });

  it('is only for a super admin when it is theirs', async () => {
    expect(await touched('a super admin', 'admin', given(ALL))).toEqual([RIGHTS]);
    const own = await touched('a super admin', 'super_admin', given(ALL));
    expect(own).toEqual(Object.keys(CHANGES).sort());
  });

  it('is suspended by whoever may suspend in Personnel, not by whoever may edit there', async () => {
    const withoutDelete = given(ALL, (actions) => actions.filter((one) => one !== 'delete'));
    const reached = await touched('a colleague', 'admin', withoutDelete);
    const suspend = 'POST /security/:userId/suspend';
    expect(reached).toEqual(at('personnel', 'both').filter((name) => name !== suspend));
  });

  it('is left alone while nobody can say whose it is', async () => {
    h.down = true;
    expect(await touched('a client', 'admin', given(ALL))).toEqual([RIGHTS]);
  });

  it('says where the account is managed', async () => {
    Object.assign(h, { role: 'adviser', modules: given(['clients']), stored: {} });
    const reset = routes.find(({ name }) => name.endsWith('/password'))!;
    expect(await askRoute(reset, 'admin')).toMatchObject({
      status: 403,
      text: expect.stringContaining('managed in Personnel. Ask a super admin.'),
    });
  });
});
