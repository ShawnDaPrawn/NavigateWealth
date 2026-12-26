// @vitest-environment node
/** The Submissions list: whose each task is, and which client each submission is from. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';

const { rpc, grant, getAllClients, getClientById, linkRows } = vi.hoisted(() => ({
  rpc: vi.fn(),
  grant: vi.fn(),
  getAllClients: vi.fn(),
  getClientById: vi.fn(),
  linkRows: vi.fn(),
}));
vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => {
    // The database answers with at most a page, however many rows there are.
    const from = () => {
      let before = Infinity;
      const read = {
        select: () => read,
        eq: () => read,
        in: () => read,
        order: () => read,
        lt: (_: string, seq: number) => ((before = seq), read),
        limit: async (most: number) => {
          const { data, error } = await linkRows();
          const rows = (data ?? []).map((row: object, i: number) => ({ seq: -i, ...row }));
          const page = rows.filter(({ seq }: { seq: number }) => seq < before);
          return { data: error ? null : page.slice(0, Math.min(most, 1000)), error };
        },
      };
      return read;
    };
    return { rpc, from };
  },
}));
vi.mock('../email-service.ts', () => ({}));
vi.mock('../client-management-service.ts', () => ({
  ClientsService: class {
    getAllClients = getAllClients;
    getClientById = getClientById;
  },
}));
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: { hasCapability: grant },
}));
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'adviser'],
    'denied',
  ),
}));

import submissions from '../submissions-routes.ts';
import { submissionsService } from '../submissions-service.ts';

const STAFF = '11111111-1111-4111-8111-111111111111';
const ADVISER = '22222222-2222-4222-8222-222222222222';
const person = (n: number, name: string, phoneNumber: string) => {
  const [firstName, lastName] = name.split(' ');
  return {
    id: `aaaabbbb-cccc-4ddd-aeee-ffffffff00${n}`,
    firstName,
    lastName,
    signInEmail: `${firstName}@example.com`.toLowerCase(),
    email: `${firstName}@example.com`.toLowerCase(),
    role: 'client',
    accountStatus: 'approved',
    applicationStatus: 'approved',
    suspended: false,
    deleted: false,
    profile: { clientNumber: `NAV-ZA-00${n}`, phoneNumber },
  };
};
const thandi = person(11, 'Thandi Nkosi', '082 555 0187');
const sipho = person(12, 'Sipho Nkosi', '082 555 0187');
const lwazi = person(13, 'Lwazi Dube', '083 000 0000');
const named = (client: typeof thandi) => ({
  id: client.id,
  name: `${client.firstName} ${client.lastName}`,
  reference: client.profile.clientNumber,
});
const nobody = { client: null, unavailable: false, possible: 0 };

const send = (more: Record<string, unknown> = {}) =>
  submissionsService.create({
    type: 'contact',
    sourceChannel: 'website_form',
    submitterName: 'Thandi Nkosi',
    submitterEmail: 'thandi@example.com',
    payload: { phone: '+27 82 555 0187' },
    ...more,
  });
async function call(path: string, options: RequestOptions = {}, status = 200) {
  const res = await request(submissions, path, { user: STAFF, ...options });
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(status);
  return body;
}
const list = async () => (await call('/')).data;
const clients = async (options: RequestOptions = {}) => (await call('/clients', options)).data;
const make = async (id: string) =>
  (await call(`/${id}/task`, { method: 'POST' }, 201)).data.task.id as string;
const change = (taskId: string, fields: Record<string, unknown>) =>
  kvStore.set('task:' + taskId, { ...(kvStore.get('task:' + taskId) as object), ...fields });
const link = (taskId: string, client_id: string | null, task_created?: string) => ({
  task_id: taskId,
  task_created:
    task_created ?? (kvStore.get('task:' + taskId) as { created_at: string }).created_at,
  client_id,
});
const staff = (id: string, firstName: string, lastName: string, status = 'active') =>
  kvStore.set('personnel:profile:' + id, { id, firstName, lastName, status, role: 'admin' });

beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  grant.mockResolvedValue(true);
  getAllClients.mockResolvedValue([thandi, sipho, lwazi]);
  getClientById.mockImplementation(async (id: string) =>
    [thandi, sipho, lwazi].find((one) => one.id === id),
  );
  linkRows.mockResolvedValue({ data: [], error: null });
  rpc.mockResolvedValue({ data: null, error: null });
});

describe('the task of each submission', () => {
  const agents = (rows: unknown) =>
    rpc.mockImplementation(async (name: string) => ({
      data: name === 'board_task_agents' ? rows : true,
      error: null,
    }));

  it('names who made it, who has it and who reviews it', async () => {
    staff(STAFF, 'Shawn', 'Example');
    // Someone who has left still made the task.
    staff(ADVISER, 'Lerato', 'Mokoena', 'inactive');
    const { id } = await send();
    const taskId = await make(id);
    change(taskId, { assignee_id: ADVISER, reviewer_id: STAFF, status: 'awaiting_approval' });
    expect(await list()).toEqual([
      expect.objectContaining({
        id,
        status: 'pending',
        task: expect.objectContaining({
          id: taskId,
          status: 'awaiting_approval',
          maker: 'Shawn Example',
          owner: 'Lerato Mokoena',
          reviewer: 'Shawn Example',
        }),
      }),
    ]);
  });

  it('names them the same way on its own page, when it is made and when it is saved', async () => {
    staff(STAFF, 'Shawn', 'Example');
    const { id } = await send();
    const made = await call(`/${id}/task`, { method: 'POST' }, 201);
    expect(made.data.task.maker).toBe('Shawn Example');
    change(made.data.task.id, { assignee_id: STAFF });
    const task = { maker: 'Shawn Example', owner: 'Shawn Example' };
    expect((await call('/' + id)).data.task).toMatchObject(task);
    const saved = await call('/' + id, { method: 'PATCH', body: { notes: 'Called' } });
    expect(saved.data).toMatchObject({ notes: 'Called', task });
    await call('/nobody', {}, 404);
  });

  it('names the agent that made it, in the list and on its own page', async () => {
    const { id } = await send();
    const source = { kind: 'submission', ref: id, agent: 'Claude' };
    change(await make(id), { created_by: '99999999-9999-4999-8999-999999999999', source });
    expect((await list())[0].task.maker).toBe('Claude (agent)');
    expect((await call('/' + id)).data.task.maker).toBe('Claude (agent)');
  });

  it.each(['submissions', 'ask-vasco'])('says when it made itself (%s)', async (created_by) => {
    const { id } = await send();
    change(await make(id), { created_by });
    const [{ task }] = await list();
    expect(task.madeAt).toBeTruthy();
    expect(task).not.toHaveProperty('madeBy');
  });

  it('says which agent has it, unless that was an earlier task under the same ID', async () => {
    const { id } = await send();
    const task = await make(id);
    const { created_at: created } = kvStore.get('task:' + task) as { created_at: string };
    const row = { task, name: 'Claude', state: 'working', since: '2026-12-25T09:00:00Z' };
    agents([{ ...row, created }]);
    expect((await list())[0].task.agent).toEqual({
      name: 'Claude',
      state: 'working',
      since: row.since,
    });
    agents([{ ...row, created: '2026-01-01T00:00:00Z' }]);
    expect((await list())[0].task).not.toHaveProperty('agent');
  });

  it('still lists everything when the agents cannot be read', async () => {
    const { id } = await send();
    await make(id);
    rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
    expect((await list())[0]).toMatchObject({ id, task: { status: 'new' } });
  });
});

it('keeps when it was marked handled by hand, whatever is saved afterwards', async () => {
  const { id } = await send();
  const save = async (body: object) => {
    await call('/' + id, { method: 'PATCH', body });
    return (await list())[0].completedAt;
  };
  expect(await save({ notes: 'Called' })).toBeUndefined();
  const at = await save({ status: 'completed' });
  expect(Date.parse(at)).not.toBeNaN();
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(await save({ notes: 'Wrong number' })).toBe(at);
  expect(await save({ status: 'completed' })).toBe(at);
  expect(await save({ status: 'new' })).toBeUndefined();
});

it('leaves sign-ups, which wait in Applications, out of the count', async () => {
  await send();
  await send({ type: 'client_signup', sourceChannel: 'client_portal' });
  expect((await call('/count/new')).count).toBe(1);
  expect(await list()).toHaveLength(2);
});

describe('the client of each submission', () => {
  it('is the one its own page names, however it is known', async () => {
    const matched = await send();
    const unsure = await send({ submitterName: 'T', submitterEmail: 'new@example.com' });
    const lead = await send({ submitterName: 'New Lead', submitterEmail: 'n@x.co', payload: {} });
    const signedIn = await send({
      sourceChannel: 'client_portal',
      payload: { clientId: lwazi.id },
    });
    const chosen = await send();
    await submissionsService.update(chosen.id, { clientId: sipho.id });
    const nobodyWeKnow = await send();
    await submissionsService.update(nobodyWeKnow.id, { clientId: null });
    const tasked = await send();
    const taskId = await make(tasked.id);
    linkRows.mockResolvedValue({ data: [link(taskId, sipho.id), link(taskId, thandi.id)] });
    rpc.mockResolvedValue({ data: { clientId: sipho.id, revision: '2' }, error: null });

    const found = await clients();
    expect(found).toEqual({
      [matched.id]: { ...nobody, client: named(thandi) },
      [unsure.id]: { ...nobody, possible: 2 },
      [lead.id]: nobody,
      [signedIn.id]: { ...nobody, client: named(lwazi) },
      [chosen.id]: { ...nobody, client: named(sipho) },
      [nobodyWeKnow.id]: nobody,
      [tasked.id]: { ...nobody, client: named(sipho) },
    });
    for (const [id, row] of Object.entries(found)) {
      const page = (await call(`/${id}/client`)).data;
      expect({ ...page, possible: page.possible.length }, id).toMatchObject(row as object);
    }
  });

  it('reads the client list once, however many submissions there are', async () => {
    for (let i = 0; i < 5; i++) await send();
    await clients();
    expect(getAllClients).toHaveBeenCalledTimes(1);
  });

  it('finds a client behind a long history of links on another task', async () => {
    const [busy, quiet] = [await send(), await send()];
    const [busyTask, quietTask] = [await make(busy.id), await make(quiet.id)];
    const history = Array.from({ length: 2300 }, () => link(busyTask, sipho.id));
    linkRows.mockResolvedValue({ data: [...history, link(quietTask, thandi.id)] });
    const found = await clients();
    expect(found[busy.id].client).toEqual(named(sipho));
    expect(found[quiet.id].client).toEqual(named(thandi));
  });

  it('does not carry a client over from an earlier task under the same ID', async () => {
    const { id } = await send();
    const taskId = await make(id);
    linkRows.mockResolvedValue({ data: [link(taskId, thandi.id, '2026-01-01T00:00:00Z')] });
    expect((await clients())[id]).toEqual(nobody);
  });

  it('is matched again once its task is deleted', async () => {
    const { id } = await send();
    kvStore.delete('task:' + (await make(id)));
    expect((await clients())[id].client).toEqual(named(thandi));
  });

  it('names nobody an adviser may not open, and counts only those they may', async () => {
    kvStore.set(`user_profile:${thandi.id}:personal_info`, { adviserId: ADVISER });
    const own = await send();
    const other = await send({
      submitterName: 'Lwazi Dube',
      submitterEmail: 'lwazi@example.com',
      payload: {},
    });
    const either = await send({ submitterName: 'T', submitterEmail: 'new@example.com' });
    expect(await clients({ user: ADVISER, as: 'adviser' })).toEqual({
      [own.id]: { ...nobody, client: named(thandi) },
      [other.id]: { ...nobody, unavailable: true },
      [either.id]: { ...nobody, possible: 1 },
    });
  });

  it('does not name a colleague, or someone whose record is closed', async () => {
    staff(thandi.id, 'Thandi', 'Nkosi');
    getAllClients.mockResolvedValue([thandi, { ...sipho, deleted: true }]);
    const { id } = await send();
    const portal = await send({ sourceChannel: 'client_portal', payload: { clientId: sipho.id } });
    expect(await clients()).toEqual({
      [id]: { ...nobody, unavailable: true },
      [portal.id]: { ...nobody, unavailable: true },
    });
  });

  it('leaves sign-ups to Applications', async () => {
    await send({ type: 'client_signup', sourceChannel: 'client_portal' });
    expect(await clients()).toEqual({});
  });

  it('is only for staff with the Clients permission, and is never kept', async () => {
    await send();
    const res = await request(submissions, '/clients', { user: STAFF });
    expect(res.headers.get('Cache-Control')).toContain('no-store');
    getAllClients.mockClear();
    grant.mockImplementation(async (_: string, module: string) => module !== 'clients');
    await call('/clients', {}, 403);
    await call('/clients', { auth: false }, 401);
    await call('/clients', { as: 'client' }, 403);
    expect(getAllClients).not.toHaveBeenCalled();
  });

  it('says so when the links cannot be read, instead of calling a client a new lead', async () => {
    await make((await send()).id);
    linkRows.mockResolvedValue({ data: null, error: { message: 'down' } });
    const res = await request(submissions, '/clients', { user: STAFF });
    expect(res.status).toBe(500);
  });
});
