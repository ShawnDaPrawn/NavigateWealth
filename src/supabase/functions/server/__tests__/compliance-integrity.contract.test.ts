/**
 * What a compliance record must never do: pass a person against half a list,
 * lose an entry or an answer that was saved, or read an answer as another one.
 * Through the real routes against the in-memory KV.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key === 'SUPER_ADMIN_EMAILS' ? '' : `test-${key}`) },
  };
  return { authUsers: new Map<string, Record<string, unknown>>() };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
    },
    from: () => ({
      select: () => ({ data: [], error: null }),
      insert: async () => ({ error: null }),
    }),
  }),
}));
vi.mock('../personnel-permissions-service.ts', () => {
  const capabilities = ['view', 'create', 'edit', 'approve', 'export'];
  return {
    PermissionsService: {
      isSuperAdmin: () => false,
      hasCapability: async () => true,
      getPermissions: async () => ({ modules: { compliance: { access: true, capabilities } } }),
      getAllPermissions: async () => [],
    },
  };
});
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../compliance-adverse-media.ts', () => ({ runAdverseMedia: vi.fn() }));

import * as kv from '../kv_store.tsx';
import { kvStore, multipart } from './helpers/contract-harness.ts';
import app from '../compliance-routes.ts';
import records from '../compliance-records-routes.ts';

type Target = { request: (path: string, init: RequestInit) => Response | Promise<Response> };
const call = async (
  target: Target,
  path: string,
  init: { method?: string; body?: unknown; form?: { body: string; contentType: string } } = {},
) => {
  const headers = new Headers({ Authorization: 'Bearer token-ki' });
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.form) headers.set('Content-Type', init.form.contentType);
  const res = await target.request(path, {
    method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
    headers,
    body: init.form?.body ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  return { status: res.status, body: (await res.json()) as any };
};

const upload = (listId: string, csv: string) =>
  call(records, `/lists/${listId}/upload`, {
    form: multipart([
      { name: 'file', value: csv, filename: 'list.csv', type: 'text/csv' },
      { name: 'versionDate', value: '2026-11-26' },
    ]),
  });

async function approveRmcp(summary = 'First version') {
  await call(app, '/rmcp');
  return call(app, '/rmcp/approve', { body: { summary } });
}

async function startReport(body: Record<string, unknown> = {}) {
  const res = await call(app, '/reports', {
    body: {
      subjectId: 'client-1',
      subjectKind: 'individual',
      subjectName: 'Thandi Mokoena',
      reason: 'New client',
      ...body,
    },
  });
  return res.body.report as { id: string; number: string; answers: Record<string, number> };
}

const patch = (id: string, body: Record<string, unknown>) =>
  call(app, `/reports/${id}`, { method: 'PATCH', body });
const screenReport = (id: string) =>
  call(app, `/reports/${id}/screening`, { body: { name: 'Thandi Mokoena', dob: '1980-01-01' } });
const listChunks = (listId: string) =>
  [...kvStore.keys()].filter((k) => k.startsWith(`compliance:list-entries:${listId}:`));

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  authUsers.set('token-ki', {
    id: 'ki',
    email: 'ki@example.co.za',
    app_metadata: { role: 'admin' },
    user_metadata: { full_name: 'Key Individual' },
  });
});

describe('a list that cannot be read in full', () => {
  it('fails the check instead of passing the person', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nThandi Mokoena\n');
    const report = await startReport();
    // The list was replaced, and its old rows deleted, while this check was reading them.
    kvStore.delete(listChunks('fic-tfs')[0]!);

    const res = await screenReport(report.id);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/could not be read in full/);
    const stored = kvStore.get(`compliance:report:${report.id}`) as any;
    expect(stored.screening).toBeNull();

    const batch = await call(records, '/screening/batch', {
      body: { listId: 'fic-tfs', subjects: [{ id: 'c1', name: 'Thandi Mokoena' }] },
    });
    expect(batch.status).toBe(409);

    // Loading the file again repairs it.
    expect((await upload('fic-tfs', 'Name\nThandi Mokoena\n')).status).toBe(200);
    expect((await screenReport(report.id)).body.report.screening.hits).toHaveLength(1);
  });

  it('keeps both people when two are added to the watchlist at the same moment', async () => {
    await call(records, '/lists');
    const added = await Promise.all(
      ['Declined Person', 'Exited Person'].map((name) =>
        call(records, '/lists/watchlist/entries', { body: { name } }),
      ),
    );
    expect(added.map((r) => r.body.error)).toEqual([undefined, undefined]);
    const { body } = await call(records, '/lists/watchlist/entries');
    expect(body.entries.map((e: any) => e.name).sort()).toEqual([
      'Declined Person',
      'Exited Person',
    ]);
    expect(listChunks('watchlist')).toHaveLength(1);
  });
});

describe('screening everyone again after a list changed', () => {
  it('raises a new entry although three namesakes were ruled out before', async () => {
    const rows = (refs: string[]) =>
      ['Name,Reference', ...refs.map((r) => `Thandi Mokoena,${r}`)].join('\n');
    const people = { listId: 'fic-tfs', subjects: [{ id: 'c1', name: 'Thandi Mokoena' }] };
    await upload('fic-tfs', rows(['A1', 'A2', 'A3']));
    const first = await call(records, '/screening/batch', { body: people });
    expect(first.body.alerts).toBe(3);
    for (const alert of (await call(records, '/lists')).body.alerts) {
      await call(records, `/alerts/${alert.id}`, {
        body: { decision: 'cleared', reason: 'Different date of birth' },
      });
    }

    await upload('fic-tfs', rows(['A1', 'A2', 'A3', 'B9']));
    const second = await call(records, '/screening/batch', { body: people });
    expect(second.body.alerts).toBe(1);
    const open = (await call(records, '/lists')).body.alerts.filter(
      (a: any) => a.status === 'open',
    );
    expect(open.map((a: any) => a.entryKey)).toEqual(['Thandi Mokoena#B9#']);
  });
});

describe('a draft that is edited while something else runs', () => {
  it('keeps an answer saved while screening was still running', async () => {
    await approveRmcp();
    await upload('fic-tfs', 'Name\nSomebody Else\n');
    const report = await startReport();
    await patch(report.id, { answers: { q1: 0 }, step: 2 });

    // The adviser goes back to step 1 and changes an answer before the check returns.
    const read = vi.mocked(kv.mget);
    const original = read.getMockImplementation()!;
    let edited = false;
    read.mockImplementation(async (keys) => {
      if (!edited && keys.some((k) => k.startsWith('compliance:list-entries:'))) {
        edited = true;
        await patch(report.id, { answers: { q1: 1 }, step: 0 });
      }
      return original(keys);
    });
    const screened = await screenReport(report.id);
    read.mockImplementation(original);

    expect(edited).toBe(true);
    expect(screened.body.report.screening.lists.length).toBeGreaterThan(0);
    const stored = (await call(app, `/reports/${report.id}`)).body.report;
    expect(stored).toMatchObject({ answers: { q1: 1 }, step: 0 });
    expect(stored.screening).not.toBeNull();
  });
});
