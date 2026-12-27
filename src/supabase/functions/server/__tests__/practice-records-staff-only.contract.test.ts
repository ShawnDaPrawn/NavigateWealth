/**
 * A client's own sign-in reads what was published to them, and opens nothing
 * else of the practice's work.
 *
 * WHY THIS EXISTS. The access rule for a client's records let the client
 * themselves through everywhere, so a client who sent the requests by hand could
 * publish an analysis their adviser had not finished, change its figures, or
 * delete it for good. No page of the portal sends any of these; the app's client
 * pages only read the published analysis.
 *
 * It asks every route of these routers, as they are registered, so a new one is
 * covered on the day it is written. WHEN THIS FAILS, use `assertStaffClientAccess`
 * or `assertStaffRecordAccess`. Add the route to `READ_BY_THE_CLIENT` only when a
 * page of the portal really opens it, and only when it shows nothing unpublished.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import * as kv from '../kv_store.tsx';
import docs from '../estate-planning-fna-docs-routes.ts';
import estate from '../estate-planning-fna-session-routes.ts';
import wills from '../estate-planning-fna-will-routes.ts';
import investment from '../investment-ina-routes.ts';
import medical from '../medical-fna-routes.ts';
import retirement from '../retirement-fna-routes.ts';
import risk from '../risk-planning-fna-routes.ts';
import tax from '../tax-planning-fna-routes.ts';
import taxAgent from '../tax-agent-routes.ts';
import willChat from '../will-chat-routes.ts';
import { request, routeRegistrations } from './helpers/contract-harness.ts';

const CLIENT = '11111111-1111-4111-8111-111111111111';

const caller = vi.hoisted(() => ({ role: 'client' }));
/** What every key holds, beside whose it is. */
const stored = vi.hoisted(() => ({ status: 'published', adjustments: {} as object }));
const storage = vi.hoisted(() => vi.fn());

vi.mock('../stderr-logger.ts', async () => {
  const { makeLoggerMock } = await import('./helpers/contract-harness.ts');
  return makeLoggerMock();
});
/** Any use of the database or the file store is counted; none is expected. */
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => new Proxy({}, { get: storage }) }));
vi.mock('../ai-usage-limit.ts', () => ({ chargeAiUsage: vi.fn(async () => null) }));
vi.mock('../fna-intake-adviser-resolver.ts', () => ({
  resolveClientAdviserUserId: vi.fn(async () => null),
}));
vi.mock('../fna-auth.ts', async (original) => ({
  ...(await original<typeof import('../fna-auth.ts')>()),
  authenticateUser: vi.fn(async () => ({ id: CLIENT, email: 'me@example.test', ...caller })),
}));
/** Every key holds the client's own record. */
vi.mock('../kv_store.tsx', () => {
  const own = () => ({
    id: '11111111-1111-4111-8111-111111111111-v1',
    clientId: '11111111-1111-4111-8111-111111111111',
    ...stored,
    version: 1,
    inputs: {},
    results: {},
    messages: [],
  });
  const written = () => vi.fn(async () => true);
  return {
    get: vi.fn(async (key: string) => (key.endsWith(':list') ? [own().id] : own())),
    mget: vi.fn(async (keys: string[]) => keys.map(own)),
    getByPrefix: vi.fn(async () => [own()]),
    set: written(),
    mset: written(),
    del: written(),
    mdel: written(),
    setIfAbsent: written(),
    setIfFieldEquals: written(),
    delIfFieldEquals: written(),
  };
});

const RECORD = `${CLIENT}-v1`;
/** A chat's id ends in its own way; its client is read from it. */
const ROUTERS: Record<string, { app: unknown; session?: string }> = {
  risk: { app: risk },
  medical: { app: medical },
  retirement: { app: retirement },
  tax: { app: tax },
  estate: { app: estate },
  wills: { app: wills },
  docs: { app: docs },
  investment: { app: investment },
  willChat: { app: willChat, session: `${CLIENT}-wc-1` },
  taxAgent: { app: taxAgent, session: `${CLIENT}-ta-1` },
};

/** What the portal opens with the client's own sign-in: the published analysis. */
const READ_BY_THE_CLIENT = [
  'risk GET /client/:clientId/latest',
  'medical GET /client/:clientId/latest-published',
  'retirement GET /client/:clientId/latest-published',
  'tax GET /client/:clientId/latest-published',
  'estate GET /client/:clientId/latest-published',
  'investment GET /client/:clientId/latest-published',
];
/** Whether the service runs. These name no client. */
const NAMES_NO_CLIENT = /^\S+ GET (\/|\/health|\/status)?$/;

const BODY = {
  clientId: CLIENT,
  clientName: 'Test Client',
  type: 'last_will',
  data: { a: 1 },
  inputs: {},
  inputData: {},
  results: {},
  finalResults: {},
  message: 'Hello',
};

const routes = Object.entries(ROUTERS).flatMap(([name, { app, session = RECORD }]) =>
  routeRegistrations(app)
    .filter(({ method }) => method !== 'ALL')
    .map(({ method, path }) => ({
      name: `${name} ${method} ${path}`,
      app: new Hono().route('/', app as Hono),
      method,
      address: path
        .replace(':clientId', CLIENT)
        .replace(':sessionId', session)
        .replace(':willId', `${CLIENT}-last_will-v1`)
        .replace(':fnaId', RECORD)
        .replace(':docId', 'doc-1'),
    })),
);
const staffRoutes = routes.filter(
  ({ name }) => !READ_BY_THE_CLIENT.includes(name) && !NAMES_NO_CLIENT.test(name),
);

const ask = ({ app, method, address }: (typeof routes)[number]) =>
  request(app, address, { method, body: method === 'GET' ? undefined : BODY });

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'set' } });
  vi.clearAllMocks();
  caller.role = 'client';
  Object.assign(stored, { status: 'published', adjustments: {} });
});

describe("a client's own sign-in", () => {
  it('is asked about every route there is, so a broken list cannot pass', () => {
    expect(staffRoutes.length).toBeGreaterThan(65);
    const names = routes.map(({ name }) => name);
    expect(READ_BY_THE_CLIENT.filter((name) => !names.includes(name))).toEqual([]);
  });

  it.each(staffRoutes)('is refused $name', async (route) => {
    const res = await ask(route);

    expect([res.status, (await res.json()).code]).toEqual([403, 'FORBIDDEN_STAFF_ONLY']);
    for (const write of ['set', 'mset', 'del', 'mdel', 'setIfAbsent'] as const) {
      expect(kv[write]).not.toHaveBeenCalled();
    }
    expect(storage).not.toHaveBeenCalled();
  });

  describe.each(routes.filter(({ name }) => READ_BY_THE_CLIENT.includes(name)))(
    'opens $name',
    (route) => {
      it('without the reasons for what the adviser changed', async () => {
        stored.adjustments = { figure: 2, reason: 'For the file', notes: 'For the file' };
        const res = await ask(route);

        expect(res.status).toBe(200);
        const { data } = await res.json();
        expect(data).toMatchObject({ clientId: CLIENT, status: 'published' });
        expect(data.adjustments).toEqual({ figure: 2 });
      });

      it('once it is published', async () => {
        stored.status = 'draft';
        const res = await ask(route);

        expect([res.status, (await res.json()).data]).toEqual([200, null]);
      });
    },
  );
});
