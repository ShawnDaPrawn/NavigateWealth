import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { get } from '../kv_store.tsx';
import app from '../tasks-routes.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.stubGlobal('Deno', { env: { get: () => 'test' } });
vi.mock('jsr:@supabase/supabase-js@2.49.8', async () =>
  (await import('./helpers/task-reader.ts')).taskClient(),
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
const links = vi.hoisted(() => ({ current: vi.fn(), link: vi.fn() }));
vi.mock('../repositories/task-activity.ts', async (actual) => ({
  ...(await actual<typeof import('../repositories/task-activity.ts')>()),
  currentLink: links.current,
  linkNewTask: links.link,
}));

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
  links.current.mockResolvedValue(null);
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
      assigned_by: 'editor',
      created_by: 'editor',
      assignee_id: 'editor',
      assignee_initials: 'AB',
      reviewer_id: null,
      collaborator_ids: [],
      source: { kind: 'copy', ref: id },
    });
    expect(copy.assignment_history).toEqual([
      expect.objectContaining({ from: null, to: 'editor' }),
    ]);
  });

  it('gives a new task to whoever made it unless they chose someone else or nobody', async () => {
    const made = await (await call('POST', '/', create)).json();
    expect(made).toMatchObject({
      assignee_id: 'editor',
      assigned_by: 'editor',
      assignee_initials: 'AB',
      source: { kind: 'manual' },
    });
    for (const [input, owner] of [
      [{ assignee_id: null }, null],
      [{ assignee_id: 'owner' }, 'owner'],
      [{ is_template: true }, null],
    ] as const) {
      kvStore.clear();
      expect(await (await call('POST', '/', { ...create, ...input })).json()).toMatchObject({
        assignee_id: owner,
      });
    }
    // Someone who cannot hold tasks still creates one, unassigned.
    directory.mockResolvedValue({ selfId: 'editor', people: people.slice(1) });
    kvStore.clear();
    expect(await (await call('POST', '/', create)).json()).toMatchObject({
      assignee_id: null,
      assignment_history: [],
    });
    kvStore.set(key, seed);
    expect(await (await call('POST', path + '/duplicate')).json()).toMatchObject({
      assignee_id: null,
    });
  });

  it('keeps the client of the task it copies, except on a template', async () => {
    const clientId = 'aaaabbbb-cccc-4ddd-aeee-ffffffff0011';
    links.current.mockResolvedValue({ clientId, revision: '7' });
    kvStore.set(key, seed);
    const copy = await (await call('POST', path + '/duplicate')).json();
    expect(links.current).toHaveBeenCalledWith(id);
    expect(links.link).toHaveBeenCalledWith(copy.id, copy.created_at, 'editor', clientId);
    links.link.mockClear();
    kvStore.set(key, { ...seed, is_template: true });
    expect((await call('POST', path + '/duplicate')).status).toBe(201);
    links.current.mockRejectedValue(new Error('Could not access task history'));
    kvStore.set(key, seed);
    expect((await call('POST', path + '/duplicate')).status).toBe(201);
    expect(links.link).not.toHaveBeenCalled();
  });

  it('records where a task came from and never takes a source from the request', async () => {
    const made = await (await call('POST', '/', { ...create, source: { kind: 'email' } })).json();
    expect(made.source).toEqual({ kind: 'manual' });
    const edit = await patch({ title: 'Renamed', source: { kind: 'note' } });
    expect(edit.status).toBe(200);
    expect(kvStore.get(key)).toMatchObject({ title: 'Renamed', source: { kind: 'manual' } });
  });

  it('requires one active person per role, including on a partial update', async () => {
    for (const roles of [
      { assignee_id: 'missing' },
      { reviewer_id: 'missing' },
      { collaborator_ids: ['missing'] },
      { assignee_id: 'owner', collaborator_ids: ['owner'] },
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

describe('Task follow-ups', () => {
  const follow_up_date = '2099-06-01';
  const expected_updated_at = seed.updated_at;
  const review = { status: 'awaiting_approval', follow_up_date, expected_updated_at };
  const pending = { ...seed, status: review.status, follow_up_date, reviewer_id: 'editor' };
  const complete = { status: 'completed', expected_updated_at };
  beforeEach(() => {
    kvStore.set(key, seed);
  });

  it('requires a current task, real calendar date and blocked reason', async () => {
    const wait = { status: 'blocked', expected_updated_at, follow_up_date };
    for (const invalid of [
      { ...wait, waiting_reason: '  ' },
      { ...wait, waiting_reason: 'x'.repeat(501) },
      { ...wait, status: 'waiting_client', follow_up_date: '2099-02-29' },
      { ...wait, status: 'waiting_client', follow_up_date: '2000-01-01' },
      { ...wait, status: 'waiting_provider', follow_up_date: null },
      { follow_up_date },
    ])
      expect((await patch(invalid)).status).toBe(400);
    expect((await patch({ status: 'waiting_client', follow_up_date })).status).toBe(409);
    expect((await patch({ ...wait, expected_updated_at: 'stale' })).status).toBe(409);
    expect(kvStore.get(key)).toEqual(seed);
  });

  it('can reschedule or resume a waiting task and clears its reason and date', async () => {
    const paused = await (
      await patch({
        status: 'blocked',
        expected_updated_at,
        follow_up_date,
        waiting_reason: '  Missing info  ',
      })
    ).json();
    expect(paused.waiting_reason).toBe('Missing info');
    const next = await (
      await patch({
        status: 'waiting_provider',
        expected_updated_at: paused.updated_at,
        follow_up_date,
      })
    ).json();
    expect(next.waiting_reason).toBeNull();
    expect((await patch({ ...complete, expected_updated_at: next.updated_at })).status).toBe(400);
    const resumed = await patch({ status: 'in_progress', expected_updated_at: next.updated_at });
    expect(await resumed.json()).toMatchObject({
      status: 'in_progress',
      follow_up_date: null,
      waiting_reason: null,
    });
  });

  it('sends a task for review to its saved reviewer, else whoever assigned it, else the sender', async () => {
    const send = { status: 'awaiting_approval', expected_updated_at, waiting_reason: ' Filed ' };
    const sent = await (await patch(send)).json();
    expect(sent).toMatchObject({
      status: 'awaiting_approval',
      reviewer_id: 'editor',
      waiting_reason: 'Filed',
      follow_up_date: null,
    });
    kvStore.set(key, { ...seed, assignee_id: 'editor', assigned_by: 'peer' });
    expect(await (await patch(send)).json()).toMatchObject({ reviewer_id: 'peer' });
    kvStore.set(key, { ...seed, assignee_id: 'editor', assigned_by: 'peer' });
    directory.mockResolvedValueOnce({ people: [{ id: 'peer', canReview: false }] });
    expect(await (await patch(send)).json()).toMatchObject({ reviewer_id: 'editor' });
    kvStore.set(key, { ...seed, reviewer_id: 'owner', assigned_by: 'peer' });
    expect(await (await patch(send)).json()).toMatchObject({ reviewer_id: 'owner' });
    kvStore.set(key, { ...seed, reviewer_id: 'peer' });
    directory.mockResolvedValueOnce({ people: [{ id: 'peer', canReview: false }] });
    expect((await patch(send)).status).toBe(403);
    expect((await patch({ ...send, reviewer_id: 'owner' })).status).toBe(400);
    expect((await patch({ ...send, follow_up_date: '2000-01-01' })).status).toBe(400);
    expect(kvStore.get(key)).toEqual({ ...seed, reviewer_id: 'peer' });
    directory.mockClear();
    expect((await patch({ title: 'Updated' })).status).toBe(200);
    expect(directory).not.toHaveBeenCalled();
  });

  it('completes a task only from review, never straight from To do', async () => {
    expect((await patch(complete)).status).toBe(400);
    expect((await call('POST', path + '/move', { status: 'completed' })).status).toBe(400);
    kvStore.set(key, { ...seed, status: 'in_progress' });
    expect((await patch({ status: 'completed' })).status).toBe(400);
    expect(kvStore.get(key)).toEqual({ ...seed, status: 'in_progress' });
    const archived = { ...seed, status: 'archived' };
    kvStore.set(key, archived);
    expect((await patch({ status: 'completed' })).status).toBe(400);
    expect((await call('POST', path + '/unarchive', { status: 'completed' })).status).toBe(400);
    expect(kvStore.get(key)).toEqual(archived);
  });

  it('never creates or copies a task into Completed', async () => {
    kvStore.clear();
    expect((await call('POST', '/', { ...create, status: 'completed' })).status).toBe(400);
    expect(kvStore.size).toBe(0);
    kvStore.set(key, { ...seed, status: 'completed', completed_at: '2026-03-01' });
    const copy = await (await call('POST', path + '/duplicate')).json();
    expect(copy).toMatchObject({ status: 'new', completed_at: null, approved_by: null });
  });

  it('restores a task archived after completion straight to Completed', async () => {
    const done = { ...seed, status: 'archived', completed_at: '2026-03-01', approved_by: 'peer' };
    kvStore.set(key, done);
    expect(await (await patch({ status: 'completed' })).json()).toMatchObject({
      status: 'completed',
      completed_at: '2026-03-01',
      approved_by: 'peer',
    });
    kvStore.set(key, done);
    const restored = call('POST', path + '/unarchive', { status: 'completed' });
    expect(await (await restored).json()).toMatchObject({
      status: 'completed',
      approved_by: 'peer',
    });
  });

  it('reopens a completed task into To do without its approval or review note', async () => {
    kvStore.set(key, {
      ...seed,
      status: 'completed',
      completed_at: '2026-03-01',
      approved_by: 'peer',
      approved_at: '2026-03-01',
      waiting_reason: 'Filed',
    });
    const done = kvStore.get(key);
    const reopened = {
      status: 'in_progress',
      completed_at: null,
      approved_by: null,
      approved_at: null,
      waiting_reason: null,
      follow_up_date: null,
    };
    const moved = await call('POST', path + '/move', { status: 'in_progress', sort_order: 0 });
    expect(await moved.json()).toMatchObject(reopened);
    kvStore.set(key, done);
    const patched = await patch({ status: 'in_progress' });
    expect(await patched.json()).toMatchObject(reopened);
  });

  it('forgets an old completion once the task goes back to To do or is archived unfinished', async () => {
    const shelved = {
      ...seed,
      status: 'archived',
      completed_at: '2026-03-01',
      approved_by: 'peer',
      approved_at: '2026-03-01',
      waiting_reason: 'Filed',
    };
    const reopened = { completed_at: null, approved_by: null, waiting_reason: null };
    kvStore.set(key, shelved);
    expect(await (await patch({ status: 'in_progress' })).json()).toMatchObject(reopened);
    kvStore.set(key, shelved);
    const restored = await call('POST', path + '/unarchive', { status: 'in_progress' });
    expect(await restored.json()).toMatchObject({ status: 'in_progress', ...reopened });

    // Archived again before it was finished, it no longer qualifies for Completed.
    expect((await call('POST', path + '/archive')).status).toBe(200);
    expect((await patch({ status: 'completed' })).status).toBe(400);
    expect((await call('POST', path + '/unarchive', { status: 'completed' })).status).toBe(400);
    // Nor can a client write a completion time onto it.
    expect((await patch({ completed_at: '2026-03-05' })).status).toBe(400);

    // A stale completion time on unfinished work goes when it is archived, by either route.
    const stale = { ...seed, status: 'in_progress', completed_at: '2026-03-01' };
    kvStore.set(key, stale);
    expect(await (await patch({ status: 'archived' })).json()).toMatchObject({
      completed_at: null,
    });
    kvStore.set(key, stale);
    expect(await (await call('POST', path + '/archive')).json()).toMatchObject({
      completed_at: null,
    });

    // Completed work keeps it, so it can be restored to Completed.
    kvStore.set(key, { ...seed, status: 'completed', completed_at: '2026-03-01' });
    expect(await (await call('POST', path + '/archive')).json()).toMatchObject({
      status: 'archived',
      completed_at: '2026-03-01',
    });
  });

  it('lets a super admin approve any task in review, and the note of what was done stays', async () => {
    kvStore.set(key, { ...pending, reviewer_id: 'peer', waiting_reason: 'Statement filed' });
    expect((await patch(complete)).status).toBe(403);
    directory.mockClear();
    const approved = await (await call('PATCH', path, complete, 'super_admin')).json();
    expect(approved).toMatchObject({
      status: 'completed',
      approved_by: 'editor',
      reviewer_id: 'peer',
      waiting_reason: 'Statement filed',
      follow_up_date: null,
    });
    expect(directory).not.toHaveBeenCalled();
  });

  it('sends a task back to To do from review, clearing its note', async () => {
    kvStore.set(key, { ...pending, waiting_reason: 'Done' });
    const back = await (await patch({ status: 'in_progress', expected_updated_at })).json();
    expect(back).toMatchObject({
      status: 'in_progress',
      reviewer_id: 'editor',
      waiting_reason: null,
      follow_up_date: null,
    });
  });

  it('refuses approval if a new revision reached review since the draft was displayed', async () => {
    const revised = { ...pending, updated_at: '2026-12-24T08:00:00.123457+00:00' };
    kvStore.set(key, revised);
    expect(
      (await patch({ ...complete, expected_updated_at: '2026-12-24T08:00:00.123456+00:00' }))
        .status,
    ).toBe(409);
    expect(kvStore.get(key)).toEqual(revised);
    expect((await patch({ ...complete, expected_updated_at: revised.updated_at })).status).toBe(
      200,
    );
  });

  it('locks the reviewer and restricts approval to a separate, authenticated decision', async () => {
    kvStore.set(key, { ...pending, reviewer_id: 'peer' });
    expect((await patch(complete)).status).toBe(403);
    expect((await patch({ reviewer_id: 'editor', expected_updated_at })).status).toBe(400);
    kvStore.set(key, pending);
    expect((await patch({ ...complete, title: 'Edited' })).status).toBe(400);
    directory.mockResolvedValueOnce({ people: [] });
    expect((await patch(complete)).status).toBe(403);
    const approved = await (await patch(complete)).json();
    expect(approved).toMatchObject({
      status: 'completed',
      approved_at: approved.updated_at,
      completed_at: approved.updated_at,
      approved_by: 'editor',
      follow_up_date: null,
    });
    expect(await (await patch({ title: 'Revised' })).json()).toMatchObject({
      approved_by: null,
      approved_at: null,
    });
  });

  it('protects pending approvals on alternate paths and allows withdrawal even if a reviewer leaves', async () => {
    kvStore.set(key, pending);
    expect((await call('POST', '/', { ...create, ...review })).status).toBe(400);
    for (const action of ['move', 'archive', 'unarchive']) {
      expect((await call('POST', path + '/' + action, complete)).status).toBe(409);
    }
    expect((await call('DELETE', path)).status).toBe(409);
    const copy = await (await call('POST', path + '/duplicate')).json();
    expect(copy).toMatchObject({ status: 'new', follow_up_date: null, reviewer_id: null });
    expect(kvStore.get(key)).toEqual(pending);
    directory.mockResolvedValue({ people: [] });
    expect((await patch({ status: 'in_progress', expected_updated_at })).status).toBe(200);
  });
});
