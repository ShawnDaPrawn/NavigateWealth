/**
 * A staff session that ended while its tab was closed: the next page to open
 * finds the saved copy, and nobody to say that they signed out.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PersistedEntry } from '../../../utils/query/persistedQueryCache';

const saved = vi.hoisted(() => new Map<string, unknown>());
let emit: (user: unknown, meta: unknown) => void;

vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../../utils/auth', () => ({
  onAuthStateChange: (callback: typeof emit) => {
    emit = callback;
    return { unsubscribe: () => {} };
  },
}));
vi.mock('../../../utils/query/persistedQueryCache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/query/persistedQueryCache')>()),
  createIndexedDbStorage: () => ({
    get: async (key: string) => saved.get(key),
    set: async (key: string, entry: PersistedEntry) => void saved.set(key, entry),
    delete: async (key: string) => void saved.delete(key),
    keys: async () => [...saved.keys()],
  }),
}));

const { QueryCachePersistence } = await import('../QueryCachePersistence');
const { BUILD_ID, entryKey, snapshot } = await import('../../../utils/query/persistedQueryCache');

async function openPageAs(id: string | null, role?: string) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(['articles'], ['on screen']);
  render(
    <QueryClientProvider client={queryClient}>
      <QueryCachePersistence />
    </QueryClientProvider>,
  );
  emit(id && { id, email: `${id}@example.com` }, {
    supabaseUser: id && { id, user_metadata: { role }, app_metadata: {} },
  });
  await act(() => vi.advanceTimersByTimeAsync(10));
  return queryClient;
}

beforeEach(() => {
  vi.useFakeTimers();
  const lastTime = new QueryClient();
  lastTime.setQueryData(['clients'], ['a client']);
  const state = snapshot(lastTime);
  saved.set(entryKey('staff-1'), { buster: BUILD_ID, savedAt: Date.now(), state });
});
afterEach(() => {
  vi.useRealTimers();
  saved.clear();
});

it.each([
  ['nobody is signed in', null, undefined],
  ['a client is signed in', 'client-1', 'client'],
])('leaves no client data on the device when %s', async (_label, id, role) => {
  const queryClient = await openPageAs(id, role);
  expect([...saved.keys()]).toEqual([]);
  // What the page itself has loaded stays.
  expect(queryClient.getQueryData(['articles'])).toEqual(['on screen']);
});

it('keeps the copy for the member of staff it belongs to', async () => {
  const queryClient = await openPageAs('staff-1', 'admin');
  expect(queryClient.getQueryData(['clients'])).toEqual(['a client']);
  expect([...saved.keys()]).toEqual([entryKey('staff-1')]);
});
