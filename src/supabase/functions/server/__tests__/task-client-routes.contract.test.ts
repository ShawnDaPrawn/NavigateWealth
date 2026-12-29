import { beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_TEST_USER, kvStore, request } from './helpers/contract-harness.ts';
import app from '../tasks-routes.ts';

const { listUsers, getUserById, rpc, grant } = vi.hoisted(() => ({
  listUsers: vi.fn(),
  getUserById: vi.fn(),
  rpc: vi.fn(),
  grant: vi.fn(),
}));
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super-admin', 'super_admin'],
    'denied',
  ),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: { hasCapability: grant },
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ auth: { admin: { listUsers, getUserById } }, rpc }),
}));

const clientId = 'aaaabbbb-cccc-4ddd-aeee-ffffffff0011';
const profile = {
  personalInformation: { firstName: 'Lee', surname: 'Day' },
  clientNumber: 'NAV-ZA-0042',
};
const user = { id: clientId, user_metadata: { firstName: 'Old' }, email: 'private@example.test' };
const profileKey = 'user_profile:' + clientId + ':personal_info';
const option = { id: clientId, name: 'Lee Day', reference: profile.clientNumber };
const revision = '9007199254740993';
const link = { clientId, revision };
const path = '/task-1/client';
const reverse = '/for-client/' + clientId;
const body = { clientId, expectedRevision: null, expectedCreatedAt: 'born' };
const post = (input: unknown) => request(app, path, { method: 'POST', body: input });
const search = (q: string) => request(app, '/client-options', { method: 'POST', body: { q } });
const board = () => request(app, '/board-clients');

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  kvStore.clear();
  kvStore.set('task:task-1', { id: 'task-1', status: 'new', created_at: 'born' });
  kvStore.set(profileKey, profile);
  grant.mockResolvedValue(true);
  listUsers.mockResolvedValue({ data: { users: [user] } });
  getUserById.mockImplementation(async (id: string) => ({ data: { user: { ...user, id } } }));
  rpc.mockResolvedValue({ data: null });
});

it('requires authentication, tasks and clients on all five paths before reading private data', async () => {
  expect((await request(app, path, { auth: false })).status).toBe(401);
  expect((await request(app, path, { as: 'client' })).status).toBe(403);
  expect((await request(app, '/board-clients', { auth: false })).status).toBe(401);
  for (const denied of ['tasks', 'clients']) {
    grant.mockImplementation((_, module) => module !== denied);
    for (const response of await Promise.all([
      request(app, path),
      request(app, reverse),
      search('Day'),
      post(body),
      board(),
    ]))
      expect(response.status).toBe(403);
  }
  expect(rpc).not.toHaveBeenCalled();
  expect(listUsers).not.toHaveBeenCalled();
  expect(getUserById).not.toHaveBeenCalled();
});

it('grants read-only staff a limited projection on both sides', async () => {
  grant.mockImplementation((_, __, action) => action === 'view');
  rpc.mockResolvedValueOnce({ data: link });
  const read = await request(app, path);
  expect(read.headers.get('Cache-Control')).toContain('no-store');
  expect(await read.json()).toEqual({ client: option, revision, unavailable: false });
  const row = { id: 'task-1', title: 'Read', status: 'completed' };
  rpc.mockResolvedValueOnce({ data: Array(51).fill({ ...row, details: 'private' }) });
  expect(await (await request(app, reverse)).json()).toEqual({
    tasks: Array(50).fill(row),
    more: true,
  });
  expect(rpc).toHaveBeenLastCalledWith('client_linked_tasks', { p_client: clientId });
  expect((await post(body)).status).toBe(403);
  expect((await search('Day')).status).toBe(403);
});

it('names each board client once, for read-only staff, leaving out any they may not see', async () => {
  grant.mockImplementation((_, __, action) => action === 'view');
  const staff = 'aaaabbbb-cccc-4ddd-aeee-ffffffff0022';
  kvStore.set('personnel:profile:' + staff, { id: staff });
  rpc.mockResolvedValueOnce({
    data: [
      { id: 'task-1', clientId },
      { id: 'task-2', clientId },
      { id: 'task-3', clientId: staff },
    ],
  });
  const read = await board();
  expect(read.status).toBe(200);
  expect(await read.json()).toEqual({
    links: [
      { taskId: 'task-1', client: option },
      { taskId: 'task-2', client: option },
    ],
    more: false,
  });
  expect(rpc).toHaveBeenCalledWith('board_task_clients', {});
  expect(getUserById).toHaveBeenCalledTimes(1);
});

it('names at most 500 linked tasks and says when there are more', async () => {
  rpc.mockResolvedValueOnce({
    data: Array.from({ length: 501 }, (_, i) => ({ id: 'task-' + i, clientId })),
  });
  const result = await (await board()).json();
  expect(result.links).toHaveLength(500);
  expect(result.more).toBe(true);
  expect(getUserById).toHaveBeenCalledTimes(1);
});

