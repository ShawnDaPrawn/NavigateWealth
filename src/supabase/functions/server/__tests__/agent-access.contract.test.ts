// @vitest-environment node
/** What a super admin switches on for an agent decides which tools it has. */
import { beforeEach, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const h = await import('./helpers/contract-harness.ts');
  return {
    requireSuperAdmin: h.makeRoleGate(['super_admin'], 'FORBIDDEN', 'client'),
    requireAuth: h.makeRoleGate(['super_admin', 'admin', 'adviser'], 'FORBIDDEN', 'adviser'),
  };
});
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../vault-unlock.ts', () => ({
  requireUnlocked: (_c: unknown, next: () => Promise<void>) => next(),
}));
const keyRpc = vi.hoisted(() => vi.fn());
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    rpc: keyRpc,
    from: () => ({
      insert: ({ key, value }: { key: string; value: unknown }) => {
        kvStore.set(key, value);
        return { error: null };
      },
      update: ({ value }: { value: unknown }) => ({
        eq: (_k: string, key: string) => ({
          eq: () => ({
            select: () => {
              kvStore.set(key, value);
              return { data: [{ key }], error: null };
            },
          }),
        }),
      }),
    }),
  }),
}));

import { hubTools } from '../../../../shared/agent-hub-tools.ts';
import { tools } from '../password-vault-mcp-tools.ts';
import { connections } from '../repositories/vault-store.ts';
import { admin, call, connect, events, seed, tool } from './helpers/vault-agents.ts';

const names = async (token: string) =>
  (await call(token, 'tools/list')).result.tools.map((t: { name: string }) => t.name) as string[];
const instructions = async (token: string) =>
  (await call(token, 'initialize', { protocolVersion: '2025-06-18' })).result
    .instructions as string;
const TASK_TOOLS = hubTools.filter((t) => t.switch === 'tasks').map((t) => t.name);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  keyRpc.mockResolvedValue({ data: randomBytes(32).toString('base64') });
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

it('shows staff exactly the tools the server has', () => {
  expect(hubTools.map((t) => t.name).sort()).toEqual(tools.map((t) => t.name).sort());
});

it('takes the task tools away from an agent whose tasks are switched off, and gives them back', async () => {
  const { token, id } = await connect(null);
  await admin('/connections/' + id, 'PUT', { tasks: 'work' });
  expect(await names(token)).toEqual(expect.arrayContaining(TASK_TOOLS));
  expect(await instructions(token)).toContain('my_tasks');

  expect((await admin('/connections/' + id, 'PUT', { tasks: 'off' })).json.tasks).toBe('off');
  const left = await names(token);
  expect(left.filter((name) => TASK_TOOLS.includes(name))).toEqual([]);
  expect(left).toEqual(expect.arrayContaining(['search_skills', 'search_logins']));
  // Not only hidden: calling one from an old list is refused.
  expect((await tool(token, 'my_tasks')).code).toBe(-32602);
  const told = await instructions(token);
  expect(told).not.toContain('my_tasks');
  expect(told).toContain('Never contact a client');

  await admin('/connections/' + id, 'PUT', { tasks: 'work' });
  expect(await names(token)).toEqual(expect.arrayContaining(TASK_TOOLS));
});

it('keeps tasks for an agent connected before the switch, and starts a new one with them off', async () => {
  const { token, id } = await connect(null);
  expect((await names(token)).filter((name) => TASK_TOOLS.includes(name))).toEqual([]);
  const { tasks: _tasks, ...before } = (await connections.get(id))!;
  await connections.put(id, before);
  expect(await names(token)).toEqual(expect.arrayContaining(TASK_TOOLS));
});

it('lets an agent make tasks only once that is switched on, with or without its own', async () => {
  const { token, id } = await connect(null);
  await admin('/connections/' + id, 'PUT', { tasks: 'work' });
  expect(await names(token)).not.toContain('create_task');
  expect((await tool(token, 'create_task', { title: 'Call back' })).code).toBe(-32602);
  expect(await instructions(token)).not.toContain('create_task');

  const saved = await admin('/connections/' + id, 'PUT', { tasks: 'off', makesTasks: true });
  expect(saved.json).toMatchObject({ tasks: 'off', makesTasks: true });
  expect(
    (await names(token)).filter((name) => [...TASK_TOOLS, 'create_task'].includes(name)),
  ).toEqual(['create_task']);
  expect(await instructions(token)).toContain('create_task');
  expect(await events()).toContain('No tasks · Makes tasks · No clients');
});

