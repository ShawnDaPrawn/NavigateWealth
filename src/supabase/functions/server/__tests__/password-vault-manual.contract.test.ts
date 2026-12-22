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
