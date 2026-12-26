// @vitest-environment node
/** Which client a submission is from: who says so, who may see it, and who may change it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';

const { rpc, grant, getAllClients, getClientById } = vi.hoisted(() => ({
  rpc: vi.fn(),
  grant: vi.fn(),
  getAllClients: vi.fn(),
  getClientById: vi.fn(),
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
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ rpc }) }));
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
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(['admin'], 'denied'),
}));

import * as kv from '../kv_store.tsx';
import { NotFoundError } from '../error.middleware.ts';
import submissions from '../submissions-routes.ts';
import { submissionsService } from '../submissions-service.ts';

const STAFF = '11111111-1111-4111-8111-111111111111';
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
const named = (client: typeof thandi) => ({
  id: client.id,
  name: `${client.firstName} ${client.lastName}`,
  reference: client.profile.clientNumber,
});
const nobody = { client: null, unavailable: false, from: 'match', shared: [], possible: [] };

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
const read = async (id: string) => (await call(`/${id}/client`)).data;
const choose = (id: string, clientId: unknown, status = 200) =>
  call(`/${id}/client`, { method: 'POST', body: { clientId } }, status);
const links = () => rpc.mock.calls.filter(([name]) => name === 'set_task_client');

beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  grant.mockResolvedValue(true);
  getAllClients.mockResolvedValue([thandi, sipho]);
  getClientById.mockImplementation(async (id: string) => {
    const client = [thandi, sipho].find((one) => one.id === id);
    if (!client) throw new NotFoundError('Client not found');
    return client;
  });
  rpc.mockResolvedValue({ data: true, error: null });
});

describe('what they typed', () => {
  it('names the one client it matches, and says how', async () => {
    expect(await read((await send()).id)).toEqual({
      ...nobody,
      client: named(thandi),
      shared: ['email', 'phone', 'name'],
    });
  });

  it('says who looks after them, and still names them when that cannot be read', async () => {
    const { id } = await send();
    const adviser = '22222222-2222-4222-8222-222222222222';
    const save = (status: string) =>
      kvStore.set('personnel:profile:' + adviser, {
        id: adviser,
        firstName: 'Shawn',
        lastName: 'Example',
        email: 'shawn@example.com',
        role: 'adviser',
        status,
      });
    kvStore.set(`user_profile:${thandi.id}:personal_info`, { adviserId: adviser });
    save('active');
    expect(await read(id)).toMatchObject({ client: named(thandi), adviser: 'Shawn Example' });
    // Someone who has left looks after nobody.
    save('inactive');
    expect(await read(id)).not.toHaveProperty('adviser');

    const get = vi.mocked(kv.get).getMockImplementation()!;
    vi.mocked(kv.get).mockImplementation(async (key: string) => {
      if (key === 'personnel:profile:' + adviser) throw new Error('down');
      return get(key);
    });
    const answer = await read(id);
    expect(answer).toMatchObject({ client: named(thandi) });
    expect(answer).not.toHaveProperty('adviser');
  });

  it('offers who it may be, and links nobody, when it is not certain', async () => {
    const { id } = await send({ submitterName: 'T', submitterEmail: 'new@example.com' });
    expect(await read(id)).toEqual({
      ...nobody,
      possible: [
        { client: named(thandi), shared: ['phone'] },
        { client: named(sipho), shared: ['phone'] },
      ],
    });
    await call(`/${id}/task`, { method: 'POST' }, 201);
    expect(links()).toEqual([]);
  });

  it('is a new lead when nobody matches, or their record is closed', async () => {
    const lead = { submitterName: 'Lwazi Dube', submitterEmail: 'l@example.com', payload: {} };
    expect(await read((await send(lead)).id)).toEqual(nobody);
    getAllClients.mockResolvedValue([{ ...thandi, deleted: true }]);
    expect(await read((await send()).id)).toEqual(nobody);
  });
});

describe('a member of staff says who it is', () => {
  it('stands over the match, for the submission and for its task', async () => {
    const { id } = await send();
    await choose(id, sipho.id);
    expect(await read(id)).toEqual({ ...nobody, from: 'staff', client: named(sipho) });
    await call(`/${id}/task`, { method: 'POST' }, 201);
    expect(links()).toEqual([
      ['set_task_client', expect.objectContaining({ p_client: sipho.id, p_actor: STAFF })],
    ]);
  });

  it('can say it is not a client at all', async () => {
    const { id } = await send();
    await choose(id, null);
    expect(await read(id)).toEqual({ ...nobody, from: 'staff' });
    await call(`/${id}/task`, { method: 'POST' }, 201);
    expect(links()).toEqual([]);
  });

  it('keeps what was sent, and keeps the choice out of the list', async () => {
    const before = await send();
    await choose(before.id, thandi.id);
    const { data } = await call('/' + before.id);
    expect(data).toMatchObject({ payload: before.payload, status: 'new' });
    expect(data).not.toHaveProperty('clientId');
  });

  it('refuses anything but a client they may open', async () => {
    const { id } = await send();
    await choose(id, 'aaaabbbb-cccc-4ddd-aeee-ffffffff0099', 404);
    await choose(id, 'not-an-id', 400);
    await choose(id, undefined, 400);
    await choose('sub_none', thandi.id, 404);
    expect((await read(id)).from).toBe('match');
  });
});

describe('once it has a task', () => {
  it("shows the task's client, which is changed on the task", async () => {
    const { id } = await send();
    const { data } = await call(`/${id}/task`, { method: 'POST' }, 201);
    rpc.mockResolvedValue({ data: { clientId: sipho.id, revision: '1' }, error: null });
    expect(await read(id)).toEqual({ ...nobody, from: 'task', client: named(sipho) });
    expect(rpc).toHaveBeenLastCalledWith('current_task_client', { p_task: data.task.id });
    await choose(id, thandi.id, 409);

    rpc.mockResolvedValue({ data: { clientId: null, revision: '2' }, error: null });
    expect(await read(id)).toEqual({ ...nobody, from: 'task' });

    kvStore.delete('task:' + data.task.id);
    expect((await read(id)).from).toBe('match');
  });
});

describe('when one person chooses the client while another makes the task', () => {
  const make = (id: string) => call(`/${id}/task`, { method: 'POST' }, 201);
  const linked = () => links().map(([, args]) => args.p_client);

  it('links the choice that was saved while the client list was being read', async () => {
    const { id } = await send();
    getAllClients.mockImplementationOnce(async () => {
      await choose(id, sipho.id);
      return [thandi, sipho];
    });
    await make(id);
    expect(linked()).toEqual([sipho.id]);
  });

  it('links nobody when they said it is not a client', async () => {
    const { id } = await send();
    getAllClients.mockImplementationOnce(async () => {
      await choose(id, null);
      return [thandi, sipho];
    });
    await make(id);
    expect(linked()).toEqual([]);
  });

  it.each(['its first task', 'another task, after the first was deleted'])(
    'refuses a choice that comes too late for %s',
    async (which) => {
      const { id } = await send();
      if (which !== 'its first task') {
        kvStore.delete('task:' + (await make(id)).data.task.id);
        rpc.mockClear();
      }
      // The task is made after the choice was checked, and before it is saved.
      const read = vi.mocked(kv.get).getMockImplementation()!;
      let asked = false;
      vi.mocked(kv.get).mockImplementation(async (key: string) => {
        const value = await read(key);
        if (!asked && key === 'submission:' + id) {
          asked = true;
          vi.mocked(kv.get).mockImplementation(read);
          if (which === 'its first task') await make(id);
          else
            vi.mocked(kv.get).mockImplementation(async (next: string) => {
              const before = await read(next);
              if (!next.startsWith('task:')) return before;
              vi.mocked(kv.get).mockImplementation(read);
              await make(id);
              return before;
            });
        }
        return value;
      });
      await choose(id, sipho.id, 409);
      vi.mocked(kv.get).mockImplementation(read);
      expect(linked()).toEqual([thandi.id]);
      expect(kvStore.get('submission:' + id)).not.toHaveProperty('clientId');
    },
  );
});

describe('someone who was signed in', () => {
  it.each(['client_portal', 'ask_vasco'])('is known, whatever they typed (%s)', async (channel) => {
    const { id } = await send({ sourceChannel: channel, payload: { clientId: sipho.id } });
    expect(await read(id)).toEqual({ ...nobody, from: 'session', client: named(sipho) });
    await choose(id, thandi.id, 409);
    expect(getAllClients).not.toHaveBeenCalled();
  });

  it.each(['client_portal', 'ask_vasco'])(
    'cannot be claimed by sending that channel to the public form (%s)',
    async (sourceChannel) => {
      const body = { type: 'contact', sourceChannel, payload: { clientId: thandi.id } };
      await call(
        '/',
        { method: 'POST', auth: false, body },
        sourceChannel === 'ask_vasco' ? 400 : 401,
      );
      expect([...kvStore.keys()].filter((key) => key.startsWith('submission:'))).toEqual([]);
    },
  );

  it('is not someone who says so on the public form', async () => {
    const lead = { submitterName: 'L', submitterEmail: 'l@example.com' };
    const { id } = await send({ ...lead, payload: { clientId: thandi.id, userId: thandi.id } });
    expect(await read(id)).toEqual(nobody);
  });
});

describe('who may see it', () => {
  it('is staff with the Clients permission, and nobody reads the client list for anyone else', async () => {
    const { id } = await send();
    grant.mockImplementation(async (_: string, module: string) => module !== 'clients');
    await call(`/${id}/client`, {}, 403);
    await choose(id, null, 403);
    await call(`/${id}/client`, { auth: false }, 401);
    await call(`/${id}/client`, { as: 'client' }, 403);
    expect(getAllClients).not.toHaveBeenCalled();
    expect(kvStore.get('submission:' + id)).not.toHaveProperty('clientId');
  });

  it('lets only staff who may change tasks change it', async () => {
    const { id } = await send();
    grant.mockImplementation(async (_: string, module: string, action: string) =>
      module === 'tasks' ? action === 'view' : true,
    );
    expect((await read(id)).client).toEqual(named(thandi));
    await choose(id, null, 403);
    expect(kvStore.get('submission:' + id)).not.toHaveProperty('clientId');
  });

  it('says a client is linked without naming one they may not open', async () => {
    const { id } = await send();
    await choose(id, sipho.id);
    getClientById.mockResolvedValue({ ...sipho, deleted: true });
    expect(await read(id)).toEqual({ ...nobody, from: 'staff', unavailable: true });
  });

  it('is never kept by a browser or a proxy', async () => {
    const { id } = await send();
    const res = await request(submissions, `/${id}/client`, { user: STAFF });
    expect(res.headers.get('Cache-Control')).toContain('no-store');
  });
});
