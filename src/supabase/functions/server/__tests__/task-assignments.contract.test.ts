import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { get } from '../kv_store.tsx';
import app from '../tasks-routes.ts';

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
const permission = vi.hoisted(() => vi.fn());
vi.mock('../repositories/personnel-permissions-repository.ts', () => ({
  permissionRecords: { get: permission },
}));
const directory = vi.hoisted(() => vi.fn());
vi.mock('../task-directory.ts', () => ({ getTaskDirectory: directory }));

const people = [
  { id: 'editor', name: 'Alex Brown', initials: 'AB' },
  { id: 'owner', name: 'Sandy Jones', initials: 'SJ' },
  { id: 'peer', name: 'Dev Patel', initials: 'DP' },
];
const id = crypto.randomUUID();
const key = 'task:' + id;
const path = '/' + id;
const create = { id, title: 'Review file' };
const call = (method: string, target: string, data?: unknown, role = 'admin') =>
  app.request(target, {
    method,
    headers: { Authorization: 'Bearer test', 'x-test-user': 'editor', 'x-test-role': role },
    body: JSON.stringify(data),
  });
const patch = (data: unknown) => call('PATCH', path, data);
const seed = { ...create, updated_at: '2026-03-04', status: 'new' };
beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  permission.mockResolvedValue({ modules: { tasks: { access: true } } });
  directory.mockResolvedValue({ selfId: 'editor', people });
});