it('finds legacy profiles on later pages by name or client number without returning auth data', async () => {
  listUsers.mockResolvedValueOnce({ data: { users: Array(100).fill({ id: 'other' }) } });
  for (const q of ['  lee dAy ', 'nav-za-00'])
    expect(await (await search(q)).json()).toEqual({ clients: [option], more: false });
  expect(listUsers).toHaveBeenNthCalledWith(2, { page: 2, perPage: 100 });
  expect((await search(' x ')).status).toBe(400);
});

it('limits distinct matching clients and rechecks names before returning them', async () => {
  const users = Array.from({ length: 21 }, () => ({ ...user, id: crypto.randomUUID() }));
  for (const row of users) kvStore.set('user_profile:' + row.id + ':personal_info', profile);
  listUsers.mockResolvedValue({ data: { users } });
  const result = await (await search('day')).json();
  expect(result.clients).toHaveLength(20);
  expect(result.more).toBe(true);
  expect(await (await search('Old')).json()).toEqual({ clients: [], more: false });
});

it.each([
  { accountStatus: 'submitted_for_review', applicationStatus: 'submitted' },
  { accountStatus: 'no_application', applicationStatus: 'draft' },
  { applicationStatus: 'pending' },
  { application_id: 'missing' },
])('finds, names and links someone whose application is not approved yet (%o)', async (status) => {
  kvStore.set(profileKey, { ...profile, ...status });
  for (const typed of ['Lee', 'day lee', 'Lee 0042']) {
    expect(await (await search(typed)).json()).toEqual({ clients: [option], more: false });
  }
  rpc.mockResolvedValueOnce({ data: link });
  expect(await (await request(app, path)).json()).toMatchObject({ client: option });
  rpc.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: true });
  expect((await post(body)).status).toBe(200);
});

it.each([
  [profileKey, { accountStatus: 'closed' }],
  [profileKey, { accountStatus: 'suspended', applicationStatus: 'submitted' }],
  [profileKey, { accountStatus: 'declined' }],
  ['security:' + clientId, { suspended: true }],
  ['security:' + clientId, { deleted: true }],
  ['personnel:profile:' + clientId, { id: clientId }],
  [profileKey, { applicationStatus: 'declined', accountStatus: 'active' }],
] as const)(
  'excludes unavailable clients from searches, reads and writes (%s %o)',
  async (key, value) => {
    kvStore.set(key, { ...profile, ...value });
    rpc.mockResolvedValueOnce({ data: link });
    expect(await (await request(app, path)).json()).toEqual({
      client: null,
      revision,
      unavailable: true,
    });
    expect((await request(app, reverse)).status).toBe(404);
    expect(await (await search('Lee')).json()).toEqual({ clients: [], more: false });
    expect((await post(body)).status).toBe(404);
  },
);

it('uses the session actor, normalizes IDs and never overwrites a raced link', async () => {
  kvStore.set('task:task-1', { id: 'task-1', createdAt: 'born', status: 'waiting_provider' });
  rpc.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ data: true });
  expect((await post({ ...body, clientId: clientId.toUpperCase(), actor: 'forged' })).status).toBe(
    200,
  );
  expect(rpc).toHaveBeenLastCalledWith('set_task_client', {
    p_task: 'task-1',
    p_created: 'born',
    p_client: clientId,
    p_expected: null,
    p_actor: DEFAULT_TEST_USER,
  });
  rpc.mockResolvedValueOnce({ data: link }).mockResolvedValueOnce({ data: false });
  expect((await post({ ...body, clientId: null, expectedRevision: revision })).status).toBe(409);
  expect(rpc).toHaveBeenLastCalledWith(
    'set_task_client',
    expect.objectContaining({ p_expected: revision, p_client: null }),
  );
  rpc.mockResolvedValueOnce({ data: link });
  expect((await post(body)).status).toBe(409);
  expect(rpc).toHaveBeenLastCalledWith('current_task_client', { p_task: 'task-1' });
});

it('rejects malformed, missing, stale, template and locked tasks', async () => {
  expect((await post({ ...body, clientId: 'bad' })).status).toBe(400);
  expect((await post({ clientId })).status).toBe(400);
  expect((await post({ ...body, expectedCreatedAt: 'old' })).status).toBe(409);
  for (const state of [
    { isTemplate: true },
    { is_template: true },
    ...['awaiting_approval', 'completed', 'archived'].map((status) => ({ status })),
  ]) {
    kvStore.set('task:task-1', { id: 'task-1', created_at: 'born', ...state });
    expect((await post(body)).status).toBe(409);
  }
  kvStore.clear();
  expect((await post(body)).status).toBe(404);
  expect(rpc).not.toHaveBeenCalled();
});
