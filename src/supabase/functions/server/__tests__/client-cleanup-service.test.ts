/**
 * The weekly client cleanup closes the profile of a client whose sign-in
 * account is gone. It runs unattended on every client, so an account it could
 * not check is not an account that is gone: the auth service answers a failed
 * lookup with an error rather than by throwing.
 */
import { beforeEach, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ getUserById: vi.fn() }));

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: { admin: auth },
    from: () => ({
      select: () => ({
        like: async () => ({
          data: [...kvStore.entries()]
            .filter(([key]) => key.endsWith(':personal_info'))
            .map(([key, value]) => ({ key, value: structuredClone(value) })),
          error: null,
        }),
      }),
    }),
  }),
}));

const { kvStore } = await import('./helpers/contract-harness.ts');
const { runClientCleanup } = await import('../client-cleanup-service.ts');
const { readAccountRecord, storeClosure, storeReinstatement } =
  await import('../repositories/account-suspension-repository.ts');

const statusOf = (id: string) =>
  (kvStore.get(`user_profile:${id}:personal_info`) as { accountStatus: string }).accountStatus;

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  kvStore.clear();
  auth.getUserById.mockReset();
});

it.each([
  ['the auth service is unavailable', { name: 'AuthRetryableFetchError', status: 503 }],
  ['the lookup never reached it', { name: 'AuthRetryableFetchError', status: 0 }],
  ['the lookups are rate limited', { name: 'AuthApiError', status: 429 }],
])('leaves every client open when %s', async (_why, error) => {
  kvStore.set('user_profile:client-a:personal_info', { accountStatus: 'approved' });
  auth.getUserById.mockResolvedValue({ data: { user: null }, error });

  const result = await runClientCleanup();

  expect(statusOf('client-a')).toBe('approved');
  expect(kvStore.has('security:client-a')).toBe(false);
  expect(result).toMatchObject({ orphanedProfilesClosed: 0, affectedRecords: [] });
});

it('still closes a client whose sign-in account is gone, and only that one', async () => {
  kvStore.set('user_profile:gone:personal_info', { accountStatus: 'approved' });
  kvStore.set('user_profile:here:personal_info', { accountStatus: 'approved' });
  auth.getUserById.mockImplementation(async (id: string) =>
    id === 'gone'
      ? { data: { user: null }, error: { status: 404, code: 'user_not_found' } }
      : { data: { user: { id } }, error: null },
  );

  expect(await runClientCleanup()).toMatchObject({ orphanedProfilesClosed: 1 });

  expect(statusOf('gone')).toBe('closed');
  expect(kvStore.get('security:gone')).toMatchObject({ deleted: true });
  expect(statusOf('here')).toBe('approved');
});

const everybodyCanSignIn = () =>
  auth.getUserById.mockImplementation(async (id: string) => ({
    data: { user: { id } },
    error: null,
  }));

it('gives the profile the state of an account that is closed or suspended', async () => {
  everybodyCanSignIn();
  kvStore.set('user_profile:closed:personal_info', { accountStatus: 'approved' });
  kvStore.set('security:closed', { deleted: true });
  kvStore.set('user_profile:suspended:personal_info', { accountStatus: 'approved' });
  kvStore.set('security:suspended', { suspended: true });

  await runClientCleanup();

  expect([statusOf('closed'), statusOf('suspended')]).toEqual(['closed', 'suspended']);
  expect(kvStore.get('security:suspended')).toMatchObject({ previousAccountStatus: 'approved' });
});

it('leaves a closed client closed, although closing suspends the account as well', async () => {
  everybodyCanSignIn();
  kvStore.set('user_profile:closed:personal_info', { accountStatus: 'approved' });
  await storeClosure('closed', {});

  for (const _week of [1, 2]) {
    expect(await runClientCleanup()).toMatchObject({ affectedRecords: [] });
    expect(statusOf('closed')).toBe('closed');
  }
  // Opened again, they stand where they stood before the closing.
  await storeReinstatement('closed', await readAccountRecord('closed'));
  expect(statusOf('closed')).toBe('approved');
});
