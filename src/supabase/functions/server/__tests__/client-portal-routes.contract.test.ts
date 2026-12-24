/** Exercise the real session guard and portfolio service against isolated client records. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { seedAuthUser, USER_ID } from './helpers/auth-routes-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../client-portal-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/auth-routes-harness.ts')).makeSupabaseMock(),
);

const other = '99999999-8888-4777-8666-555555555555';
const prefs = {
  transactional: { email: true, sms: false },
  marketing: { email: false, sms: false },
  frequency: 'weekly',
};

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  vi.clearAllMocks();
  kvStore.clear();
  seedAuthUser({ role: 'client' });
});

afterEach(() => vi.unstubAllGlobals());

describe('client portfolio access', () => {
  beforeEach(() => {
    kvStore.set(`user_profile:${USER_ID}:personal_info`, {
      personalInformation: { firstName: 'Alex' },
    });
    kvStore.set(`user_profile:${other}:personal_info`, {
      personalInformation: { firstName: 'Sam' },
    });
  });

  it.each([
    ['client', USER_ID, 'Alex'],
    ['admin', other, 'Sam'],
    ['super_admin', other, 'Sam'],
  ])('returns the requested portfolio for an authorised %s', async (role, clientId, firstName) => {
    seedAuthUser({ role });
    const res = await request(app, `/portfolio/${clientId}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, data: { clientData: { firstName } } });
  });

  it.each(['client', 'adviser'])(
    'blocks a %s before loading another client’s records',
    async (role) => {
      seedAuthUser({ role });
      const res = await request(app, `/portfolio/${other}`);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ success: false });
      expect(kv.get).not.toHaveBeenCalledWith(`user_profile:${other}:personal_info`);
      expect(kv.getByPrefix).not.toHaveBeenCalledWith(`doc:${other}:`);
    },
  );

  it('does not serve a partial portfolio on a storage failure', async () => {
    vi.mocked(kv.getByPrefix).mockRejectedValueOnce(new Error('Storage unavailable'));
    const res = await request(app, `/portfolio/${USER_ID}`);
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ success: false });
  });
});

describe('communication preferences', () => {
  it.each(['realtime', 'daily', 'weekly'])(
    'saves %s preferences for the session user only',
    async (frequency) => {
      kvStore.set(`comm_prefs:${other}`, prefs);
      const initial = await request(app, `/comm-prefs?userId=${other}`);
      expect(await initial.json()).toEqual({ success: true, data: null });
      const saved = await request(app, '/comm-prefs', {
        method: 'PUT',
        body: { ...prefs, frequency, userId: other, updatedAt: 'ignored' },
      });
      expect(saved.status).toBe(200);
      const expected = {
        ...prefs,
        frequency,
        userId: USER_ID,
        updatedAt: expect.stringMatching(/^\d{4}-/),
      };
      expect(await saved.json()).toEqual({ success: true, data: expected });
      const read = await request(app, '/comm-prefs');
      expect(await read.json()).toEqual({ success: true, data: expected });
      expect(kvStore.get(`comm_prefs:${other}`)).toEqual(prefs);
    },
  );

  it('treats omitted flags as off and saves explicit opt-ins', async () => {
    const res = await request(app, '/comm-prefs', {
      method: 'PUT',
      body: { transactional: {}, marketing: { sms: true }, frequency: 'daily' },
    });
    expect(res.status).toBe(200);
    expect(kvStore.get(`comm_prefs:${USER_ID}`)).toMatchObject({
      transactional: { email: false, sms: false },
      marketing: { email: false, sms: true },
    });
  });

  it.each([
    ['transactional', null],
    ['transactional', []],
    ['transactional', { sms: 'false' }],
    ['transactional', { email: 0 }],
    ['marketing', []],
    ['marketing', { email: 'false' }],
    ['marketing', { sms: 1 }],
    ['marketing', 'no'],
    ['frequency', 'sometimes'],
  ] as const)('rejects invalid %s %j without losing previous preferences', async (field, value) => {
    kvStore.set(`comm_prefs:${USER_ID}`, prefs);
    const res = await request(app, '/comm-prefs', {
      method: 'PUT',
      body: { ...prefs, [field]: value },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: expect.stringContaining(field) });
    expect(kvStore.get(`comm_prefs:${USER_ID}`)).toEqual(prefs);
  });
});
