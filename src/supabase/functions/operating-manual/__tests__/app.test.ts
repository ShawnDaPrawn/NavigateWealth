// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createManualApp } from '../app';
import { searchManual } from '../../server/repositories/operating-manual';

const permission = vi.hoisted(() => vi.fn());
vi.mock('../../server/repositories/personnel-permissions-repository.ts', () => ({
  permissionRecords: { get: permission },
}));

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
  permission.mockResolvedValue({ modules: { tasks: { access: true, capabilities: ['edit'] } } });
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

describe('Saved task procedures', () => {
  const taskId = crypto.randomUUID();
  const change = {
    createdAt: '2026-12-01T12:00:00Z',
    skillId: published.id,
    version: 1,
    expectedId: null,
    createChecklist: true,
  };
  const call = (role: string, input?: unknown, suffix = '/tasks/' + taskId) =>
    createManualApp().request('/operating-manual' + suffix, {
      method: input ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer test', 'x-test-role': role, 'x-test-user': 'staff-id' },
      body: JSON.stringify(input),
    });
  it('uses only published choices even for a publisher with drafts', async () => {
    const response = await call('super_admin', undefined, '/published?q=lookup');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(rpc).toHaveBeenCalledWith(
      'operating_manual_search',
      expect.objectContaining({ p_audience: 'staff', p_query: 'lookup' }),
    );
    expect((await response.json()).items[0].agentIds).toEqual([]);
  });
  it('rejects client access, forged authors, conflicting choices and malformed task ids before storage', async () => {
    expect((await call('client')).status).toBe(403);
    expect((await call('client', change)).status).toBe(403);
    expect((await call('admin', change, '/tasks/bogus')).status).toBe(400);
    for (const extra of [
      { actor: 'forged' },
      { version: 0 },
      { expectedId: crypto.randomUUID() },
      { skillId: null },
    ])
      expect((await call('admin', { ...change, ...extra })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('checks stored To-Do access for direct requests and never lets a viewer write', async () => {
    permission.mockResolvedValue(null);
    expect((await call('admin')).status).toBe(403);
    expect((await call('admin', undefined, '/published')).status).toBe(403);
    expect((await request('admin')).status).toBe(403);
    permission.mockResolvedValue({ modules: { tasks: { access: true, capabilities: ['view'] } } });
    expect((await call('admin', change)).status).toBe(403);
    expect((await call('admin', { ...change, createChecklist: false })).status).toBe(403);
    const unlink = {
      ...change,
      expectedId: crypto.randomUUID(),
      skillId: null,
      version: null,
      createChecklist: false,
    };
    expect((await call('admin', unlink)).status).toBe(403);
    expect(permission).toHaveBeenLastCalledWith('staff-id');
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: { link: null, open: true } });
    expect((await call('admin')).status).toBe(200);
    permission.mockClear();
    rpc
      .mockResolvedValueOnce({ data: 'ok' })
      .mockResolvedValueOnce({ data: { link: null, open: true } });
    expect((await call('super_admin', unlink)).status).toBe(200);
    expect(permission).not.toHaveBeenCalled();
  });
  it('links as the authenticated editor and returns the server view', async () => {
    const link = {
      id: crypto.randomUUID(),
      skillId: published.id,
      version: 1,
      checklistCreated: true,
    };
    rpc.mockResolvedValueOnce({ data: 'ok' }).mockResolvedValueOnce({ data: { link, open: true } });
    expect(await (await call('admin', change)).json()).toEqual({
      link,
      open: true,
      canManage: false,
    });
    expect(rpc).toHaveBeenNthCalledWith(1, 'set_task_skill', {
      p_task: taskId,
      p_created: change.createdAt,
      p_skill: published.id,
      p_version: 1,
      p_checklist: true,
      p_expected: null,
      p_actor: 'staff-id',
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'get_task_skill', { p_task: taskId });
    rpc
      .mockResolvedValueOnce({ data: 'ok' })
      .mockResolvedValueOnce({ data: { link: null, open: true } });
    const unlink = {
      ...change,
      skillId: null,
      version: null,
      expectedId: link.id,
      createChecklist: false,
    };
    expect(await (await call('super_admin', unlink)).json()).toMatchObject({
      link: null,
      canManage: true,
    });
    expect(rpc).toHaveBeenNthCalledWith(
      3,
      'set_task_skill',
      expect.objectContaining({ p_expected: link.id }),
    );
  });
  it('reports missing tasks and explains conflicts without retrying the write', async () => {
    rpc.mockResolvedValueOnce({ data: null });
    expect((await call('admin')).status).toBe(404);
    for (const status of ['occupied', 'withdrawn', 'changed', 'missing']) {
      rpc.mockResolvedValueOnce({ data: status });
      const response = await call('admin', change);
      expect(response.status).toBe(status === 'missing' ? 404 : 409);
      if (status === 'occupied') expect(await response.text()).toMatch(/already has a checklist/);
    }
    expect(rpc).toHaveBeenCalledTimes(5);
  });
});
