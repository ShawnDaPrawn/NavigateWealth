// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createManualApp } from '../app';
import { searchManual } from '../../server/repositories/operating-manual';

const { rpc, single, insert, getMany } = vi.hoisted(() => ({
  rpc: vi.fn(),
  single: vi.fn(),
  insert: vi.fn(),
  getMany: vi.fn(),
}));
vi.mock('../../server/auth-mw.ts', async () => {
  const { makeRoleGate } = await import('../../server/__tests__/helpers/contract-harness.ts');
  return {
    requireAdmin: makeRoleGate(['admin', 'super_admin'], 'denied'),
    requireSuperAdmin: makeRoleGate(['super_admin'], 'denied'),
  };
});
vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(),
  readErrorBody: vi.fn(),
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({ rpc, from: () => ({ insert }) }),
}));
vi.mock('../../server/repositories/vault-store.ts', () => ({
  services: {
    list: async () => ({ items: [{ id: 'ag', name: 'Provider', description: 'private' }] }),
  },
  connections: { getMany, list: async () => ({ items: [agent] }) },
}));
vi.mock('../../server/vault-skills.ts', () => ({
  ensureNavigateWealth: vi.fn(),
  serviceExists: async (id: string) => id === 'ag',
}));

const agent = {
  id: crypto.randomUUID(),
  name: 'Test',
  status: 'active',
  serviceIds: ['ag'],
  expiresAt: '2099-01-01',
  secretHash: 'private',
};
const skill = {
  title: 'Lookup',
  category: 'Investments',
  whenToUse: 'Before a review',
  requirements: '',
  steps: ['Verify'],
  stopWhen: 'Unclear',
  completion: 'Evidence',
  agentIds: [agent.id],
  serviceId: 'ag',
  vasco: true,
};
const published = {
  ...skill,
  id: crypto.randomUUID(),
  state: 'published',
  version: 1,
  publishedVersion: 1,
};
const input = { id: null, version: 0, state: 'published', skill };
const path = '/operating-manual/skills';
function request(role: string, data?: unknown, suffix = '') {
  const headers = role
    ? { Authorization: 'Bearer test', 'x-test-role': role, 'x-test-user': 'actor' }
    : undefined;
  return createManualApp().request(path + suffix, {
    headers,
    method: data ? 'POST' : 'GET',
    body: JSON.stringify(data),
  });
}
beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  vi.clearAllMocks();
  rpc.mockResolvedValue({ data: [published] });
  single.mockResolvedValue({ data: { created_at: 'now' } });
  insert.mockReturnValue({ select: () => ({ single }) });
  getMany.mockResolvedValue([agent]);
});
describe('Operating manual', () => {
  it('guards reads, publishing and the vault directory', async () => {
    expect((await request('')).status).toBe(401);
    expect((await request('client')).status).toBe(403);
    expect((await request('admin', input)).status).toBe(403);
    expect((await request('admin', undefined, '/options')).status).toBe(403);
    expect(await (await request('super_admin', undefined, '/options')).text()).not.toContain(
      'private',
    );
    expect(insert).not.toHaveBeenCalled();
  });
  it('sets audience on the server and withholds assignments from staff and assistants', async () => {
    const page = await request('admin', undefined, '?q=fund&offset=20');
    expect(page.headers.get('cache-control')).toContain('no-store');
    expect(await page.json()).toMatchObject({
      canManage: false,
      items: [{ agentIds: [], serviceId: null }],
    });
    expect(rpc).toHaveBeenCalledWith(
      'operating_manual_search',
      expect.objectContaining({ p_audience: 'staff', p_query: 'fund', p_offset: 20 }),
    );
    const entries = await searchManual('fund', { agentId: agent.id, serviceIds: ['ag'] }, 'ag');
    expect(entries[0]).not.toHaveProperty('agentIds');
    expect(rpc).toHaveBeenLastCalledWith(
      'operating_manual_search',
      expect.objectContaining({ p_agent: agent.id, p_services: ['ag'], p_service: 'ag' }),
    );
  });
  it('attributes a new approved revision to the authenticated publisher', async () => {
    expect(await (await request('super_admin', input)).json()).toMatchObject({
      version: 1,
      publishedVersion: 1,
      state: 'published',
    });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ author_id: 'actor', skill }));
  });
  it('keeps the publication during edits, suspends it, and rejects stale or simultaneous writes', async () => {
    const next = { ...input, id: published.id, version: 1, state: 'draft' };
    expect(await (await request('super_admin', next)).json()).toMatchObject({
      version: 2,
      publishedVersion: 1,
    });
    expect(
      await (await request('super_admin', { ...next, state: 'suspended' })).json(),
    ).toMatchObject({ publishedVersion: null });
    expect((await request('super_admin', { ...next, version: 7 })).status).toBe(409);
    single.mockResolvedValueOnce({ error: { code: '23505' } });
    expect((await request('super_admin', next)).status).toBe(409);
  });
  it('refuses missing steps, credentials, private data and agents outside their scope', async () => {
    for (const update of [
      { steps: [] },
      { requirements: 'password: example' },
      { title: 'test@example.org' },
      { steps: ['1234567890123'] },
      { serviceId: 'missing' },
    ]) {
      expect(
        (await request('super_admin', { ...input, skill: { ...skill, ...update } })).status,
      ).toBe(400);
    }
    getMany.mockResolvedValueOnce([{ ...agent, serviceIds: [] }]);
    expect((await request('super_admin', input)).status).toBe(400);
    getMany.mockResolvedValueOnce([{ ...agent, status: 'paused' }]);
    expect((await request('super_admin', input)).status).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });
});
