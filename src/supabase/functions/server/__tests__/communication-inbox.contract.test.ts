// @vitest-environment node
/**
 * A client's messages in the portal, and the list of clients and sent messages
 * an admin works from, over HTTP. The store, the sign-in check, the emails and
 * the client list are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';

const stub = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return { clients: vi.fn() };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['client', 'admin'], 'AUTH'),
    requireAdmin: makeRoleGate(['admin'], 'ADMIN'),
  };
});
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({}) }));
vi.mock('../email-service.ts', () => ({ sendEmail: vi.fn(async () => true) }));
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    getAllClients = stub.clients;
  },
}));

import * as kv from '../kv_store.tsx';
import app from '../communication-routes.ts';

type Json = Record<string, unknown>;
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const message = (client: string, id: string, age: number) => {
  const key = `communication_log:${client}:${id}`;
  kvStore.set(key, { id, recipient_id: client, read: false, created_at: daysAgo(age) });
  return key;
};
const as = (user: string, path: string, method = 'GET') =>
  request(app, path, { as: 'client', user, method });
const inbox = async (user: string) =>
  ((await (await as(user, '/inbox')).json()) as { messages: Json[] }).messages.map((m) => m.id);

beforeEach(() => {
  kvStore.clear();
  stub.clients.mockReset();
});

describe('a client’s inbox', () => {
  it('holds their own messages, newest first, and nobody else’s', async () => {
    message('client-1', 'older', 5);
    message('client-1', 'newer', 1);
    message('client-2', 'private', 1);
    expect(await inbox('client-1')).toEqual(['newer', 'older']);
    expect(await inbox('client-3')).toEqual([]);
    expect((await request(app, '/inbox', { auth: false })).status).toBe(401);
  });

  it('drops a message after 60 days, and removes the stored copy', async () => {
    const expired = message('client-1', 'expired', 61);
    const kept = message('client-1', 'kept', 59);
    expect(await inbox('client-1')).toEqual(['kept']);
    await vi.waitFor(() => expect(kvStore.has(expired)).toBe(false));
    expect(kvStore.has(kept)).toBe(true);
  });

  it('still opens when the expired copies cannot be removed', async () => {
    message('client-1', 'expired', 61);
    message('client-1', 'kept', 59);
    vi.mocked(kv.mdel).mockRejectedValueOnce(new Error('store offline'));
    expect(await inbox('client-1')).toEqual(['kept']);
  });

  it('reports a store failure rather than an empty inbox', async () => {
    vi.mocked(kv.getByPrefix).mockRejectedValueOnce(new Error('store offline'));
    expect((await as('client-1', '/inbox')).status).toBe(500);
  });

  it('lets a client read and delete only their own copy', async () => {
    const mine = message('client-1', 'shared', 1);
    const theirs = message('client-2', 'shared', 1);
    const untouched = kvStore.get(theirs);
    expect((await as('client-1', '/read/shared', 'POST')).status).toBe(200);
    expect(kvStore.get(mine)).toMatchObject({ read: true });
    expect((await as('client-1', '/inbox/shared', 'DELETE')).status).toBe(200);
    expect(kvStore.has(mine)).toBe(false);
    // Reading it again after deleting it does not bring it back.
    await as('client-1', '/read/shared', 'POST');
    expect(kvStore.has(mine)).toBe(false);
    expect(kvStore.get(theirs)).toEqual(untouched);
  });
});

describe('what an admin works from', () => {
  it('finds sent messages by client, kind and date, newest first', async () => {
    const sent = (id: string, sent_at: string, category: string, recipients: string[]) =>
      kvStore.set(`communication_history:${id}`, { id, sent_at, category, recipients });
    sent('jan', '2026-01-10T08:00:00.000Z', 'General', ['client-1']);
    sent('feb', '2026-02-10T08:00:00.000Z', 'Update', ['client-1', 'client-2']);
    sent('mar', '2026-03-10T08:00:00.000Z', 'Update', ['client-2']);
    const find = async (query = '') =>
      ((await (await request(app, `/history${query}`)).json()) as { history: Json[] }).history.map(
        (entry) => entry.id,
      );
    expect(await find()).toEqual(['mar', 'feb', 'jan']);
    expect(await find('?recipientId=client-1')).toEqual(['feb', 'jan']);
    expect(await find('?category=Update')).toEqual(['mar', 'feb']);
    expect(await find('?startDate=2026-02-01T00:00:00Z&endDate=2026-02-28T23:59:59Z')).toEqual([
      'feb',
    ]);
    kvStore.clear();
    expect(await find()).toEqual([]);
  });

  it('can write to every client who has not left or been suspended', async () => {
    stub.clients.mockResolvedValue([
      { id: '1', firstName: 'Sam', lastName: 'Lee', email: 'sam@example.com' },
      { id: '2', email: 'no-name@example.com' },
      { id: '3', firstName: 'Left', deleted: true },
      { id: '4', firstName: 'Paused', suspended: true },
    ]);
    expect(await (await request(app, '/clients')).json()).toEqual([
      expect.objectContaining({ id: '1', name: 'Sam Lee', surname: 'Lee', status: 'active' }),
      expect.objectContaining({ id: '2', name: 'no-name@example.com' }),
    ]);
  });

  it('is told when the client list cannot be read, not that there are none', async () => {
    stub.clients.mockRejectedValue(new Error('store offline'));
    expect((await request(app, '/clients')).status).toBe(500);
  });

  it.each(['/history', '/clients'])('is closed to clients: %s', async (path) => {
    expect((await as('client-1', path)).status).toBe(403);
    expect((await request(app, path, { auth: false })).status).toBe(401);
    expect(stub.clients).not.toHaveBeenCalled();
  });
});