it('lets an agent read what came in, and make its tasks, only as far as that is switched on', async () => {
  const { token, id } = await connect(null);
  const set = async (submissions: string) => {
    const saved = await admin('/connections/' + id, 'PUT', { submissions });
    expect(saved.json.submissions).toBe(submissions);
    const has = await names(token);
    return ['list_submissions', 'make_task', 'create_task'].filter((name) => has.includes(name));
  };
  // Off when it is connected, and off for one connected before the switch existed.
  expect((await connections.get(id))!.submissions).toBe('off');
  expect(await set('off')).toEqual([]);
  const { submissions: _none, ...before } = (await connections.get(id))!;
  await connections.put(id, before);
  expect(await names(token)).not.toContain('list_submissions');
  expect((await tool(token, 'list_submissions')).code).toBe(-32602);
  expect(await instructions(token)).not.toContain('list_submissions');

  expect(await set('read')).toEqual(['list_submissions']);
  expect((await tool(token, 'make_task', { submission_id: 'sub_1' })).code).toBe(-32602);
  expect(await instructions(token)).toContain('list_submissions');
  expect(await instructions(token)).not.toContain('make_task');

  expect(await set('tasks')).toEqual(['list_submissions', 'make_task']);
  expect(await instructions(token)).toContain('make_task');
  const log = await events();
  expect(log).toContain('No clients · Submissions: read · Skills');
  expect(log).toContain('No clients · Submissions: read and make tasks · Skills');
  expect((await admin('/connections/' + id, 'PUT', { submissions: 'all' })).status).toBe(400);
});

it('says in Activity what an agent was allowed, and what it looked at', async () => {
  await seed();
  const { token, id } = await connect(null, 'ask');
  await admin('/connections/' + id, 'PUT', { tasks: 'work', writesSkills: true });
  for (const name of ['list_services', 'search_logins', 'get_platform_guide'])
    expect((await tool(token, name)).isError).toBe(false);
  const log = await events();
  expect(log).toContain(
    'Claude — skills · No tasks · No clients · Skills: read · Passwords: ask me',
  );
  expect(log).toContain(
    'Claude — skills · Tasks · No clients · Skills: read and suggest · Passwords: ask me',
  );
  for (const action of ['Listed the services', 'Searched logins', 'Read the platform guide'])
    expect(log).toContain(action);
});

const touches = () => keyRpc.mock.calls.filter(([name]) => name === 'touch_agent');

it('notes that an agent called without putting back a switch turned off meanwhile', async () => {
  const { token, id } = await connect(null);
  const before = (await connections.get(id))!;
  // The agent's call reads the connection, and a super admin saves a change before it is noted.
  await admin('/connections/' + id, 'PUT', { tasks: 'off', passwords: 'never', status: 'paused' });
  const read = vi.spyOn(connections, 'get').mockResolvedValueOnce({ ...before, tasks: 'work' });
  await call(token, 'ping');
  read.mockRestore();
  expect(await connections.get(id)).toMatchObject({
    tasks: 'off',
    passwords: 'never',
    status: 'paused',
  });
  expect(touches()).toEqual([['touch_agent', { p_agent: id, p_tasks: false }]]);
});

it('works on when the time of a call cannot be noted', async () => {
  const { token } = await connect(null);
  keyRpc.mockRejectedValueOnce(new Error('no database'));
  expect((await call(token, 'ping')).result).toEqual({});
});

it('saves how often an agent runs, and says so in Activity', async () => {
  const { id } = await connect(null);
  const runs = 'Every hour, 07:00–18:00 on weekdays';
  const saved = await admin('/connections/' + id, 'PUT', {
    runs: ' ' + runs + ' ',
    tasksCheckedAt: '2020-01-01T00:00:00Z',
  });
  expect(saved.json.runs).toBe(runs);
  // Only the agent's own call says when it checked.
  expect(saved.json.tasksCheckedAt).toBeUndefined();
  expect(await events()).toContain('runs: ' + runs);
  expect((await admin('/connections/' + id, 'PUT', { runs: 'x'.repeat(121) })).status).toBe(400);
  expect((await admin('/connections/' + id, 'PUT', { runs: '' })).json.runs).toBe('');
});

it('lists the agents with how many cards each has open, and still lists them without', async () => {
  const { id } = await connect(null);
  const work = { [id]: { open: 2, startedAt: null } };
  keyRpc.mockImplementation(async (name: string) =>
    name === 'agent_workload' ? { data: work } : { data: null },
  );
  const listed = await admin('/connections');
  expect(listed.json).toMatchObject({ items: [{ id }], aiPaused: false, work });
  keyRpc.mockResolvedValue({ data: null, error: { message: 'unavailable' } });
  const without = await admin('/connections');
  expect(without.status).toBe(200);
  expect(without.json).toMatchObject({ items: [{ id }], work: null });
});
