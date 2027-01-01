/** Noting when a key was last used must not undo what was done to the key at that moment. */
import { beforeEach, expect, it, vi } from 'vitest';
import { afterReading, kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import * as kv from '../kv_store.tsx';
import { createApiKey, deleteApiKey, resolveApiKey, updateApiKey } from '../api-key-service.ts';

/** A key that was made some time ago, so that a change today has another time stamp. */
async function olderKey() {
  const { key, token } = await createApiKey({ firmId: 'firm', userId: 'u', name: 'Website' });
  const stored = `esign:apikey:${key.id}`;
  const older = { ...key, updated_at: '2026-01-01T00:00:00.000Z' };
  kvStore.set(stored, older);
  return { key: older, token, stored };
}

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

it('notes when a key was last used', async () => {
  const { key, token, stored } = await olderKey();
  expect(await resolveApiKey(token)).toEqual(key);
  expect(kvStore.get(stored)).toEqual({ ...key, last_used_at: expect.any(String) });
});

it.each([
  ['switched off', (id: string) => updateApiKey(id, { active: false })],
  ['deleted', (id: string) => deleteApiKey(id)],
  ['given other rights', (id: string) => updateApiKey(id, { scopes: ['read'] })],
])('leaves a key as it is that is %s while it is used', async (_what, change) => {
  const { key, token, stored } = await olderKey();
  let left: unknown;
  await afterReading(stored, async () => {
    await change(key.id);
    left = structuredClone(kvStore.get(stored));
  });
  await resolveApiKey(token);
  expect(kvStore.get(stored)).toEqual(left);
});

it('lets the caller in when only the note could not be stored', async () => {
  const { key, token } = await olderKey();
  vi.mocked(kv.setIfFieldEquals).mockRejectedValueOnce(new Error('connection reset'));
  expect(await resolveApiKey(token)).toEqual(key);
});
