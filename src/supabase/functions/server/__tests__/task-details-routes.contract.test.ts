/** Exercise the real routers, permissions, directory and repositories with disposable KV and a mock RPC. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super_admin', 'super-admin'],
    'denied',
  ),
}));
const { permission, rpc, insert } = vi.hoisted(() => ({
  permission: vi.fn(),
  rpc: vi.fn(),
  insert: vi.fn(),
}));
vi.mock('../repositories/tasks-repository.ts', async (original) => ({
  ...(await original<object>()),
  nextTaskOrder: async () => 0,
}));
vi.mock('../repositories/personnel-permissions-repository.ts', () => ({
  permissionRecords: { get: permission, listAll: async () => [await permission('staff')] },
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({ rpc, from: () => ({ insert }) }),
}));

const wakeVasco = vi.hoisted(() => vi.fn());
vi.mock('../vasco-tasks.ts', () => ({ wakeVasco }));

import * as store from '../kv_store.tsx';
import comments from '../task-comments-routes.ts';
import checklists from '../tasks-checklist-routes.ts';
import tasks from '../tasks-routes.ts';

const admin = {
  Authorization: 'Bearer test',
  'x-test-user': 'staff',
  'Content-Type': 'application/json',
};
const post = (body: unknown) => ({ method: 'POST', headers: admin, body: JSON.stringify(body) });
const grant = (capabilities?: string[]) => ({
  personnelId: 'staff',
  modules: { tasks: { access: true, capabilities } },
});
beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  permission.mockResolvedValue(grant());
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  rpc.mockResolvedValue({ data: [] });
});
afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['comments', comments],
  ['checklists', checklists],
] as const)('task %s', (_, app) => {
  it.each(['GET', 'POST'])(
    'requires admin access for %s before parsing or storage',
    async (method) => {
      expect((await app.request('/a', { method })).status).toBe(401);
      const headers = { ...admin, 'x-test-role': 'client' };
      expect((await app.request('/a', { method, headers })).status).toBe(403);
      expect(permission).not.toHaveBeenCalled();
      expect(store.get).not.toHaveBeenCalled();
      expect(store.set).not.toHaveBeenCalled();
    },
  );

  it('requires To-Do access to read and edit permission to write', async () => {
    permission.mockResolvedValue(null);
    expect((await app.request('/a', { headers: admin })).status).toBe(403);
    expect(permission).toHaveBeenCalledWith('staff');
    expect(store.get).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    permission.mockResolvedValue(grant(['view']));
    expect((await app.request('/a', { method: 'POST', headers: admin })).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
    kvStore.set('task:a', { id: 'a', created_at: '2026-01-01' });
    const read = await app.request('/a', { headers: admin });
    expect(read.status).toBe(200);
    expect(read.headers.get('cache-control')).toContain('no-store');
  });
});

describe('task comments', () => {
  const expectedCreatedAt = '2026-01-01T00:00:00Z';
  const getComments = () => comments.request('/a', { headers: admin });
  const add = (comment: unknown) => comments.request('/a', post({ comment, expectedCreatedAt }));
  const entry = {
    id: 'u',
    taskId: 'a',
    text: 'Review draft',
    kind: 'update',
    authorId: 'staff',
    authorName: 'Alex Jones',
    createdAt: '2026-01-01T07:30:00Z',
  };
  beforeEach(() => {
    kvStore.set('task:a', { id: 'a', created_at: expectedCreatedAt });
    kvStore.set('personnel:profile:staff', {
      id: 'staff',
      firstName: 'Alex',
      lastName: 'Jones',
      status: 'active',
    });
  });

  it('never serves orphaned comments or activity for a missing task', async () => {
    kvStore.delete('task:a');
    kvStore.set('task_comments:a', [entry]);
    expect((await getComments()).status).toBe(404);
    expect(store.get).not.toHaveBeenCalledWith('task_comments:a');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('merges legacy comments and current activity by instant, filling only missing names', async () => {
    expect(await (await getComments()).json()).toEqual({ success: true, comments: [] });
    const scope = { p_task: 'a', p_created: expectedCreatedAt, p_before: null };
    expect(rpc).toHaveBeenCalledWith('task_history_page', scope);
    kvStore.set('task:a', { id: 'a', createdAt: expectedCreatedAt });
    const first = {
      id: 'old',
      text: 'Earlier',
      createdAt: '2026-01-01T09:00:00+02:00',
      legacy: true,
    };
    const last = { ...entry, id: 'new', authorName: 'Original', createdAt: '2026-01-01T08:00:00Z' };
    kvStore.set('task_comments:a', [first, last]);
    kvStore.set('task_comments:b', [entry]);
    rpc.mockResolvedValueOnce({ data: [{ ...entry, authorName: undefined }] });
    expect(await (await getComments()).json()).toEqual({
      success: true,
      comments: [last, entry, first],
    });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenLastCalledWith('task_history_page', scope);
    expect(store.set).not.toHaveBeenCalled();
    expect(kvStore.get('task_comments:a')).toEqual([first, last]);
  });

  it('names the automatic authors instead of leaving them unknown', async () => {
    rpc.mockResolvedValueOnce({
      data: [
        {
          ...entry,
          kind: 'client',
          text: 'Client linked',
          authorId: 'ask-vasco',
          authorName: undefined,
        },
      ],
    });
    expect((await (await getComments()).json()).comments[0]).toMatchObject({
      authorId: 'ask-vasco',
      authorName: 'Ask Vasco',
    });
  });

  it('names the connected agent that made the task', async () => {
    kvStore.set('task:a', {
      id: 'a',
      created_at: expectedCreatedAt,
      created_by: 'connection',
      source: { kind: 'email', ref: 'mail', agent: 'Claude' },
    });
    const row = { ...entry, authorName: undefined };
    rpc.mockResolvedValueOnce({
      data: [
        { ...row, id: '2', kind: 'edited' },
        { ...row, id: '1', kind: 'created', authorId: 'connection' },
      ],
    });
    const { comments } = await (await getComments()).json();
    expect(comments.map((c: { authorName: string }) => c.authorName)).toEqual([
      'Alex Jones',
      'Claude (agent)',
    ]);
  });

  it('continues reading after a full page using the oldest returned ID', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({ ...entry, id: String(101 - i) }));
    rpc
      .mockResolvedValueOnce({ data: page })
      .mockResolvedValueOnce({ data: [{ ...entry, id: '1' }] });
    expect((await (await getComments()).json()).comments).toHaveLength(101);
    expect(rpc).toHaveBeenLastCalledWith('task_history_page', {
      p_task: 'a',
      p_created: expectedCreatedAt,
      p_before: '2',
    });
  });

  it('does not guess an activity scope for legacy tasks without a creation timestamp', async () => {
    kvStore.set('task:a', { id: 'a' });
    kvStore.set('task_comments:a', [entry]);
    expect((await (await getComments()).json()).comments).toEqual([entry]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('attributes a trimmed update to the signed-in user and leaves older records immutable', async () => {
    kvStore.set('task_comments:a', [entry]);
    rpc.mockResolvedValueOnce({ data: entry });
    const response = await add({
      text: '  Review draft  ',
      id: 'fake',
      taskId: 'b',
      authorId: 'fake',
      authorName: 'Fake',
      authorInitials: 'F',
      createdAt: '2020-01-01',
      kind: 'assignment',
    });
    expect(await response.json()).toEqual({ success: true, comment: entry });
    expect(wakeVasco).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'a');
    expect(rpc).toHaveBeenCalledWith('post_task_update', {
      p_task: 'a',
      p_created: expectedCreatedAt,
      p_actor: 'staff',
      p_author: 'Alex Jones',
      p_text: entry.text,
    });
    for (const method of ['DELETE', 'PATCH']) {
      expect((await comments.request('/a/u', { method, headers: admin })).status).toBe(404);
    }
    expect(store.set).not.toHaveBeenCalled();
    expect(store.del).not.toHaveBeenCalled();
    expect(kvStore.get('task_comments:a')).toEqual([entry]);
  });

  it('uses a server label if the author is unavailable and returns a conflict for stale tasks', async () => {
    kvStore.delete('personnel:profile:staff');
    rpc.mockResolvedValueOnce({ data: null });
    const response = await add({ text: 'Sample', authorName: 'Spoof' });
    expect(response.status).toBe(409);
    expect(rpc).toHaveBeenCalledWith(
      'post_task_update',
      expect.objectContaining({ p_author: 'Staff member' }),
    );
    expect(store.set).not.toHaveBeenCalled();
  });

  it('rejects blank and oversized text or missing task creation time before storage', async () => {
    for (const text of ['', '  ', 'x'.repeat(5001)]) {
      expect((await add({ text })).status).toBe(400);
    }
    expect((await comments.request('/a', post({ comment: { text: 'Sample' } }))).status).toBe(400);
    expect((await comments.request('/a', { ...post({}), body: '{' })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
    expect(store.get).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
  });

  it('returns safe errors on failed reads or writes without replacing legacy records', async () => {
    kvStore.set('task_comments:a', [entry]);
    vi.mocked(store.get)
      .mockResolvedValueOnce({ id: 'a', created_at: expectedCreatedAt })
      .mockRejectedValueOnce(new Error('legacy read failure'));
    rpc
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ error: 'activity read failure' });
    for (const response of [await getComments(), await getComments()]) {
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ success: false, error: 'Failed to fetch comments' });
    }
    rpc.mockResolvedValueOnce({ error: 'private failure' });
    const added = await add({ text: 'Sample' });
    expect(added.status).toBe(500);
    expect(await added.json()).toEqual({ success: false, error: 'Failed to add comment' });
    expect(kvStore.get('task_comments:a')).toEqual([entry]);
    expect(store.set).not.toHaveBeenCalled();
  });
});

describe('task checklists', () => {
  const load = () => checklists.request('/a', { headers: admin });
  const save = (checklist: unknown, base?: unknown) =>
    checklists.request('/a', post({ checklist, base }));
  // The database keeps the list (scripts/ops/check-task-agent-work.sql has its rules).
  const saved = vi.fn();
  beforeEach(() => {
    saved.mockReset();
    rpc.mockImplementation(async (name: string, args: { p_task: string; p_items: unknown }) => {
      if (name !== 'save_task_checklist') return { data: [] };
      saved(args);
      kvStore.set('task_checklist:' + args.p_task, args.p_items);
      return { data: args.p_items };
    });
  });
  const first = { id: 'one', text: 'Verify', completed: true, legacyField: 12 };
  const second = { id: 'two', text: 'Review', completed: false };

  it('allows create-only staff to include steps atomically without editing existing tasks', async () => {
    permission.mockResolvedValue(grant(['create']));
    const id = crypto.randomUUID();
    const create = (checklist: unknown) =>
      tasks.request('/', post({ id, title: 'Review', checklist }));
    expect((await create([{ id: 'x', text: '' }])).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
    insert.mockResolvedValueOnce({ error: null });
    const response = await create([second]);
    expect(response.status).toBe(201);
    expect(insert).toHaveBeenCalledWith([
      { key: 'task:' + id, value: await response.json() },
      { key: 'task_checklist:' + id, value: [second] },
    ]);
    insert.mockResolvedValueOnce({ error: { code: '23505' } });
    expect((await create([first])).status).toBe(409);
    expect((await checklists.request('/' + id, post({ checklist: [first] }))).status).toBe(403);
    expect(store.set).not.toHaveBeenCalled();
  });

  it('keeps extra fields and order through a toggle, reorder, reload and clear', async () => {
    kvStore.set('task_checklist:b', [first]);
    expect(await (await load()).json()).toEqual({ success: true, checklist: [] });
    const initial = await save([first, { id: second.id, text: second.text }]);
    expect(await initial.json()).toEqual({ success: true, checklist: [first, second] });
    const changed = [second, { ...first, completed: false }];
    expect((await save(changed)).status).toBe(200);
    expect(kvStore.get('task_checklist:a')).toEqual(changed);
    expect(await (await load()).json()).toEqual({ success: true, checklist: changed });
    expect((await save([])).status).toBe(200);
    expect(kvStore.get('task_checklist:a')).toEqual([]);
    expect(kvStore.get('task_checklist:b')).toEqual([first]);
  });

  it('accepts 100 entries of 500 characters and leaves them intact on invalid updates', async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({
      ...second,
      id: String(i),
      text: 'x'.repeat(500),
    }));
    expect((await save(full)).status).toBe(200);
    for (const invalid of [
      [...full, first],
      null,
      [{ ...first, id: '' }],
      [{ ...first, text: '' }],
      [{ ...first, text: 'x'.repeat(501) }],
      [{ ...second, completed: 'yes' }],
    ]) {
      expect((await save(invalid)).status).toBe(400);
    }
    expect(saved).toHaveBeenCalledTimes(1);
    expect(kvStore.get('task_checklist:a')).toEqual(full);
  });

  it('saves in the name of the person signed in, against the list they saw', async () => {
    kvStore.set('personnel:profile:staff', {
      id: 'staff',
      firstName: 'Alex',
      lastName: 'Jones',
      status: 'active',
    });
    const forged = {
      ...first,
      done_by: 'Someone else',
      done_by_id: 'agent',
      done_at: '2020-01-01',
    };
    expect((await save([forged], [second])).status).toBe(200);
    expect(saved).toHaveBeenCalledWith({
      p_task: 'a',
      p_items: [first],
      p_base: [second],
      p_name: 'Alex Jones',
    });
    rpc.mockResolvedValueOnce({ data: null });
    const refused = await save([first], [second]);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error).toContain('The checklist changed');
  });

  it('distinguishes unavailable storage from empty data and reports failed replacements', async () => {
    kvStore.set('task_checklist:a', [first]);
    vi.mocked(store.get).mockRejectedValueOnce(new Error('private failure'));
    const unavailable = await load();
    expect(unavailable.status).toBe(500);
    expect(await unavailable.json()).toEqual({
      success: false,
      error: 'Failed to fetch checklist',
    });
    rpc.mockResolvedValueOnce({ error: 'private failure' });
    const failed = await save([second]);
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ success: false, error: 'Failed to save checklist' });
    expect((await (await load()).json()).checklist).toEqual([first]);
  });
});

describe('task deletion', () => {
  it('keeps related records if deleting the task fails', async () => {
    vi.mocked(store.mdelUnlessFieldEquals).mockRejectedValueOnce(new Error('offline'));
    const res = await tasks.request('/a', { method: 'DELETE', headers: admin });
    expect(res.status).toBe(500);
    expect(store.del).not.toHaveBeenCalled();
  });

  it.each(['task_checklist:a', 'task_comments:a'])(
    'deletes the task and attempts both cleanups even when %s fails',
    async (failedKey) => {
      const keys = ['task:a', 'task_checklist:a', 'task_comments:a'];
      kvStore.set('task:a', { id: 'a', status: 'new' });
      for (const key of keys.slice(1)) {
        kvStore.set(key, []);
        vi.mocked(store.del).mockImplementationOnce(async (name) => {
          if (name === failedKey) throw new Error('offline');
          kvStore.delete(name);
        });
      }
      const res = await tasks.request('/a', { method: 'DELETE', headers: admin });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true });
      expect([...kvStore.keys()]).toEqual([failedKey]);
      expect(store.del).toHaveBeenCalledTimes(2);
    },
  );
});
