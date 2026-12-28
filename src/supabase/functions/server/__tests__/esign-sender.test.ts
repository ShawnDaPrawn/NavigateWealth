/**
 * The name and the address of whoever sent a document for signature. The
 * accounts of the practice hold no name, so the emails began "Hello Sender",
 * and a client was asked to sign by an email address.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

const account = vi.hoisted(() => vi.fn());
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ auth: { admin: { getUserById: account } } }),
}));

import { get } from '../kv_store.tsx';
import { documentSender } from '../esign-sender.ts';

const signedInAs = (user: object | null) => account.mockResolvedValue({ data: { user } });
const staffProfile = (profile: object) => kvStore.set('personnel:profile:u1', profile);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  kvStore.clear();
  signedInAs({ email: 'zanele@example.test', user_metadata: {} });
});

it('is named as on their staff profile, and written to at their sign-in address', async () => {
  staffProfile({ firstName: 'Zanele', lastName: ' Dube ', email: 'old@example.test' });
  signedInAs({ email: 'zanele@example.test', user_metadata: { full_name: 'Z. D.' } });
  expect(await documentSender('u1')).toEqual({ name: 'Zanele Dube', email: 'zanele@example.test' });
});

it.each([
  [{ full_name: 'Zanele Dube' }, 'Zanele Dube'],
  [{ name: 'Zanele' }, 'Zanele'],
  [{ full_name: 42 }, ''],
  [undefined, ''],
])('without a staff profile is named as on the account: %o', async (user_metadata, name) => {
  signedInAs({ email: 'zanele@example.test', user_metadata });
  expect(await documentSender('u1')).toEqual({ name, email: 'zanele@example.test' });
});

it('is somebody without a name when nothing can be read, never an error', async () => {
  account.mockRejectedValue(new Error('no answer'));
  vi.mocked(get).mockRejectedValueOnce(new Error('no answer'));
  expect(await documentSender('u1')).toEqual({ name: '', email: '' });
  expect(await documentSender(undefined)).toEqual({ name: '', email: '' });
});

it('is written to at the address on the staff profile when the account cannot be read', async () => {
  staffProfile({ firstName: 'Zanele', lastName: 'Dube', email: 'zanele@example.test' });
  signedInAs(null);
  expect(await documentSender('u1')).toEqual({ name: 'Zanele Dube', email: 'zanele@example.test' });
});
