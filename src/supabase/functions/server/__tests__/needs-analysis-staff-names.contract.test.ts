/**
 * The practice's lists of analyses and wills name who made them.
 *
 * Each record keeps the sign-in id of its author, and the lists printed it: a
 * code of 36 characters under "Created by". An adviser cannot look it up, since
 * their staff list holds only themselves, so the server sends the name.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);
vi.mock('../auth-mw.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAuthMwMockForFna(),
);

import { kvStore } from './helpers/contract-harness.ts';
import { fnaAssignments, resetFnaHarness, seedFnaUser } from './helpers/fna-routes-harness.ts';

const investment = (await import('../investment-ina-routes.ts')).default;
const estate = (await import('../estate-planning-fna-session-routes.ts')).default;
const wills = (await import('../estate-planning-fna-will-routes.ts')).default;
const tax = (await import('../tax-planning-fna-routes.ts')).default;
const medical = (await import('../medical-fna-routes.ts')).default;
const retirement = (await import('../retirement-fna-routes.ts')).default;
const risk = (await import('../risk-planning-fna-routes.ts')).default;

const CLIENT = '11111111-2222-4333-8444-555555555555';
const AUTHOR = '99999999-8888-4777-8666-555555555555';
const PUBLISHER = '77777777-8888-4777-8666-555555555555';
const record = (id: string) => ({
  id,
  clientId: CLIENT,
  status: 'published',
  version: 1,
  createdAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-02T08:00:00Z',
  publishedAt: '2026-12-02T08:00:00Z',
  createdBy: AUTHOR,
  publishedBy: PUBLISHER,
});

beforeEach(() => {
  kvStore.clear();
  resetFnaHarness();
  seedFnaUser('adviser', { id: 'adviser-1', role: 'adviser' });
  fnaAssignments.set(CLIENT, 'adviser-1');
  kvStore.set(`personnel:profile:${AUTHOR}`, { firstName: 'Lerato', lastName: 'Dube' });
  kvStore.set(`personnel:profile:${PUBLISHER}`, { firstName: 'Sam', lastName: 'Naidoo' });
});

type Routes = { request: (path: string, init?: RequestInit) => Response | Promise<Response> };
async function data(app: Routes, path: string) {
  const response = await app.request(path, { headers: { Authorization: 'Bearer adviser' } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: unknown }).data;
}

describe('who made an analysis or a will', () => {
  it.each<[string, Routes, string, string]>([
    ['medical', medical, `/client/${CLIENT}`, `medical-fna:client:${CLIENT}:1`],
    ['investment', investment, `/client/${CLIENT}/sessions`, `investment-ina:client:${CLIENT}:1`],
    ['estate', estate, `/client/${CLIENT}/sessions`, `estate-planning-fna:client:${CLIENT}:1`],
    ['tax', tax, `/client/${CLIENT}`, `tax-planning-fna:client:${CLIENT}:1`],
    ['will', wills, `/wills/client/${CLIENT}`, `will:${CLIENT}:1`],
    ['retirement', retirement, `/client/${CLIENT}`, 'retirement_fna:1'],
    ['risk', risk, `/client/${CLIENT}/list`, 'risk_planning_fna:1'],
  ])('is named in the %s list', async (kind, app, path, key) => {
    kvStore.set(key, record('1'));
    if (kind === 'retirement' || kind === 'risk')
      kvStore.set(`${key.slice(0, -1)}${CLIENT}:list`, ['1']);

    expect(await data(app, path)).toEqual([
      expect.objectContaining({
        id: '1',
        createdBy: AUTHOR,
        createdByName: 'Lerato Dube',
        publishedByName: 'Sam Naidoo',
      }),
    ]);
  });

  it.each<[string, Routes, string, object, object]>([
    ['tax', tax, `/client/${CLIENT}`, { createdBy: 'Adviser' }, { finalResults: {} }],
    ['estate', estate, `/client/${CLIENT}/sessions`, { createdBy: undefined }, { results: {} }],
  ])(
    'is named on the %s analysis that is saved now, and on one saved before',
    async (kind, app, path, before, body) => {
      // Until December 2026 these two kept the author as `adviserId` alone.
      kvStore.set(`${kind}-planning-fna:client:${CLIENT}:1`, {
        ...record('1'),
        ...before,
        adviserId: AUTHOR,
      });
      seedFnaUser('sam', { id: PUBLISHER, role: 'admin' });
      const saved = await app.request('/save', {
        method: 'POST',
        headers: { Authorization: 'Bearer sam', 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: CLIENT, inputs: {}, status: 'published', ...body }),
      });
      expect(saved.status).toBe(200);

      expect(await data(app, path)).toEqual([
        expect.objectContaining({ createdBy: PUBLISHER, createdByName: 'Sam Naidoo' }),
        expect.objectContaining({ createdByName: 'Lerato Dube' }),
      ]);
    },
  );

  it('is named on the risk analysis that is opened', async () => {
    kvStore.set('risk_planning_fna:1', record('1'));
    expect(await data(risk, '/1')).toMatchObject({ publishedByName: 'Sam Naidoo' });
  });

  it('is left out where the record names nobody', async () => {
    const { createdBy: _createdBy, publishedBy: _publishedBy, ...unsigned } = record('1');
    kvStore.set(`tax-planning-fna:client:${CLIENT}:1`, unsigned);
    const [listed] = (await data(tax, `/client/${CLIENT}`)) as Record<string, unknown>[];
    expect(listed.createdByName).toBeUndefined();
    expect(listed.publishedByName).toBeUndefined();
  });
});
