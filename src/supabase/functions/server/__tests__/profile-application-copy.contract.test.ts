/**
 * Two saves of a client's profile, through the real route and the real copy to
 * the application. Only the store and the sign-in are local.
 */
import { Hono } from 'npm:hono';
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import profileRoutes from '../client-management-profile-crud-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const app = new Hono();
app.use('*', async (c, next) => {
  c.set('userId', 'staff-1');
  c.set('userRole', 'super_admin');
  await next();
});
app.route('/', profileRoutes);

const key = 'user_profile:client-1:personal_info';
const answers = () =>
  (kvStore.get('application:app-1') as { application_data: unknown }).application_data;
async function save(data: Record<string, unknown>) {
  const res = await app.request('/personal-info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, mode: 'merge', data }),
  });
  expect(res.status).toBe(200);
}

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  kvStore.set(key, { applicationId: 'app-1', firstName: 'Lee', phoneNumber: '0820000000' });
  kvStore.set('application:app-1', {
    id: 'app-1',
    user_id: 'client-1',
    status: 'submitted',
    submitted_at: '2026-12-01T08:00:00.000Z',
    application_data: { firstName: 'Lee', cellphoneNumber: '0820000000', gender: 'female' },
  });
});

it.each([
  ['the application could not be read', () => failsOnce('get')],
  ['the application could not be written', () => failsOnce('setIfFieldEquals')],
])('copies a correction with the next save when %s', async (_why, arrange) => {
  arrange();
  await save({ phoneNumber: '0830000000' });
  expect(answers()).toMatchObject({ cellphoneNumber: '0820000000' });

  await save({ gender: 'male' });
  expect(answers()).toMatchObject({ cellphoneNumber: '0830000000', gender: 'male' });
});

/** The first use on the application, after the profile itself has been saved. */
function failsOnce(method: 'get' | 'setIfFieldEquals') {
  const mock = vi.mocked(kv[method] as (key: string, ...rest: unknown[]) => Promise<unknown>);
  const real = mock.getMockImplementation()!;
  let failed = false;
  mock.mockImplementation(async (at, ...rest) => {
    if (failed || !at.startsWith('application:')) return real(at, ...rest);
    failed = true;
    throw new Error('Store unavailable');
  });
}
