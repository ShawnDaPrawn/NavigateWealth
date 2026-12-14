/** Use the real routers, validation and repositories with a disposable store. */
import type { Context, Next } from 'npm:hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../repositories/personnel-permissions-repository.ts', () => ({
  permissionRecords: { get: async () => ({ modules: { tasks: { access: true } } }) },
}));

vi.mock('../auth-mw.ts', () => ({
  requireAdmin: async (c: Context, next: Next) => {
    const token = c.req.header('Authorization');
    if (!token) return c.json({ error: 'Unauthorized' }, 401);
    if (token !== 'Bearer admin') return c.json({ error: 'Forbidden' }, 403);
    await next();
  },
}));

import * as store from '../kv_store.tsx';
import comments from '../task-comments-routes.ts';
import checklists from '../tasks-checklist-routes.ts';
import tasks from '../tasks-routes.ts';

const admin = { Authorization: 'Bearer admin', 'Content-Type': 'application/json' };
const post = (body: unknown) => ({ method: 'POST', headers: admin, body: JSON.stringify(body) });
const getComments = () => comments.request('/a', { headers: admin });
const removeComment = (id: string) =>
  comments.request('/a/' + id, { method: 'DELETE', headers: admin });

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

describe('task comments', () => {
  it.each([
    ['GET', '/a'],
    ['POST', '/a'],
    ['DELETE', '/a/c'],
  ])('gates %s before touching storage', async (method, path) => {
    expect((await comments.request(path, { method })).status).toBe(401);
    const headers = { Authorization: 'Bearer client' };
    expect((await comments.request(path, { method, headers })).status).toBe(403);
    expect(store.get).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
  });

  it('reads a missing list as empty and orders by creation date without rewriting storage', async () => {
    expect(await (await getComments()).json()).toEqual({ success: true, comments: [] });
    const first = { id: 'old', text: 'Earlier', createdAt: '2026-01-01T09:00:00+02:00' };
    const last = { id: 'new', text: 'Later', createdAt: '2026-01-01T08:00:00Z' };
    kvStore.set('task_comments:a', [first, last]);
    expect(await (await getComments()).json()).toEqual({ success: true, comments: [last, first] });
    expect(store.set).not.toHaveBeenCalled();
    expect(kvStore.get('task_comments:a')).toEqual([first, last]);
  });

  it('appends, reloads and removes only the specified comment on the specified task', async () => {
    const old = { id: 'c', text: 'Existing', createdAt: '2020-01-01', legacy: 'keep' };
    kvStore.set('task_comments:a', [old]);
    kvStore.set('task_comments:b', [old]);
    const input = {
      text: 'Review draft',
      authorId: 'staff',
      authorName: 'Test',
      authorInitials: 'T',
    };
    const response = await comments.request(
      '/a',
      post({ comment: { ...input, id: 'fake', taskId: 'b' } }),
    );
    expect(response.status).toBe(200);
    const { comment, success } = await response.json();
    expect(success).toBe(true);
    expect(comment).toEqual({
      ...input,
      taskId: 'a',
      id: expect.any(String),
      createdAt: expect.any(String),
    });
    expect(comment.id).not.toBe('fake');
    expect(Number.isFinite(Date.parse(comment.createdAt))).toBe(true);
    expect(kvStore.get('task_comments:a')).toEqual([old, comment]);
    expect((await (await getComments()).json()).comments).toEqual([comment, old]);
    expect(await (await removeComment('c')).json()).toEqual({ success: true });
    expect((await removeComment('c')).status).toBe(200);
    expect(kvStore.get('task_comments:a')).toEqual([comment]);
    expect(kvStore.get('task_comments:b')).toEqual([old]);
  });

  it('rejects empty and oversized text before a read or a write', async () => {
    for (const text of ['', 'x'.repeat(5001)]) {
      expect((await comments.request('/a', post({ comment: { text } }))).status).toBe(400);
    }
    expect(store.get).not.toHaveBeenCalled();
    expect(store.set).not.toHaveBeenCalled();
  });

  it('returns safe errors on failed reads and never replaces an unread list', async () => {
    for (const [request, error] of [
      [getComments, 'Failed to fetch comments'],
      [
        () => comments.request('/a', post({ comment: { text: 'Sample' } })),
        'Failed to add comment',
      ],
      [() => removeComment('c'), 'Failed to delete comment'],
    ] as const) {
      vi.mocked(store.get).mockRejectedValueOnce(new Error('private failure'));
      const result = await request();
      expect(result.status).toBe(500);
      expect(await result.json()).toEqual({ success: false, error });
    }
    expect(store.set).not.toHaveBeenCalled();
  });

  it('preserves the existing list when either write fails', async () => {
    const saved = [{ id: 'c', text: 'Saved' }];
    kvStore.set('task_comments:a', saved);
    vi.mocked(store.set)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));
    const added = await comments.request('/a', post({ comment: { text: 'Sample' } }));
    const removed = await removeComment('c');
    expect([added.status, removed.status]).toEqual([500, 500]);
    expect(await added.json()).toEqual({ success: false, error: 'Failed to add comment' });
    expect(await removed.json()).toEqual({ success: false, error: 'Failed to delete comment' });
    expect(kvStore.get('task_comments:a')).toEqual(saved);
  });
});

