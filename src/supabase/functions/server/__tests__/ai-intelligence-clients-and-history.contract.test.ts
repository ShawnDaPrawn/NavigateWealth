// @vitest-environment node
/**
 * Finding a client to ask Vasco about, and the team member's own saved
 * conversations. The routes are real; the token lookup, the store and the log
 * are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return { offline: false, log: [] as unknown[][] };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', () => {
  const note = (...line: unknown[]) => void state.log.push(line);
  const logger = { info: note, warn: note, error: note, debug: note, success: note };
  return { logger, createModuleLogger: () => logger };
});
vi.mock('../auth-mw.ts', () => ({
  AuthError: class extends Error {},
  enforceAccountSecurity: async () => undefined,
}));
vi.mock('../supabase-sdk.ts', async () => {
  const { kvStore } = await import('./helpers/contract-harness.ts');
  /** The key-value table, as far as these routes ask of it. */
  const table = () => {
    let rows = [...kvStore].map(([key, value]) => ({ key, value }));
    let act = () => undefined as void;
    const query = {
      select: () => query,
      delete: () => {
        act = () => rows.forEach((row) => kvStore.delete(row.key));
        return query;
      },
      like: (_column: string, pattern: string) => {
        const [start, end] = pattern.split('%');
        rows = rows.filter(({ key }) => key.startsWith(start) && key.endsWith(end));
        return query;
      },
      order: () => {
        rows.sort((a, b) => (a.key < b.key ? 1 : -1));
        return query;
      },
      limit: (count: number) => {
        rows = rows.slice(0, count);
        return query;
      },
      then: (done: (answer: object) => unknown) => {
        if (state.offline) return done({ data: null, error: new Error('store offline') });
        act();
        return done({ data: rows, error: null });
      },
    };
    return query;
  };
  return {
    createClient: () => ({
      from: table,
      auth: {
        getUser: async (token: string) => ({
          data: { user: { id: token, app_metadata: { role: 'admin' } } },
          error: null,
        }),
      },
    }),
  };
});

import { kvStore, request } from './helpers/contract-harness.ts';
import app from '../ai-intelligence.ts';

const as = (staff: string) => ({ headers: { Authorization: `Bearer ${staff}` } });
const search = (searchTerm: string) =>
  request(app, '/search-clients', { method: 'POST', body: { searchTerm } });
const found = async (term: string) =>
  ((await (await search(term)).json()) as { clients: Array<{ user_id: string }> }).clients;
const person = (id: string, profile: object) =>
  kvStore.set(`user_profile:${id}:personal_info`, profile);

beforeEach(() => {
  state.offline = false;
  state.log.length = 0;
  kvStore.clear();
  person('client-1', { firstName: 'Invented', surname: 'Person', email: 'one@example.com' });
});

describe('finding a client', () => {
  it('finds them by any part of the name or by email', async () => {
    for (const term of ['invent', 'PERSON', 'invented per', 'one@example']) {
      expect(await found(term)).toMatchObject([{ user_id: 'client-1', last_name: 'Person' }]);
    }
    expect(await found('nobody')).toEqual([]);
    expect(await found('i')).toEqual([]);
  });

  it('reads the name where the client and staff change it', async () => {
    const personalInformation = { firstName: 'Invented', lastName: 'Before' };
    person('client-1', { firstName: 'Invented', lastName: 'Married', personalInformation });
    for (const term of ['married', 'Married Invented']) {
      expect(await found(term)).toMatchObject([{ user_id: 'client-1', last_name: 'Married' }]);
    }
    expect(await found('before')).toEqual([]);
  });

  it('leaves out staff, closed accounts and people who were removed', async () => {
    person('staff-1', { firstName: 'Invented', role: 'admin' });
    person('client-2', { firstName: 'Invented', accountStatus: 'closed' });
    person('client-3', { firstName: 'Invented', applicationStatus: 'withdrawn' });
    person('client-4', { firstName: 'Invented' });
    person('client-5', { firstName: 'Invented' });
    kvStore.set('security:client-4', { deleted: true });
    kvStore.set('security:client-5', { suspended: true });
    expect(await found('invented')).toMatchObject([{ user_id: 'client-1' }]);
  });

  it('says the search failed, rather than that there is no such client', async () => {
    state.offline = true;
    const res = await search('invented');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to search clients' });
  });

  it('does not write who was searched for to the log', async () => {
    await search('Invented Person');
    expect(JSON.stringify(state.log)).not.toMatch(/invented|person/i);
  });
});

describe('a team member’s saved conversations', () => {
  const save = (staff: string, at: number, query: string) =>
    kvStore.set(`ai_intelligence:${staff}:conversation:${at}:x`, {
      query,
      reply: 'Yes',
      userId: staff,
    });
  const history = async (staff: string) =>
    ((await (await app.request('/history', as(staff))).json()) as { messages: object[] }).messages;

  beforeEach(() => {
    save('staff-1', 1, 'first');
    save('staff-1', 2, 'second');
    save('staff-2', 3, 'theirs');
  });

  it('shows them their own, the latest first', async () => {
    expect(await history('staff-1')).toMatchObject([{ query: 'second' }, { query: 'first' }]);
  });

  it('clears their own only', async () => {
    const res = await app.request('/history', { method: 'DELETE', ...as('staff-1') });
    expect(res.status).toBe(200);
    expect(await history('staff-1')).toEqual([]);
    expect(await history('staff-2')).toMatchObject([{ query: 'theirs' }]);
  });

  it('says so when they cannot be read or cleared', async () => {
    state.offline = true;
    expect((await app.request('/history', as('staff-1'))).status).toBe(500);
    expect((await app.request('/history', { method: 'DELETE', ...as('staff-1') })).status).toBe(
      500,
    );
    state.offline = false;
    expect(await history('staff-1')).toHaveLength(2);
  });
});
