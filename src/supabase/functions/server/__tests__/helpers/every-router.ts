/**
 * Every router of all nine Edge Functions, with the address it is mounted at.
 *
 * The main function loads a router when the first request for it arrives. The
 * test that uses this replaces `../lazy-router.ts` with one that only writes the
 * mounts down, and hands them over:
 *
 *   vi.mock('../lazy-router.ts', () => ({
 *     lazy: (_app: unknown, path: string, load: Mount['load']) => mounted.push({ path, load }),
 *   }));
 */
import type { Hono } from 'npm:hono';
import { createApp } from '../../create-app.ts';
import { createAdviceRecordsApp } from '../../../advice-records/app.ts';
import { createAgentHubApp } from '../../../agent-hub/app.ts';
import { createCalculatorsApp } from '../../../calculators/app.ts';
import { createFundsApp } from '../../../funds/app.ts';
import { createNotificationsApp } from '../../../notifications/app.ts';
import { createManualApp } from '../../../operating-manual/app.ts';
import { createReportsApp } from '../../../reports/app.ts';
import { createWillsApp } from '../../../wills/app.ts';
import { filledIn, type Route } from './made-up-request.ts';
import { PREFIX } from './public-surface.ts';

export const MAIN_FUNCTION = 'make-server-91ed8379';

export interface Mount {
  path: string;
  load: () => Promise<{ default: unknown }>;
}

export interface MountedRouter {
  /** The Edge Function that serves it. */
  server: string;
  /** Where it is mounted, in front of the paths it registers. */
  mount: string;
  router: Hono;
}

const SMALL: [string, () => Hono][] = [
  ['advice-records', createAdviceRecordsApp],
  ['agent-hub', createAgentHubApp],
  ['calculators', createCalculatorsApp],
  ['funds', createFundsApp],
  ['notifications', createNotificationsApp],
  ['operating-manual', createManualApp],
  ['reports', createReportsApp],
  ['wills', createWillsApp],
];

export async function everyRouter(mounted: Mount[]): Promise<MountedRouter[]> {
  // Its own routes are the health checks. Making it writes the mounts down.
  const root = createApp() as unknown as Hono;
  const loaded = await Promise.all(mounted.map(({ load }) => load()));
  return [
    { server: MAIN_FUNCTION, mount: '', router: root },
    ...loaded.map((module, index) => ({
      server: MAIN_FUNCTION,
      mount: mounted[index].path,
      router: module.default as Hono,
    })),
    ...SMALL.map(([server, create]) => ({ server, mount: '', router: create() })),
  ];
}

/** How a route is named in a list or a failure: `main GET /tasks/all`. */
export const routeName = (server: string, method: string, address: string) =>
  [
    server === MAIN_FUNCTION ? 'main' : server,
    method,
    address.replace(PREFIX, '').replace(/\/$/, '') || '/',
  ].join(' ');

/**
 * Every route of all nine functions, ready to be asked (`askRoute`). Asked at its own
 * router, or `throughTheDoor`: at the function, by its whole address, as the app does. That
 * needs a `lazy` that mounts too.
 */
export async function everyRoute(
  mounted: Mount[],
  { throughTheDoor = false } = {},
): Promise<Route[]> {
  const routes: Route[] = [];
  const routers = await everyRouter(mounted);
  const door = routers[0].router;
  for (const { server, mount, router } of routers) {
    const atTheDoor = throughTheDoor && mount !== '';
    const seen = new Set<string>();
    for (const { method, path } of router.routes) {
      const name = routeName(server, method, mount + path);
      // `ALL` is how Hono keeps middleware, and a route with middleware is listed twice.
      if (method === 'ALL' || seen.has(name)) continue;
      seen.add(name);
      routes.push({
        ...{ name, method, router: atTheDoor ? door : router },
        path: (atTheDoor ? PREFIX + mount : '') + filledIn(path),
      });
    }
  }
  return routes;
}