describe('task checklists', () => {
  const load = () => checklists.request('/a', { headers: admin });
  const save = (checklist: unknown) => checklists.request('/a', post({ checklist }));
  const first = { id: 'one', text: 'Verify', completed: true, legacyField: 12 };
  const second = { id: 'two', text: 'Review', completed: false };

  it.each(['GET', 'POST'])(
    'requires admin access for %s before storage or parsing',
    async (method) => {
      expect((await checklists.request('/a', { method })).status).toBe(401);
      const headers = { Authorization: 'Bearer client' };
      expect((await checklists.request('/a', { method, headers })).status).toBe(403);
      expect(store.get).not.toHaveBeenCalled();
      expect(store.set).not.toHaveBeenCalled();
    },
  );

  it('keeps extra fields and order through a toggle, reorder, reload and clear', async () => {
    kvStore.set('task_checklist:b', [first]);
    expect(await (await load()).json()).toEqual({ success: true, checklist: [] });
    const initial = await save([first, { id: second.id, text: second.text }]);
    expect(await initial.json()).toEqual({ success: true, checklist: [first, second] });
    const changed = [second, { ...first, completed: false }];
    expect((await save(changed)).status).toBe(200);
    expect(kvStore.get('task_checklist:a')).toEqual(changed);
    expect(await (await load()).json()).toEqual({ success: true, checklist: changed });
    expect((await save([])).status).toBe(200);
    expect(kvStore.get('task_checklist:a')).toEqual([]);
    expect(kvStore.get('task_checklist:b')).toEqual([first]);
  });

  it('accepts 100 entries of 500 characters and leaves them intact on invalid updates', async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({
      ...second,
      id: String(i),
      text: 'x'.repeat(500),
    }));
    expect((await save(full)).status).toBe(200);
    for (const invalid of [
      [...full, first],
      null,
      [{ ...first, id: '' }],
      [{ ...first, text: '' }],
      [{ ...first, text: 'x'.repeat(501) }],
      [{ ...second, completed: 'yes' }],
    ]) {
      expect((await save(invalid)).status).toBe(400);
    }
    expect(store.set).toHaveBeenCalledTimes(1);
    expect(kvStore.get('task_checklist:a')).toEqual(full);
  });

  it('distinguishes unavailable storage from empty data and reports failed replacements', async () => {
    kvStore.set('task_checklist:a', [first]);
    vi.mocked(store.get).mockRejectedValueOnce(new Error('private failure'));
    const unavailable = await load();
    expect(unavailable.status).toBe(500);
    expect(await unavailable.json()).toEqual({
      success: false,
      error: 'Failed to fetch checklist',
    });
    vi.mocked(store.set).mockRejectedValueOnce(new Error('private failure'));
    const failed = await save([second]);
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ success: false, error: 'Failed to save checklist' });
    expect((await (await load()).json()).checklist).toEqual([first]);
  });
});

describe('task deletion', () => {
  it('keeps related records if deleting the task fails', async () => {
    vi.mocked(store.mdelUnlessFieldEquals).mockRejectedValueOnce(new Error('offline'));
    const res = await tasks.request('/a', { method: 'DELETE', headers: admin });
    expect(res.status).toBe(500);
    expect(store.del).not.toHaveBeenCalled();
  });

  it.each(['task_checklist:a', 'task_comments:a'])(
    'deletes the task and attempts both cleanups even when %s fails',
    async (failedKey) => {
      const keys = ['task:a', 'task_checklist:a', 'task_comments:a'];
      kvStore.set('task:a', { id: 'a', status: 'new' });
      for (const key of keys.slice(1)) {
        kvStore.set(key, []);
        vi.mocked(store.del).mockImplementationOnce(async (name) => {
          if (name === failedKey) throw new Error('offline');
          kvStore.delete(name);
        });
      }
      const res = await tasks.request('/a', { method: 'DELETE', headers: admin });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true });
      expect([...kvStore.keys()]).toEqual([failedKey]);
      expect(store.del).toHaveBeenCalledTimes(2);
    },
  );
});
