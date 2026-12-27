import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { taskReader } from './helpers/task-reader.ts';
import app from '../tasks-routes.ts';
import * as kv from '../kv_store.tsx';

const { read, access } = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  return { read: vi.fn(), access: vi.fn() };
});
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(['admin'], 'denied'),
}));
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: { hasCapability: access },
}));
vi.mock('../supabase-sdk.ts', async () => {
  const { createClient } =
    await vi.importActual<typeof import('@supabase/supabase-js')>('@supabase/supabase-js');
  return {
    createClient: () =>
      createClient('https://tasks.invalid', 'test', {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: read },
      }),
  };
});

const call = (path: string, body?: unknown) =>
  app.request(path, {
    headers: { Authorization: 'Bearer test', 'Content-Type': 'application/json' },
    method: body ? 'POST' : 'GET',
    body: JSON.stringify(body),
  });
const dates = '/by-date?start=2026-12-01&end=2026-12-31';
function seed(id: string, extra: Record<string, unknown> = {}) {
  kvStore.set('task:' + id, { id, title: 'Example ' + id, status: 'new', ...extra });
}
beforeEach(() => {
  kvStore.clear();
  access.mockReset().mockResolvedValue(true);
  read.mockReset().mockImplementation(taskReader(kvStore).request);
  // The old, unpaged path can return a successful truncated result.
  vi.mocked(kv.getByPrefix).mockImplementation(async (prefix: string) =>
    [...kvStore]
      .filter(([key]) => key.startsWith(prefix))
      .slice(0, 1000)
      .map(([, row]) => row),
  );
});
describe('task board read boundaries', () => {
  it('finds an assigned legacy task on the final page, retains unassigned work and reports exact totals', async () => {
    for (let i = 0; i < 1000; i++)
      seed(String(i).padStart(4, '0'), {
        sort_order: 10,
        due_date: '2027-01-15',
        assignee_id: null,
      });
    seed('a', { status: 'blocked', sortOrder: 1, assigneeId: 'staff', dueDate: '2026-12-15' });
    seed('b', { status: 'completed', sort_order: 2, due_date: '2026-12-16' });
    seed('c', { status: 'archived', sort_order: 3, due_date: '2026-12-14' });
    kvStore.set('task:x', { id: 'x', status: 'completed' });
    const board = await (await call('/all')).json();
    expect(board).toHaveLength(1003);
    expect(board[0]).toMatchObject({
      id: 'a',
      assignee_id: 'staff',
      sort_order: 1,
      due_date: '2026-12-15',
    });
    expect(board[3]).toMatchObject({ id: '0000', assignee_id: null });
    expect(await (await call('/stats')).json()).toMatchObject({
      total: 1003,
      new: 1000,
      blocked: 1,
      completed: 2,
      archived: 1,
    });
    // Overdue, on the last page of a board whose first thousand are due next year.
    vi.setSystemTime('2026-12-16T08:00:00Z');
    const due = await (await call('/due-today')).json();
    vi.useRealTimers();
    expect(due.data.map((t: { id: string }) => t.id)).toEqual(['a']);
    expect((await (await call(dates)).json()).data.map((t: { id: string }) => t.id)).toEqual([
      'a',
      'b',
    ]);
  });
  it('reads every batch of update times and ignores activity from a reused task ID', async () => {
    for (let i = 0; i < 1001; i++) seed(String(i).padStart(4, '0'), { created_at: 'current' });
    const rows = taskReader(kvStore);
    const batches: number[] = [];
    read.mockImplementation(async (url: string, init: RequestInit) => {
      if (!String(url).endsWith('/rpc/task_update_times')) return rows.request(url, init);
      const ids: string[] = JSON.parse(String(init.body)).p_tasks;
      batches.push(ids.length);
      return Response.json(
        ids.map((id) => ({ id, created: id === '0000' ? 'old' : 'current', at: 'seen-' + id })),
      );
    });
    const board = await (await call('/all')).json();
    expect(batches).toEqual([500, 500, 1]);
    expect(board[0]).not.toHaveProperty('last_update_at');
    expect(board[1000].last_update_at).toBe('seen-1000');
  });

  it("counts each open task's checklist in bounded batches without sending the steps", async () => {
    for (let i = 0; i < 201; i++) seed(String(i).padStart(4, '0'));
    seed('old', { status: 'archived' });
    kvStore.set('task_checklist:0000', [
      { id: 'a', text: 'Private step', completed: true },
      { id: 'b', text: 'Second step', completed: false },
    ]);
    kvStore.set('task_checklist:0200', []);
    kvStore.set('task_checklist:old', [{ id: 'c', text: 'Archived step', completed: true }]);
    vi.mocked(kv.mget).mockClear();
    const board: Array<{ id: string }> = await (await call('/all')).json();
    const byId = new Map(board.map((task) => [task.id, task]));
    expect(byId.get('0000')).toMatchObject({ checklist_progress: { done: 1, total: 2 } });
    for (const id of ['0001', '0200', 'old'])
      expect(byId.get(id)).not.toHaveProperty('checklist_progress');
    expect(JSON.stringify(board)).not.toContain('step');
    expect(vi.mocked(kv.mget).mock.calls.map(([keys]) => keys.length)).toEqual([200, 1]);
  });

  it('still shows the board when checklist counts cannot be read', async () => {
    seed('a');
    kvStore.set('task_checklist:a', [{ id: 'x', text: 'Step', completed: false }]);
    vi.mocked(kv.mget).mockRejectedValueOnce(new Error('read interrupted'));
    const response = await call('/all');
    expect(response.status).toBe(200);
    expect((await response.json())[0]).not.toHaveProperty('checklist_progress');
  });

  it('names the agent that has a card, and still shows the board without it', async () => {
    for (const id of ['a', 'b']) seed(id, { created_at: 'current' });
    const rows = taskReader(kvStore);
    const held = { name: 'Claude', state: 'working', since: '2026-12-22T09:05:00Z' };
    const answer = vi.fn(() =>
      Response.json([
        { task: 'a', created: 'current', ...held },
        { task: 'b', created: 'an older card', ...held },
      ]),
    );
    read.mockImplementation(async (url: string, init: RequestInit) =>
      String(url).endsWith('/rpc/board_task_agents') ? answer() : rows.request(url, init),
    );
    const board = await (await call('/all')).json();
    expect(board[0].agent).toEqual(held);
    expect(board[1]).not.toHaveProperty('agent');
    answer.mockReturnValue(new Response('{}', { status: 500 }));
    const response = await call('/all');
    expect(response.status).toBe(200);
    expect((await response.json())[0]).not.toHaveProperty('agent');
  });

  it('uses the largest order in just the target column across all pages', async () => {
    for (let i = 0; i < 1000; i++) seed(String(i).padStart(4, '0'), { sort_order: i });
    seed('source', { sortOrder: 1727 });
    seed('archived', { status: 'archived', sort_order: 9001, updated_at: '2026-01-01' });
    const first = await call('/', { title: 'Another task', reminder_frequency: null });
    expect(first.status).toBe(201);
    expect((await first.json()).sort_order).toBe(1728);
    expect((await (await call('/source/duplicate', {})).json()).sort_order).toBe(1729);
    expect((await (await call('/archived/unarchive', {})).json()).sort_order).toBe(1730);
  });

  it.each(['/all', '/stats', '/due-today', dates])(
    'rejects an incomplete %s result',
    async (path) => {
      seed('a');
      seed('b');
      read.mockImplementation(taskReader(kvStore, { cap: 1, failPage: 1 }).request);
      const response = await call(path);
      expect(response.status).toBe(500);
      expect(await response.json()).toHaveProperty('error');
    },
  );
  it.each(['/', '/a/duplicate', '/z/unarchive'])(
    'does not guess an order or persist after a failed read on %s',
    async (path) => {
      seed('a');
      seed('b');
      seed('z', { status: 'archived' });
      const before = JSON.stringify([...kvStore]);
      read.mockImplementation(taskReader(kvStore, { cap: 1, failPage: 1 }).request);
      expect((await call(path, { title: 'Fresh task', reminder_frequency: null })).status).toBe(
        500,
      );
      expect(JSON.stringify([...kvStore])).toBe(before);
    },
  );
  it('refuses a stored position that cannot be incremented safely', async () => {
    seed('a', { sort_order: Number.MAX_SAFE_INTEGER });
    const outcome = await call('/', { title: 'Fresh task', reminder_frequency: null });
    expect(outcome.status).toBe(500);
    expect(kvStore.size).toBe(1);
  });
  it('checks the stored grant before a page or a summary is read', async () => {
    access.mockResolvedValue(false);
    for (const path of ['/all', '/stats', '/due-today', dates]) {
      expect((await call(path)).status).toBe(403);
    }
    expect(read).not.toHaveBeenCalled();
  });
});
