// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TEST_USER, kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin'],
    'ADMIN_REQUIRED',
  ),
}));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));

const { rpc, directory } = vi.hoisted(() => ({ rpc: vi.fn(), directory: vi.fn() }));
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({ rpc }) }));
vi.mock('../task-directory.ts', () => ({ getTaskDirectory: directory }));

const app = (await import('../notes-routes.ts')).default;
const headers = { Authorization: 'Bearer test', 'Content-Type': 'application/json' };
const original = {
  id: 'n1',
  personnelId: DEFAULT_TEST_USER,
  content: 'Original',
  summary: 'Previous summary',
  updatedAt: '2026-11-01T00:00:00Z',
};
const summarise = () => app.request('/n1/summarise', { method: 'POST', headers });
const fetchMock = vi.fn();

beforeEach(() => {
  kvStore.clear();
  kvStore.set('note:n1', { ...original });
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  vi.stubGlobal('fetch', fetchMock.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

describe('saving adviser notes', () => {
  it('clears a stale summary when the body changes but keeps it on a metadata edit', async () => {
    for (const [update, summary] of [
      [{ color: 'blue' }, original.summary],
      [{ content: 'New' }, null],
    ] as const) {
      const res = await app.request('/n1', {
        method: 'PUT',
        headers,
        body: JSON.stringify(update),
      });
      expect(res.status).toBe(200);
      expect(kvStore.get('note:n1')).toMatchObject({ ...update, summary });
    }
  });

  describe('open in two places at once', () => {
    const save = async (body: Record<string, unknown>) => {
      const res = await app.request('/n1', { method: 'PUT', headers, body: JSON.stringify(body) });
      return { status: res.status, ...(await res.json()) };
    };
    const text = () => (kvStore.get('note:n1') as typeof original).content;
    // Both opened the note before either of them typed.
    const mine = { editedAt: original.updatedAt, editorId: 'mine' };
    const theirs = { editedAt: original.updatedAt, editorId: 'theirs' };

    it('refuses to save over text the person has not seen', async () => {
      expect((await save({ content: 'Theirs', opened: theirs })).status).toBe(200);
      const refused = await save({ content: 'Mine', opened: mine });
      expect(refused.status).toBe(409);
      expect(refused.error).toContain('Copy your text');
      expect(text()).toBe('Theirs');
      expect((await save({ content: 'Theirs, longer', opened: theirs })).status).toBe(200);
      expect(text()).toBe('Theirs, longer');
    });

    it('lets one editor save again, also when it never heard that a save arrived', async () => {
      for (const content of ['One', 'One two', 'One two']) {
        expect((await save({ content, opened: mine })).status).toBe(200);
      }
      expect(text()).toBe('One two');
    });

    it('is not stopped by a pin or a summary made meanwhile', async () => {
      fetchMock.mockResolvedValue(Response.json({ choices: [{ message: { content: 'Short' } }] }));
      expect((await save({ isPinned: true })).status).toBe(200);
      expect((await summarise()).status).toBe(200);
      expect((await save({ content: 'Mine', opened: mine })).status).toBe(200);
      expect(kvStore.get('note:n1')).toMatchObject({ content: 'Mine', isPinned: true });
    });
  });

  it('does not recreate a note deleted after a save read it', async () => {
    vi.spyOn(kvStore, 'get').mockImplementationOnce(() => {
      kvStore.delete('note:n1');
      return original;
    });
    const res = await app.request('/n1', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ content: 'Late save', clientId: 'new' }),
    });
    expect(res.status).toBe(409);
    expect(kvStore.size).toBe(0);
  });

  it('persists a summary against the version that was read', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ choices: [{ message: { content: 'Current summary' } }] }),
    );
    expect((await summarise()).status).toBe(200);
    expect(kvStore.get('note:n1')).toMatchObject({
      summary: 'Current summary',
      content: 'Original',
    });
  });

  it.each(['edited', 'deleted'])(
    'does not overwrite a note %s during summarisation',
    async (change) => {
      const latest =
        change === 'edited'
          ? { ...original, content: 'Later', updatedAt: '2026-11-02T00:00:00Z' }
          : undefined;
      fetchMock.mockImplementation(async () => {
        if (latest) kvStore.set('note:n1', latest);
        else kvStore.delete('note:n1');
        return Response.json({ choices: [{ message: { content: 'Too late' } }] });
      });
      expect((await summarise()).status).toBe(409);
      expect(kvStore.get('note:n1')).toEqual(latest);
    },
  );
});

describe('making a task from a note', () => {
  const clientId = 'aaaabbbb-cccc-4ddd-aeee-ffffffff0011';
  const note = {
    id: 'n2',
    title: 'Call about the RA',
    content: 'Raw',
    summary: 'Summary',
    personnelId: 'author',
    clientId,
    tags: ['ra'],
    updatedAt: '2026-11-01T00:00:00Z',
  };
  const convert = (as = 'editor') =>
    app.request('/n2/convert-to-task', {
      method: 'POST',
      headers: { ...headers, 'x-test-user': as },
    });
  const madeTask = () =>
    [...kvStore.entries()].find(([key]) => key.startsWith('task:'))?.[1] as
      Record<string, unknown> | undefined;

  beforeEach(() => {
    rpc.mockReset().mockResolvedValue({ data: true, error: null });
    directory.mockReset().mockResolvedValue({
      selfId: 'editor',
      people: [{ id: 'editor', name: 'Alex Brown', initials: 'AB' }],
    });
    kvStore.set('note:n2', { ...note });
    for (const colleague of ['editor', 'outsider']) {
      const modules = { tasks: { access: true }, clients: { access: true } };
      kvStore.set(`permissions:${colleague}`, { modules });
    }
  });

  it('gives the task to the person who made it and links the note’s client', async () => {
    const res = await convert();
    expect(res.status).toBe(200);
    const { taskId } = await res.json();
    const task = madeTask()!;
    expect(task).toMatchObject({
      id: taskId,
      description: 'Summary',
      tags: ['ra', 'from-note'],
      category: 'client',
      created_by: 'editor',
      assignee_id: 'editor',
      assigned_by: 'editor',
      assignee_initials: 'AB',
      source: { kind: 'note', ref: 'n2' },
    });
    expect(rpc).toHaveBeenCalledWith('set_task_client', {
      p_task: taskId,
      p_created: task.created_at,
      p_actor: 'editor',
      p_client: clientId,
      p_expected: null,
    });
    expect(kvStore.get('note:n2')).toMatchObject({ convertedToTaskId: taskId });
  });

  it('leaves a note with no client unlinked, and a person who cannot hold tasks unassigned', async () => {
    kvStore.set('note:n2', { ...note, clientId: null, personnelId: 'outsider' });
    expect((await convert('outsider')).status).toBe(200);
    expect(madeTask()).toMatchObject({
      category: 'internal',
      created_by: 'outsider',
      assignee_id: null,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('makes none for somebody who may not make a task in To-Do', async () => {
    const modules = { tasks: { access: true, capabilities: ['edit'] }, clients: { access: true } };
    kvStore.set('permissions:editor', { modules });
    expect((await convert()).status).toBe(403);
    expect(madeTask()).toBeUndefined();
    expect(kvStore.get('note:n2')).toEqual(note);
  });

  it('still makes the task when the client cannot be linked', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'unavailable' } });
    const res = await convert();
    expect(res.status).toBe(200);
    expect(madeTask()).toMatchObject({ source: { kind: 'note', ref: 'n2' } });
    expect(kvStore.get('note:n2')).toMatchObject({ convertedToTaskId: (await res.json()).taskId });
  });
});
