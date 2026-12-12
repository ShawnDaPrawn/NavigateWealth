/**
 * The Supabase push store: which table each call touches, and that every read
 * and write is scoped to the user it was given.
 *
 * Run: npx vitest run src/supabase/functions/notifications
 */
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import { createSupabasePushStore } from '../push-store';

type Call = [string, ...unknown[]];

/** A query builder that records every call and resolves to the next scripted result. */
function fakeClient(results: Array<{ data?: unknown; error?: unknown; count?: number }>) {
  const queries: Array<{ table: string; calls: Call[] }> = [];
  const rpcs: Array<[string, unknown]> = [];
  const client = {
    async rpc(name: string, args: unknown) {
      rpcs.push([name, args]);
      return { data: null, error: null, ...(results.shift() ?? {}) };
    },
    from(table: string) {
      const query = { table, calls: [] as Call[] };
      queries.push(query);
      const result = results.shift() ?? { data: null, error: null };
      const builder: Record<string, unknown> = {};
      for (const method of [
        'select',
        'insert',
        'update',
        'upsert',
        'eq',
        'in',
        'is',
        'gte',
        'order',
        'limit',
        'single',
        'maybeSingle',
      ]) {
        builder[method] = (...args: unknown[]) => {
          query.calls.push([method, ...args]);
          return builder;
        };
      }
      builder.then = (resolve: (value: unknown) => unknown) =>
        resolve({ data: null, error: null, ...result });
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, queries, rpcs };
}

const method = (calls: Call[], name: string) => calls.filter(([m]) => m === name);

describe('createSupabasePushStore', () => {
  it('reads only the user’s unrevoked devices, freshest first', async () => {
    const { client, queries } = fakeClient([{ data: [{ id: 'd1' }] }]);
    const devices = await createSupabasePushStore(client).activeDevices('user-1');

    expect(devices).toEqual([{ id: 'd1' }]);
    expect(queries[0].table).toBe('push_devices');
    expect(method(queries[0].calls, 'eq')).toEqual([['eq', 'user_id', 'user-1']]);
    expect(method(queries[0].calls, 'is')).toEqual([['is', 'revoked_at', null]]);
    expect(method(queries[0].calls, 'order')).toEqual([
      ['order', 'last_seen_at', { ascending: false }],
    ]);
    expect(method(queries[0].calls, 'select')[0][1]).not.toContain('revoked_reason');
  });

  it('upserts a registration on the token and clears any earlier revocation', async () => {
    const { client, queries } = fakeClient([{ data: { id: 'd1' } }]);
    await createSupabasePushStore(client).registerDevice({
      userId: 'user-1',
      token: 'tok',
      platform: 'web',
      label: 'Chrome',
    });

    const [, row, options] = method(queries[0].calls, 'upsert')[0];
    expect(row).toMatchObject({
      user_id: 'user-1',
      token: 'tok',
      platform: 'web',
      label: 'Chrome',
      failure_count: 0,
      revoked_at: null,
      revoked_reason: null,
    });
    expect(options).toEqual({ onConflict: 'token' });
  });

  it('refuses a refresh of a token that was turned off, and writes nothing', async () => {
    const { client, queries } = fakeClient([
      { data: [{ revoked_at: '2026-12-12T10:00:00Z', revoked_reason: 'admin' }] },
    ]);
    const device = await createSupabasePushStore(client).registerDevice({
      userId: 'user-1',
      token: 'tok',
      platform: 'web',
      label: 'Chrome',
      refresh: true,
    });

    expect(device).toBeNull();
    expect(queries).toHaveLength(1);
    expect(method(queries[0].calls, 'in')).toEqual([['in', 'token', ['tok']]]);
  });

  it('refuses a rotated token when the token it replaces was turned off', async () => {
    const { client, queries } = fakeClient([
      { data: [{ revoked_at: '2026-12-12T10:00:00Z', revoked_reason: 'admin' }] },
    ]);
    const device = await createSupabasePushStore(client).registerDevice({
      userId: 'user-1',
      token: 'new-tok',
      platform: 'android',
      label: null,
      refresh: true,
      previousToken: 'old-tok',
    });

    expect(device).toBeNull();
    expect(method(queries[0].calls, 'in')).toEqual([['in', 'token', ['new-tok', 'old-tok']]]);
  });

  it('lets a refresh through for an active or a stale token', async () => {
    for (const existing of [
      [],
      [{ revoked_at: '2026-12-12T10:00:00Z', revoked_reason: 'stale' }],
    ]) {
      const { client, queries } = fakeClient([{ data: existing }, { data: { id: 'd1' } }]);
      const device = await createSupabasePushStore(client).registerDevice({
        userId: 'user-1',
        token: 'tok',
        platform: 'web',
        label: null,
        refresh: true,
      });
      expect(device).toEqual({ id: 'd1' });
      expect(method(queries[1].calls, 'upsert')).toHaveLength(1);
    }
  });

  it('revokes the caller’s own device only, and says whether one matched', async () => {
    const { client, queries } = fakeClient([{ data: [{ id: 'd1' }] }, { data: [] }]);
    const store = createSupabasePushStore(client);

    expect(await store.revokeOwnDevice('user-1', { token: 'tok' }, 'signed_out')).toBe(true);
    expect(await store.revokeOwnDevice('user-1', { id: 'd9' }, 'turned_off')).toBe(false);
    expect(await store.revokeOwnDevice('user-1', {}, 'turned_off')).toBe(false);

    expect(method(queries[0].calls, 'update')[0][1]).toMatchObject({
      revoked_reason: 'signed_out',
    });
    expect(method(queries[0].calls, 'eq')).toEqual([
      ['eq', 'user_id', 'user-1'],
      ['eq', 'token', 'tok'],
    ]);
    expect(method(queries[1].calls, 'eq')).toEqual([
      ['eq', 'user_id', 'user-1'],
      ['eq', 'id', 'd9'],
    ]);
    expect(queries).toHaveLength(2);
  });

  it('counts a failure on top of the stored count', async () => {
    const { client, queries } = fakeClient([{ data: { failure_count: 2 } }, {}]);
    expect(await createSupabasePushStore(client).recordFailure('d1')).toBe(3);
    expect(method(queries[1].calls, 'update')[0][1]).toEqual({ failure_count: 3 });
  });

  it('writes the log, and skips an empty batch', async () => {
    const { client, queries } = fakeClient([{}]);
    const store = createSupabasePushStore(client);
    await store.log([]);
    expect(queries).toHaveLength(0);

    const entry = {
      user_id: 'user-1',
      device_id: 'd1',
      platform: 'web' as const,
      kind: 'test',
      status: 'accepted' as const,
      error: null,
      provider_message_id: 'm',
      request_id: null,
    };
    await store.log([entry]);
    expect(queries[0].table).toBe('push_delivery_log');
    expect(method(queries[0].calls, 'insert')[0][1]).toEqual([entry]);
  });

  it('counts recent requests of one kind for one user, once per request', async () => {
    const { client, queries } = fakeClient([
      {
        data: [
          { request_id: 'r1' },
          { request_id: 'r1' },
          { request_id: 'r1' },
          { request_id: 'r2' },
          { request_id: null },
        ],
      },
    ]);
    expect(await createSupabasePushStore(client).countRecent('user-1', 'test', '2026-12-12')).toBe(
      3,
    );
    expect(method(queries[0].calls, 'eq')).toEqual([
      ['eq', 'user_id', 'user-1'],
      ['eq', 'kind', 'test'],
    ]);
    expect(method(queries[0].calls, 'gte')).toEqual([['gte', 'created_at', '2026-12-12']]);
  });

  it('marks a success and revokes by id', async () => {
    const { client, queries } = fakeClient([{}, {}]);
    const store = createSupabasePushStore(client);
    await store.markSuccess('d1');
    await store.revokeDevice('d1', 'unregistered');
    expect(method(queries[0].calls, 'update')[0][1]).toMatchObject({ failure_count: 0 });
    expect(method(queries[1].calls, 'update')[0][1]).toMatchObject({
      revoked_reason: 'unregistered',
    });
  });

  it('turns a database error into a thrown error the caller can log', async () => {
    const { client } = fakeClient([{ error: { message: 'permission denied' } }]);
    await expect(createSupabasePushStore(client).activeDevices('user-1')).rejects.toThrow(
      'permission denied',
    );
  });

  it('claims outbox rows through claim_push_outbox', async () => {
    const row = {
      id: 'o1',
      user_id: 'user-1',
      kind: 'esign_request',
      link: null,
      attempts: 1,
      delivered_device_ids: ['dev-1'],
    };
    const { client, rpcs } = fakeClient([{ data: [{ ...row, status: 'sending' }] }]);
    const claimed = await createSupabasePushStore(client).claimOutbox(50);

    expect(rpcs).toEqual([['claim_push_outbox', { p_limit: 50 }]]);
    expect(claimed).toEqual([row]);
  });

  it('finishes an outbox row by id, and leaves a retry unfinished', async () => {
    const { client, queries } = fakeClient([{}, {}]);
    const store = createSupabasePushStore(client);
    await store.finishOutbox('o1', { status: 'sent', result: 'accepted:1' });
    await store.finishOutbox('o2', {
      status: 'pending',
      result: 'retrying',
      nextAttemptAt: '2026-12-12T10:02:00.000Z',
      deliveredDeviceIds: ['dev-1'],
    });

    expect(queries[0].table).toBe('push_outbox');
    expect(method(queries[0].calls, 'eq')).toEqual([['eq', 'id', 'o1']]);
    const sent = method(queries[0].calls, 'update')[0][1] as Record<string, unknown>;
    expect(sent.status).toBe('sent');
    expect(sent.finished_at).toEqual(expect.any(String));
    // Absent: the row's delivered devices are left as they are.
    expect(sent).not.toHaveProperty('delivered_device_ids');
    const retry = method(queries[1].calls, 'update')[0][1] as Record<string, unknown>;
    expect(retry).toMatchObject({
      status: 'pending',
      finished_at: null,
      next_attempt_at: '2026-12-12T10:02:00.000Z',
      delivered_device_ids: ['dev-1'],
    });
  });

  it('reads the account state the auth guard reads, for that user only', async () => {
    const cases: Array<[unknown, boolean]> = [
      [null, false],
      [{ value: {} }, false],
      [{ value: { suspended: true } }, true],
      [{ value: { deleted: true } }, true],
    ];
    for (const [data, closed] of cases) {
      const { client, queries } = fakeClient([{ data }]);
      const gate = await createSupabasePushStore(client).recipientGate('user-1');
      expect(gate).toEqual({ closed });
      expect(queries[0].table).toBe('kv_store_91ed8379');
      expect(method(queries[0].calls, 'eq')).toEqual([['eq', 'key', 'security:user-1']]);
    }
  });
});
