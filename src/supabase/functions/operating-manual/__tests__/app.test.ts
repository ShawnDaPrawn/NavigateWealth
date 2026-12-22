// @vitest-environment node
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { createManualApp } from '../app';
import { searchManual } from '../../server/repositories/operating-manual';

const { charge, draft } = vi.hoisted(() => ({ charge: vi.fn(), draft: vi.fn() }));
vi.mock('../../server/ai-usage-limit.ts', () => ({ chargeAiUsage: charge }));
vi.mock('../draft.ts', () => ({ createDraft: draft }));
const permission = vi.hoisted(() => vi.fn());
vi.mock('../../server/repositories/personnel-permissions-repository.ts', () => ({
  permissionRecords: { get: permission },
}));

vi.mock('../../server/task-directory.ts', () => ({
  getTaskDirectory: async () => ({ people: [{ id: 'staff-id', name: 'Example Person' }] }),
}));

const { rpc, single, insert, getMany, revisions } = vi.hoisted(() => ({
  rpc: vi.fn(),
  single: vi.fn(),
  insert: vi.fn(),
  getMany: vi.fn(),
  revisions: vi.fn(),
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
  createClient: () => ({
    rpc,
    from: () => ({
      insert,
      // select(columns).in('id', ids).eq('state', 'published')
      select: (columns: string) => ({
        in: (_: string, ids: string[]) => ({
          eq: (__: string, state: string) => revisions(columns, ids, state),
        }),
      }),
    }),
  }),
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
  it('lists every procedure for the Agent Hub, to super admins only, 20 at a time', async () => {
    const library = (role: string) =>
      createManualApp().request('/operating-manual/library', {
        headers: { Authorization: 'Bearer test', 'x-test-role': role, 'x-test-user': 'actor' },
      });
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...published, id: 'p' + i, title: 'T' + i }));
    expect((await library('admin')).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();

    rpc.mockResolvedValueOnce({ data: rows(21) }).mockResolvedValueOnce({ data: rows(3) });
    const res = await library('super_admin');
    expect(res.headers.get('cache-control')).toContain('no-store');
    const body = await res.json();
    expect(body.more).toBe(false);
    expect(body.items).toHaveLength(23);
    expect(body.items[0]).toMatchObject({ agentIds: [agent.id], serviceId: 'ag', vasco: true });
    expect(rpc.mock.calls.map(([, args]) => [args.p_audience, args.p_offset])).toEqual([
      ['editor', 0],
      ['editor', 20],
    ]);
  });
  it('searches the Agent Hub list on the server, so words reach past the 500', async () => {
    const res = await createManualApp().request('/operating-manual/library?q=%20fund%20', {
      headers: { Authorization: 'Bearer test', 'x-test-role': 'super_admin', 'x-test-user': 'a' },
    });
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      'operating_manual_search',
      expect.objectContaining({ p_audience: 'editor', p_query: 'fund', p_offset: 0 }),
    );
    const long = await createManualApp().request('/operating-manual/library?q=' + 'x'.repeat(121), {
      headers: { Authorization: 'Bearer test', 'x-test-role': 'super_admin', 'x-test-user': 'a' },
    });
    expect(long.status).toBe(400);
  });
  it('gives a waiting draft the sharing of its published version, which assistants still read', async () => {
    const waiting = {
      ...published,
      id: crypto.randomUUID(),
      state: 'draft',
      version: 3,
      publishedVersion: 2,
      vasco: false,
      agentIds: [],
    };
    const fresh = { ...published, id: crypto.randomUUID(), state: 'draft', publishedVersion: null };
    rpc.mockResolvedValueOnce({ data: [waiting, fresh, published] });
    revisions.mockResolvedValueOnce({
      data: [
        { id: waiting.id, version: 1, serviceId: null, agentIds: [], vasco: false },
        { id: waiting.id, version: 2, serviceId: 'ag', agentIds: [agent.id], vasco: true },
      ],
    });
    const res = await createManualApp().request('/operating-manual/library', {
      headers: { Authorization: 'Bearer test', 'x-test-role': 'super_admin', 'x-test-user': 'a' },
    });
    const { items } = await res.json();
    expect(items[0]).toMatchObject({
      vasco: false,
      agentIds: [],
      live: { serviceId: 'ag', agentIds: [agent.id], vasco: true },
    });
    expect(items[1]).not.toHaveProperty('live');
    expect(items[2]).not.toHaveProperty('live');
    expect(revisions).toHaveBeenCalledTimes(1);
    expect(revisions).toHaveBeenCalledWith(
      expect.stringContaining('skill->vasco'),
      [waiting.id],
      'published',
    );

    revisions.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    rpc.mockResolvedValueOnce({ data: [waiting] });
    const failed = await createManualApp().request('/operating-manual/library', {
      headers: { Authorization: 'Bearer test', 'x-test-role': 'super_admin', 'x-test-user': 'a' },
    });
    expect(failed.status).toBe(500);
  });
  it('stops the Agent Hub list at 500 procedures and says there are more', async () => {
    rpc.mockResolvedValue({
      data: Array.from({ length: 21 }, (_, i) => ({ ...published, id: 'p' + i })),
    });
    const res = await createManualApp().request('/operating-manual/library', {
      headers: { Authorization: 'Bearer test', 'x-test-role': 'super_admin', 'x-test-user': 'a' },
    });
    const body = await res.json();
    expect(body).toMatchObject({ more: true });
    expect(body.items).toHaveLength(500);
    expect(rpc).toHaveBeenCalledTimes(25);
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
  const workPath = '/tasks/' + taskId + '/start';
  const stamps = { createdAt: change.createdAt, updatedAt: '2026-12-02T10:00:00Z' };
  it('reserves Start for editors and accepts only the task identity and timestamps', async () => {
    expect((await call('client', stamps, workPath)).status).toBe(403);
    permission.mockResolvedValueOnce({
      modules: { tasks: { access: true, capabilities: ['view'] } },
    });
    expect((await call('admin', stamps, workPath)).status).toBe(403);
    expect((await call('admin', stamps, '/tasks/bad/start')).status).toBe(400);
    for (const invalid of [
      { createdAt: stamps.createdAt },
      { ...stamps, createdAt: '' },
      { ...stamps, updatedAt: 'x'.repeat(81) },
      { ...stamps, status: 'completed' },
    ])
      expect((await call('admin', invalid, workPath)).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(['new', 'in_progress'])(
    'returns the actual %s task on Start without dispatching work',
    async (status) => {
      const row = { id: taskId, title: 'Prepare report', status, ...stamps, assigneeId: 'owner' };
      rpc.mockResolvedValueOnce({ data: row });
      const response = await call('admin', stamps, workPath);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(await response.json()).toMatchObject({
        id: taskId,
        title: row.title,
        status,
        created_at: stamps.createdAt,
        updated_at: stamps.updatedAt,
        assignee_id: 'owner',
        tags: [],
      });
      expect(rpc).toHaveBeenCalledExactlyOnceWith('start_task_work_as', {
        p_actor: 'staff-id',
        p_task: taskId,
        p_created: stamps.createdAt,
        p_updated: stamps.updatedAt,
      });
      expect(draft).not.toHaveBeenCalled();
    },
  );
  it('reports a conflicting Start without retrying a changed or closed task', async () => {
    rpc.mockResolvedValueOnce({ data: null });
    expect((await call('super_admin', stamps, workPath)).status).toBe(409);
    expect(rpc).toHaveBeenCalledTimes(1);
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
  const endpoint = '/tasks/' + taskId + '/runs';
  const runId = crypto.randomUUID();
  const start = {
    action: 'start',
    linkId: crypto.randomUUID(),
    updatedAt: 'v1',
    brief: 'Prepare a worksheet.',
    autoComplete: false,
  };
  it('allows task readers to see updates but reserves assignment and approval for super admins', async () => {
    expect((await call('client', undefined, endpoint)).status).toBe(403);
    expect((await call('admin', start, endpoint)).status).toBe(403);
    expect((await call('admin', { action: 'approve', runId, revision: 3 }, endpoint)).status).toBe(
      403,
    );
    for (const extra of [{ actor: 'fake' }, { brief: 'OTP: 123456' }, { agentId: agent.id }]) {
      expect((await call('super_admin', { ...start, ...extra }, endpoint)).status).toBe(400);
    }
    expect(rpc).not.toHaveBeenCalled();
    await call('admin', undefined, endpoint);
    expect(rpc).toHaveBeenCalledWith('task_agent_view', { p_task: taskId, p_manage: false });
  });
  it('charges the staff account before a Vasco assignment and never runs a rejected job', async () => {
    charge.mockResolvedValueOnce(new Response('', { status: 429 }));
    expect((await call('super_admin', start, endpoint)).status).toBe(429);
    expect(charge).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'staff-id' }),
    );
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null });
    expect((await call('super_admin', start, endpoint)).status).toBe(409);
    expect(rpc).toHaveBeenCalledWith(
      'start_task_agent',
      expect.objectContaining({ p_actor: 'staff-id', p_task: taskId, p_agent: null }),
    );
    expect(draft).not.toHaveBeenCalled();
  });
  it.each(['submitted', 'cancelled', 'failed'])(
    'rechecks the scoped brief and reports only safe worker results (%s)',
    async (mode) => {
      const job = { runId, revision: 2, state: 'working', brief: start.brief, skill: published };
      rpc
        .mockResolvedValueOnce({ data: runId })
        .mockResolvedValueOnce({ data: 2 })
        .mockResolvedValueOnce({ data: mode === 'cancelled' ? [] : [job] });
      if (mode === 'failed') draft.mockRejectedValueOnce(new Error('PRIVATE'));
      if (mode === 'submitted')
        draft.mockResolvedValueOnce({ action: 'submit', note: 'Worksheet' });
      expect((await call('super_admin', start, endpoint)).status).toBe(200);
      expect(rpc).toHaveBeenCalledWith('assigned_task_work', { p_agent: null, p_run: runId });
      if (mode === 'cancelled') expect(draft).not.toHaveBeenCalled();
      else {
        expect(draft).toHaveBeenCalledWith(job, 'staff-id');
        expect(rpc).toHaveBeenCalledWith(
          'advance_task_agent',
          expect.objectContaining({
            p_action: mode === 'failed' ? 'block' : 'submit',
            p_agent: null,
            p_staff: null,
            p_run: runId,
            p_revision: 2,
          }),
        );
        expect(JSON.stringify(rpc.mock.calls)).not.toContain('PRIVATE');
      }
    },
  );
  describe('a card given to a connected agent', () => {
    const card = '/tasks/' + taskId + '/agent';
    const view = { agents: [{ id: agent.id, name: 'Test', open: 0 }], work: null };
    const give = {
      action: 'give',
      createdAt: 'v1',
      agentId: agent.id,
      instructions: ' Download the statement. ',
    };
    it('is given and taken back by anyone who may edit tasks, in their own name', async () => {
      rpc.mockResolvedValueOnce({ data: 'ok' }).mockResolvedValueOnce({ data: view });
      const given = await call('admin', give, card);
      expect(given.status).toBe(200);
      expect(await given.json()).toEqual(view);
      expect(rpc.mock.calls).toEqual([
        [
          'give_task_to_agent',
          {
            p_task: taskId,
            p_created: 'v1',
            p_agent: agent.id,
            p_instructions: 'Download the statement.',
            p_actor: 'staff-id',
          },
        ],
        ['task_agent_card', { p_task: taskId }],
      ]);
      rpc.mockResolvedValueOnce({ data: false });
      expect((await call('admin', { action: 'stop', workId: runId }, card)).status).toBe(409);
      expect(rpc).toHaveBeenLastCalledWith('stop_agent_task', {
        p_task: taskId,
        p_work: runId,
        p_actor: 'staff-id',
      });
    });
    it('is answered by name, once, and never with a password', async () => {
      const askedAt = '2026-12-22T09:30:00.123456+00:00';
      const reply = { action: 'answer', workId: runId, askedAt, answer: ' The first one. ' };
      rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: view });
      expect((await call('admin', reply, card)).status).toBe(200);
      expect(rpc.mock.calls[0]).toEqual([
        'answer_agent_task',
        {
          p_task: taskId,
          p_work: runId,
          p_asked: askedAt,
          p_answer: 'The first one.',
          p_actor: 'staff-id',
          p_name: 'Example Person',
        },
      ]);
      rpc.mockResolvedValueOnce({ data: false });
      expect((await call('admin', reply, card)).status).toBe(409);
      rpc.mockClear();
      expect((await call('admin', { ...reply, answer: 'PIN: 4821' }, card)).status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
    });
    it('is read-only without edit rights, and closed to clients', async () => {
      permission.mockResolvedValue({
        modules: { tasks: { access: true, capabilities: ['view'] } },
      });
      expect((await call('admin', give, card)).status).toBe(403);
      expect((await call('client', undefined, card)).status).toBe(403);
      expect(rpc).not.toHaveBeenCalled();
      rpc.mockResolvedValueOnce({ data: view });
      expect((await call('admin', undefined, card)).status).toBe(200);
    });
    it('refuses a password in the instructions and says why it cannot be given', async () => {
      for (const extra of [{ instructions: 'Password: hunter2' }, { actor: 'someone' }])
        expect((await call('admin', { ...give, ...extra }, card)).status).toBe(400);
      expect(rpc).not.toHaveBeenCalled();
      for (const [status, reason] of [
        ['changed', /changed or closed/],
        ['agent', /cannot take tasks/],
        ['busy', /already has this task/],
      ] as const) {
        rpc.mockResolvedValueOnce({ data: status });
        const refused = await call('admin', give, card);
        expect(refused.status).toBe(409);
        expect(await refused.text()).toMatch(reason);
      }
    });
  });
  it('binds staff approval to both the task and reviewed revision', async () => {
    rpc.mockResolvedValueOnce({ data: null });
    expect(
      (await call('super_admin', { runId, revision: 3, action: 'approve' }, endpoint)).status,
    ).toBe(409);
    expect(rpc).toHaveBeenCalledWith(
      'advance_task_agent',
      expect.objectContaining({
        p_run: runId,
        p_task: taskId,
        p_revision: 3,
        p_staff: 'staff-id',
        p_action: 'approve',
      }),
    );
  });
});
