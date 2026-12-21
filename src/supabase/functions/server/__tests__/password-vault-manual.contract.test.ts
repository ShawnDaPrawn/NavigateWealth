// @vitest-environment node
import { expect, it, vi } from 'vitest';
import mcp from '../password-vault-mcp.ts';
import { issueConnection } from '../vault-connections.ts';
import { connections, events } from '../repositories/vault-store.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
const searchManual = vi.hoisted(() => vi.fn());
vi.mock('../repositories/operating-manual.ts', () => ({ searchManual, readManualEntry: vi.fn() }));
const jobs = vi.hoisted(() => ({ assignedTasks: vi.fn(), updateAssignedTask: vi.fn() }));
vi.mock('../repositories/task-runs.ts', () => jobs);

async function connect(defaultTool: string) {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  const serviceIds = ['navigate-wealth'];
  const {
    token,
    connection: { id },
  } = await issueConnection({
    name: 'Research',
    tool: 'claude',
    passwords: 'never',
    serviceIds,
    redirectUri: '',
    expiresInDays: 1,
  });
  const row = { ...(await connections.get(id))!, lastUsed: new Date().toISOString() };
  await connections.put(id, row);
  const rpc = async (args?: Record<string, unknown>, name = defaultTool) => {
    const res = await mcp.request('/', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: args ? 'tools/call' : 'tools/list',
        params: { name, arguments: args },
      }),
    });
    return res.status === 200 ? res.json() : res.status;
  };
  return { id, row, serviceIds, rpc };
}

it('uses only the authenticated agent and its current service scope for manual searches', async () => {
  const name = 'search_operating_manual';
  const { id, row, serviceIds, rpc } = await connect(name);
  const entry = { id: crypto.randomUUID(), version: 3, steps: ['Review the instruction'] };
  const query = 'fund switch';
  searchManual.mockResolvedValueOnce([entry]).mockResolvedValueOnce([]);
  expect((await rpc()).result.tools).toContainEqual(
    expect.objectContaining({ name, annotations: { readOnlyHint: true } }),
  );
  expect((await rpc({ query, agentId: 'another' })).error.code).toBe(-32602);
  expect((await rpc({ query: ' ' })).error.code).toBe(-32602);
  expect((await rpc({ query, service_id: 'other' })).result.content[0].text).toBe('[]');
  expect(searchManual).not.toHaveBeenCalled();
  expect(
    JSON.parse((await rpc({ query, service_id: serviceIds[0] })).result.content[0].text),
  ).toEqual([entry]);
  expect(searchManual).toHaveBeenCalledWith(query, { agentId: id, serviceIds }, serviceIds[0]);
  expect((await events.list()).items[0]).toMatchObject({ actorId: id, detail: entry.id + ' v3' });

  await connections.put(id, { ...row, serviceIds: ['other'] });
  await rpc({ query });
  expect(searchManual).toHaveBeenLastCalledWith(
    query,
    { agentId: id, serviceIds: ['other'] },
    undefined,
  );
  await connections.put(id, { ...row, status: 'paused' });
  expect(await rpc({ query })).toBe(403);
  expect(searchManual).toHaveBeenCalledTimes(2);
});

it('binds task reads, previews and writes to the active connection without granting vault writes or passwords', async () => {
  const name = 'list_assigned_tasks';
  const update = 'update_task_run';
  const { id, row, rpc } = await connect(name);
  const { tools } = (await rpc()).result;
  expect(tools).toContainEqual(
    expect.objectContaining({ name, annotations: { readOnlyHint: true } }),
  );
  expect(tools).toContainEqual(
    expect.objectContaining({ name: update, annotations: { readOnlyHint: false } }),
  );
  for (const denied of ['save_skill', 'get_login'])
    expect(tools).not.toContainEqual(expect.objectContaining({ name: denied }));

  const run = {
    runId: crypto.randomUUID(),
    revision: 1,
    state: 'queued',
    brief: 'Prepare a checklist',
  };
  jobs.assignedTasks.mockResolvedValueOnce([run]);
  expect((await rpc({ agentId: 'another' })).error.code).toBe(-32602);
  expect(JSON.parse((await rpc({})).result.content[0].text)).toEqual([run]);
  expect(jobs.assignedTasks).toHaveBeenCalledWith(id);

  const change = { runId: run.runId, revision: 1, action: 'claim', note: 'Ready' };
  for (const invalid of [
    { agentId: 'another' },
    { revision: 0 },
    { action: 'approve' },
    { note: ' ' },
    { note: 'person@example.com' },
  ])
    expect((await rpc({ ...change, ...invalid }, update)).error.code).toBe(-32602);
  expect(jobs.updateAssignedTask).not.toHaveBeenCalled();

  jobs.updateAssignedTask
    .mockResolvedValueOnce(2)
    .mockResolvedValueOnce(2)
    .mockResolvedValueOnce(null);
  for (const dryRun of [true, false]) {
    const args = dryRun ? { ...change, dryRun } : change;
    expect(JSON.parse((await rpc(args, update)).result.content[0].text)).toEqual({
      revision: 2,
      dryRun,
    });
    expect(jobs.updateAssignedTask).toHaveBeenLastCalledWith(id, { ...change, dryRun });
  }
  expect((await rpc(change, update)).result.isError).toBe(true);
  await connections.put(id, { ...row, status: 'paused' });
  expect(await rpc(change, update)).toBe(403);
  expect(jobs.updateAssignedTask).toHaveBeenCalledTimes(3);
});
