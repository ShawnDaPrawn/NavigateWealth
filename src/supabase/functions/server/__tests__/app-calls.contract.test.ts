// @vitest-environment node
/**
 * Every address the app calls must be one the server answers.
 *
 * WHY THIS EXISTS. The app and the server are typed apart: an address is a text
 * on one side and a pattern on the other, and nothing compares them. The tests of
 * the app replace its API client, so a call to an address that is gone passes
 * them. In December 2026 this check found some thirty such calls, in API files
 * whose tests were green. No screen used them, which was luck.
 *
 * It reads the app's source (`src/test/app-calls.ts` says how) and asks the
 * routers of all nine Edge Functions, as they are mounted, for a route that
 * fits.
 *
 * WHEN THIS FAILS, it names the call and a place that makes it. The address was
 * mistyped, or its route was renamed or removed: put the two in line. If the call
 * is right and the reader misread it, make the address easier to read, for
 * example by writing it where the request is made.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Hono } from 'npm:hono';
import { appCalls, type AppCall } from '../../../../test/app-calls.ts';
import { createApp, SERVER_PREFIX } from '../create-app.ts';
import { createAdviceRecordsApp } from '../../advice-records/app.ts';
import { createAgentHubApp } from '../../agent-hub/app.ts';
import { createCalculatorsApp } from '../../calculators/app.ts';
import { createFundsApp } from '../../funds/app.ts';
import { createNotificationsApp } from '../../notifications/app.ts';
import { createManualApp } from '../../operating-manual/app.ts';
import { createReportsApp } from '../../reports/app.ts';
import { createWillsApp } from '../../wills/app.ts';

type Router = Pick<Hono, 'routes'>;

const { mounted } = vi.hoisted(() => {
  const env = new Map([
    ['SUPABASE_URL', 'https://example.invalid'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'test-key'],
  ]);
  vi.stubGlobal('Deno', { env: { get: (key: string) => env.get(key) }, serve: () => undefined });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected external request')));
  return { mounted: [] as { path: string; load: () => Promise<{ default: unknown }> }[] };
});
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
// The routers load when a first request arrives. Here they are only written down.
vi.mock('../lazy-router.ts', () => ({
  lazy: (_app: unknown, path: string, load: () => Promise<{ default: unknown }>) => {
    mounted.push({ path, load });
  },
}));

/** The parts of an address or a pattern: `/clients/:id` → `['clients', ':id']`. */
const partsOf = (path: string) => path.split('/').filter(Boolean);

/**
 * `{}` stands for what only the running app knows, so `draft-{}` fits any word of
 * that shape. A `{}` by itself is an id and needs a route that takes one: a call
 * to `/groups/{}` passed once because there was a route `/groups/debug`.
 */
function partFits(pattern: string, asked: string) {
  if (pattern.startsWith(':') || pattern === '*') return true;
  if (asked === '{}') return false;
  if (!asked.includes('{}')) return pattern === asked;
  const known = asked.split('{}').map((text) => text.replace(/[^\w-]/g, '\\$&'));
  return new RegExp(`^${known.join('.*')}$`).test(pattern);
}

const fits = (pattern: string[], asked: string[]) =>
  pattern.length === asked.length && pattern.every((part, index) => partFits(part, asked[index]));

/** `/tasks{}` may be `/tasks` with a question behind it (`?status=…`). */
function readings({ path }: AppCall) {
  const asked = [partsOf(path)];
  if (/[^/]\{\}$/.test(path)) asked.push(partsOf(path.slice(0, -2)));
  return asked;
}

const patterns = new Map<string, string[][]>();
function answers(server: string, router: Router, prefix = '', remove = '') {
  for (const { method, path } of router.routes) {
    // `ALL` is how Hono keeps middleware: it answers nothing by itself.
    if (method === 'ALL') continue;
    const key = `${server} ${method}`;
    const pattern = partsOf(prefix + (path.startsWith(remove) ? path.slice(remove.length) : path));
    const known = patterns.get(key) ?? [];
    known.push(pattern);
    // `/list/:page?` also answers `/list`.
    if (path.endsWith('?')) known.push(pattern.slice(0, -1));
    patterns.set(key, known);
  }
}

/**
 * What the main function answers and the app does not ask, with who does. Without an
 * entry here, a family that the app has stopped calling fails the test below: take it
 * out, since every address that answers has to be guarded and kept up.
 */
