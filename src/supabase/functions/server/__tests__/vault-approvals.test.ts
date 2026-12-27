// @vitest-environment node
/** An approval opens a password once, and only while it is recent. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => new Map<string, { revision: string }>());
vi.mock('../repositories/vault-store.ts', () => ({
  approvals: {
    key: (id: string) => id,
    get: async (id: string) => rows.get(id) ?? null,
    put: async (id: string, row: { revision: string }) => void rows.set(id, row),
    listAll: async () => [...rows.values()],
  },
  compareAndSet: async (id: string, row: { revision: string }, _field: string, was: string) => {
    if (rows.get(id)?.revision !== was) return false;
    rows.set(id, row);
    return true;
  },
}));

import { consume, decide, listApprovals, requestApproval } from '../vault-approvals.ts';
import type { StoredConnection } from '../repositories/vault-store.ts';

const agent = { id: 'agent-1', name: 'Test agent' } as StoredConnection;
const wanted = { connectionId: agent.id, credentialId: 'login-1', action: 'reveal' as const };
const minutes = (n: number) => vi.advanceTimersByTime(n * 60_000);

const ask = () =>
  requestApproval(
    agent,
    {
      action: 'reveal',
      credentialId: 'login-1',
      credentialName: 'Test login',
      reason: 'Statement',
    },
    15,
  );

beforeEach(() => {
  rows.clear();
  vi.useFakeTimers({ now: new Date('2026-12-01T08:00:00Z') });
});
afterEach(() => vi.useRealTimers());

it('lapses an approval nobody used within 15 minutes', async () => {
  const { id } = await ask();
  await decide(id, 'owner@example.test', 'approve');
  minutes(16);
  expect((await listApprovals('all'))[0].state).toBe('expired');
  expect(await consume(id, wanted)).toBe(false);
});

it('gives the agent 15 minutes from the approval, however late it came', async () => {
  const { id } = await ask();
  minutes(14);
  await decide(id, 'owner@example.test', 'approve');
  minutes(14);
  expect((await listApprovals('all'))[0].state).toBe('approved');
  expect(await consume(id, wanted)).toBe(true);
  expect(await consume(id, wanted)).toBe(false);
});

it('cannot be approved after the request itself has lapsed', async () => {
  const { id } = await ask();
  minutes(16);
  expect(await decide(id, 'owner@example.test', 'approve')).toBe('closed');
  expect(await listApprovals('pending')).toEqual([]);
});
