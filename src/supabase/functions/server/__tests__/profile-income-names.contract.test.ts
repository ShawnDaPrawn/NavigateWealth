/**
 * A client's income a month is stored under two names: the client's own profile
 * writes `netIncome`, staff's page reads `netMonthlyIncome`. What the client
 * typed stood at R0 for staff, and an older entry of staff at R0 for the client.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import { kvStore, makeRoleGate, request } from './helpers/contract-harness.ts';

vi.hoisted(() => vi.stubGlobal('Deno', { env: { get: () => undefined } }));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const { default: profileRoutes } = await import('../client-management-profile-crud-routes.ts');
const app = new Hono();
app.use('*', makeRoleGate(['admin'], 'FORBIDDEN'));
app.route('/', profileRoutes);

const key = 'user_profile:11111111-1111-4111-8111-111111111111:personal_info';
const save = (data: Record<string, unknown>) =>
  request(app, '/personal-info', { method: 'POST', body: { key, data, mode: 'merge' } });
const read = async () => {
  const res = await request(app, `/personal-info?key=${key}`);
  return ((await res.json()) as { data: Record<string, unknown> }).data;
};

beforeEach(() => {
  kvStore.clear();
  // As an approval creates it: both names, no amount yet.
  kvStore.set(key, {
    grossIncome: 0,
    netIncome: 0,
    grossMonthlyIncome: 0,
    netMonthlyIncome: 0,
  });
});

describe("a client's income a month", () => {
  it('is what the client typed, wherever it is read, until somebody changes it', async () => {
    // The client's page sends the fields that changed, by its own names.
    expect((await save({ grossIncome: 65_000, netIncome: 50_000 })).status).toBe(200);
    expect(await read()).toMatchObject({ grossMonthlyIncome: 65_000, netMonthlyIncome: 50_000 });
    expect(kvStore.get(key)).toMatchObject({ netIncome: 50_000, netMonthlyIncome: 50_000 });

    await save({ netMonthlyIncome: 52_000 });
    expect(await read()).toMatchObject({ netIncome: 52_000, grossIncome: 65_000 });

    await save({ netIncome: 0 });
    expect(await read()).toMatchObject({ netIncome: 0, netMonthlyIncome: 0 });
  });

  it('is read under both names from a record that holds one, and stored so by the next save', async () => {
    kvStore.set(key, { netIncome: 0, netMonthlyIncome: 40_000 });
    expect(await read()).toMatchObject({ netIncome: 40_000 });
    await save({ title: 'Dr' });
    expect(kvStore.get(key)).toMatchObject({ title: 'Dr', netIncome: 40_000 });
  });

  it('stays out where the client took it out while the page stored its own name only', async () => {
    kvStore.set(key, { netIncome: 0, netAnnualIncome: 0, netMonthlyIncome: 40_000 });
    expect(await read()).toMatchObject({ netIncome: 0, netMonthlyIncome: 0 });
    await save({ title: 'Dr' });
    expect(kvStore.get(key)).toMatchObject({ title: 'Dr', netIncome: 0, netMonthlyIncome: 0 });
  });
});