describe('To-Do ownership', () => {
  it('checks the stored grant before reading staff or mutating assignments, except for super admins', async () => {
    permission.mockResolvedValue(null);
    expect((await call('GET', '/people')).status).toBe(403);
    expect((await call('GET', '/all')).status).toBe(403);
    expect(directory).not.toHaveBeenCalled();
    for (const role of ['super_admin', 'super-admin']) {
      expect(await (await call('GET', '/people', undefined, role)).json()).toEqual({
        selfId: 'editor',
        people,
      });
    }
    permission.mockResolvedValue({ modules: { tasks: { access: true, capabilities: ['view'] } } });
    expect((await call('GET', '/people')).headers.get('cache-control')).toContain('no-store');
    expect(directory).toHaveBeenCalledWith('editor');
    expect((await call('POST', '/', create)).status).toBe(403);
    expect((await call('POST', path + '/duplicate')).status).toBe(403);
    expect((await patch({ assignee_id: 'owner' })).status).toBe(403);
    expect((await call('DELETE', path)).status).toBe(403);
    expect(kvStore.size).toBe(0);
  });

  it('attributes ownership and changes on the server and refuses to reuse a task id', async () => {
    const roles = { assignee_id: 'owner', reviewer_id: 'editor', collaborator_ids: ['peer'] };
    const response = await call('POST', '/', {
      ...create,
      ...roles,
      created_by: 'fake',
      assigned_by: 'fake',
      assignee_initials: 'XX',
      assignment_history: [{ by: 'fake' }],
    });
    expect(response.status).toBe(201);
    const task = await response.json();
    expect(task).toMatchObject({
      ...roles,
      assignee_initials: 'SJ',
      created_by: 'editor',
      assigned_by: 'editor',
      assignment_history: [
        {
          at: task.updated_at,
          by: 'editor',
          by_name: 'Alex Brown',
          from: null,
          to: 'owner',
          reviewer_id: 'editor',
          collaborator_ids: ['peer'],
        },
      ],
    });
    expect((await call('POST', '/', create)).status).toBe(409);
    expect(kvStore.get(key)).toEqual(task);
    const copy = await (await call('POST', path + '/duplicate')).json();
    expect(copy).toMatchObject({
      assigned_by: null,
      created_by: 'editor',
      assignee_id: null,
      reviewer_id: null,
      collaborator_ids: [],
      assignment_history: [],
    });
  });

  it('requires one active person per role, including on a partial update', async () => {
    for (const roles of [
      { assignee_id: 'missing' },
      { reviewer_id: 'missing' },
      { collaborator_ids: ['missing'] },
      { assignee_id: 'owner', reviewer_id: 'owner' },
      { collaborator_ids: ['peer', 'peer'] },
      { collaborator_ids: Array(21).fill('peer') },
    ])
      expect((await call('POST', '/', { ...create, ...roles })).status).toBe(400);
    kvStore.set(key, { ...seed, assignee_id: 'owner' });
    expect(
      (await patch({ expected_updated_at: seed.updated_at, collaborator_ids: ['owner'] })).status,
    ).toBe(400);
  });

  it('keeps an unavailable contributor, preserves who assigned the owner, and only records real changes', async () => {
    kvStore.set(key, {
      ...seed,
      assignee_id: 'owner',
      assigned_by: 'peer',
      collaborator_ids: ['former'],
    });
    const response = await patch({
      expected_updated_at: seed.updated_at,
      collaborator_ids: ['former', 'peer'],
    });
    expect(response.status).toBe(200);
    const task = await response.json();
    expect(task).toMatchObject({
      assigned_by: 'peer',
      assignment_history: [{ by: 'editor', from: 'owner', to: 'owner' }],
    });
    expect(task).not.toHaveProperty('expected_updated_at');
    const echo = await patch({
      title: 'New title',
      assignee_id: 'owner',
      assignee_initials: 'XX',
      assigned_by: 'fake',
      assignment_history: [],
    });
    expect(await echo.json()).toMatchObject({
      title: 'New title',
      assigned_by: 'peer',
      assignee_initials: null,
      assignment_history: task.assignment_history,
    });
    expect(directory).toHaveBeenCalledTimes(1);
  });

  it('advances the version and records reassignment even if the previous clock was ahead', async () => {
    const stamp = '2099-01-01T00:00:00.000Z';
    kvStore.set(key, { ...seed, updated_at: stamp, assignee_id: 'owner', assigned_by: 'owner' });
    const res = await patch({ expected_updated_at: stamp, assignee_id: 'peer' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      updated_at: '2099-01-01T00:00:00.001Z',
      assignee_id: 'peer',
      assignee_initials: 'DP',
      assigned_by: 'editor',
      assignment_history: [{ from: 'owner', to: 'peer', by: 'editor' }],
    });
    expect((await patch({ expected_updated_at: stamp, assignee_id: null })).status).toBe(409);
  });

  it('preserves legacy initials on ordinary edits and removes aliases on explicit unassignment', async () => {
    kvStore.set(key, { ...create, updatedAt: seed.updated_at, assigneeInitials: 'AB' });
    const task = await (await patch({ title: 'Updated' })).json();
    expect(task.assignee_initials).toBe('AB');
    kvStore.set(key, { ...task, assigneeId: 'former', assigneeInitials: 'AB' });
    const clear = await patch({ assignee_id: null, expected_updated_at: task.updated_at });
    expect(await clear.json()).toMatchObject({
      assignee_id: null,
      assignee_initials: null,
      assignment_history: [{ from: 'former', to: null }],
    });
    expect(kvStore.get(key)).not.toHaveProperty('assigneeId');
    expect(kvStore.get(key)).not.toHaveProperty('assigneeInitials');
  });

  it('requires the exact saved version and rejects a write racing another assignment in the same column', async () => {
    kvStore.set(key, seed);
    expect((await patch({ assignee_id: 'peer' })).status).toBe(409);
    expect((await patch({ assignee_id: 'peer', expected_updated_at: 'stale' })).status).toBe(409);
    const concurrent = { ...seed, assignee_id: 'owner', updated_at: '2026-03-05' };
    vi.mocked(get).mockImplementationOnce(async () => {
      kvStore.set(key, concurrent);
      return seed;
    });
    expect(
      (await patch({ assignee_id: 'peer', expected_updated_at: seed.updated_at })).status,
    ).toBe(409);
    expect(kvStore.get(key)).toEqual(concurrent);
  });
});
