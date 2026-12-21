/**
 * The Supabase client the Agent Hub uses beside the KV store: the key RPC and
 * the conditional insert and update that create a record once or change it
 * only over the revision a caller read. Backed by the harness's KV map.
 *
 *   const keyRpc = vi.hoisted(() => vi.fn());
 *   vi.mock('jsr:@supabase/supabase-js@2.49.8', async () =>
 *     (await import('./helpers/vault-db-mock.ts')).makeVaultDbMock(keyRpc));
 */
import { kvStore } from './contract-harness.ts';

export function makeVaultDbMock(rpc: (...args: unknown[]) => unknown) {
  return {
    createClient: () => ({
      rpc,
      from: () => ({
        insert: ({ key, value }: { key: string; value: unknown }) => {
          if (kvStore.has(key)) return { error: { code: '23505' } };
          kvStore.set(key, value);
          return { error: null };
        },
        update: ({ value }: { value: Record<string, unknown> }) => ({
          eq: (_k: string, key: string) => ({
            eq: (field: string, expected: string) => ({
              select: () => {
                const current = kvStore.get(key) as Record<string, unknown> | undefined;
                if (!current || current[field.replace('value->>', '')] !== expected)
                  return { data: [], error: null };
                kvStore.set(key, value);
                return { data: [{ key }], error: null };
              },
            }),
          }),
        }),
      }),
    }),
  };
}