const ASKED_BY_OTHERS = {
  '/ai-management/jobs': 'a scheduled job',
  '/broker-token': 'an agent that signs in (public/broker-issuer.json)',
  '/broker-worker': 'scripts/broker-report-worker.mjs',
  '/calendar-digest': 'a scheduled job',
  '/client-birthdays': 'a scheduled job',
  '/client-totals-refresh': 'a scheduled job',
  '/csp-report': 'the browser, as a header in vercel.json tells it',
  '/goaml-digest': 'a scheduled job',
  '/mcp/broker-operations': 'an agent (docs/runbooks/password-manager.md)',
  '/mcp/password-vault': 'an agent (docs/runbooks/password-manager.md)',
  '/newsletter-intake': 'scripts/newsletter/submit-newsletter.mjs',
  '/openclaw': 'the gateway of docs/architecture/openclaw-gateway.md',
  '/policy-document-intake': 'a scheduled job',
  '/tasks-digest': 'a scheduled job',
  '/tax-agent': 'nobody: it has no screen yet',
};

let calls: AppCall[];

beforeAll(async () => {
  const main = 'make-server-91ed8379';
  answers(main, createApp(), '', SERVER_PREFIX);
  const routers = await Promise.all(mounted.map(({ load }) => load()));
  routers.forEach((router, index) => {
    answers(main, router.default as Router, mounted[index].path);
  });
  const small: [string, () => Router][] = [
    ['advice-records', createAdviceRecordsApp],
    ['agent-hub', createAgentHubApp],
    ['calculators', createCalculatorsApp],
    ['funds', createFundsApp],
    ['notifications', createNotificationsApp],
    ['operating-manual', createManualApp],
    ['reports', createReportsApp],
    ['wills', createWillsApp],
  ];
  for (const [name, create] of small) answers(name, create(), '', `/${name}`);

  const listed = execFileSync('git', ['ls-files', 'src', 'middleware.ts'], { encoding: 'utf8' });
  const files = listed
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith('.d.ts'))
    .filter((file) => !/__tests__|\.test\.|^src\/(supabase\/functions|test)\//.test(file));
  calls = appCalls(new Map(files.map((file) => [file, readFileSync(file, 'utf8')])));
}, 120_000);

describe('the addresses the app calls', () => {
  it('reads both sides (so a broken scan cannot pass)', () => {
    expect(mounted.length).toBeGreaterThan(80);
    const routes = [...patterns.values()].reduce((sum, list) => sum + list.length, 0);
    expect(routes).toBeGreaterThan(1500);
    expect(calls.length).toBeGreaterThan(800);
    const servers = new Set(calls.map((call) => call.server));
    expect([...servers].sort()).toEqual([
      'calculators',
      'funds',
      'make-server-91ed8379',
      'notifications',
      'operating-manual',
      'reports',
      'wills',
    ]);
  });

  it('are all answered by a route', () => {
    const unanswered = calls.filter((call) => {
      const known = patterns.get(`${call.server} ${call.method}`) ?? [];
      return !readings(call).some((asked) => known.some((pattern) => fits(pattern, asked)));
    });
    expect(
      unanswered.map(({ method, server, path, where }) => `${method} ${server}${path} (${where})`),
    ).toEqual([]);
  });

  it('reach everything the main function answers, except what others ask', () => {
    const families = [...new Set(mounted.map(({ path }) => path))];
    // `/admin/onboarding` and `/admin` are two: an address belongs to the longer one.
    const familyOf = (asked: string[]) =>
      families
        .filter((family) => `/${asked.join('/')}/`.startsWith(`${family}/`))
        .sort((one, other) => other.length - one.length)[0];
    const reached = new Set(
      calls
        .filter(({ server }) => server === 'make-server-91ed8379')
        .flatMap((call) => readings(call).map(familyOf)),
    );
    expect(families.filter((family) => !reached.has(family)).sort()).toEqual(
      Object.keys(ASKED_BY_OTHERS).sort(),
    );
  });

  it('are compared part by part', () => {
    expect(fits(partsOf('/clients/:id/notes'), partsOf('/clients/{}/notes'))).toBe(true);
    expect(fits(partsOf('/clients/:id/notes'), partsOf('/clients/{}/note'))).toBe(false);
    expect(fits(partsOf('/clients/:id'), partsOf('/clients'))).toBe(false);
    expect(fits(partsOf('/fna/risk-planning'), partsOf('/fna/{}-planning'))).toBe(true);
    expect(fits(partsOf('/fna/medical'), partsOf('/fna/{}-planning'))).toBe(false);
  });
});
