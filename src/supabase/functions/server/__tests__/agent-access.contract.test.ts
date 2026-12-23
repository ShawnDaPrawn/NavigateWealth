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
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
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
const TASK_TOOLS = hubTools.filter((t) => t.area === 'tasks').map((t) => t.name);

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
