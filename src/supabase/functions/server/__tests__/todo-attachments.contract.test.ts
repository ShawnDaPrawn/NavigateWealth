// @vitest-environment node
/** Todo date queries and card attachments, with a mock database and storage. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super_admin', 'super-admin'],
    'denied',
  ),
}));
const { permission, rpc, bucket } = vi.hoisted(() => ({
  permission: vi.fn(),
  rpc: vi.fn(),
  bucket: { upload: vi.fn(), remove: vi.fn(), createSignedUrl: vi.fn() },
}));
vi.mock('../repositories/personnel-permissions-repository.ts', () => ({
  permissionRecords: { get: permission, listAll: async () => [await permission('staff')] },
}));
vi.mock('../supabase-sdk.ts', async () => {
  const client = (await (await import('./helpers/task-reader.ts')).taskClient()).createClient();
  return {
    createClient: () => ({
      from: client.from.bind(client),
      rpc,
      storage: {
        listBuckets: async () => ({ data: [{ name: 'make-91ed8379-todo-attachments' }] }),
        from: () => bucket,
      },
    }),
  };
});

import todo from '../todo-routes.ts';

const headers = { Authorization: 'Bearer test', 'x-test-user': 'staff' };
const url = '/attachments/task-1';
const grant = (capabilities: string[]) =>
  permission.mockResolvedValue({
    personnelId: 'staff',
    modules: { tasks: { access: true, capabilities } },
  });
const upload = () => {
  const body = new FormData();
  body.append('file', new File(['hello'], 'My form.pdf', { type: 'application/pdf' }));
  return todo.request(url, { method: 'POST', headers, body });
};
const remove = () => todo.request(url + '/f1', { method: 'DELETE', headers });

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  grant(['view', 'edit']);
  kvStore.set('personnel:profile:staff', {
    id: 'staff',
    firstName: 'Alex',
    lastName: 'Jones',
    status: 'active',
  });
  rpc.mockResolvedValue({ data: null });
  bucket.upload.mockResolvedValue({ error: null });
  bucket.remove.mockResolvedValue({ error: null });
  bucket.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://example.test/open' } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('adds a file in the name of the person signed in, in one step', async () => {
  const res = await upload();
  expect(res.status).toBe(200);
  const { attachment } = await res.json();
  expect(attachment).toMatchObject({
    name: 'My form.pdf',
    size: 5,
    uploadedBy: 'Alex Jones',
    url: 'https://example.test/open',
  });
  const { url: _link, ...kept } = attachment;
  expect(rpc).toHaveBeenCalledWith('add_task_file', { p_task: 'task-1', p_file: kept });
  expect(attachment.path).toMatch(/^task-1\/\d+-My_form\.pdf$/);
});

it('does not list a file that could not be stored', async () => {
  bucket.upload.mockResolvedValue({ error: { message: 'down' } });
  expect((await upload()).status).toBe(500);
  expect(rpc).not.toHaveBeenCalled();
});

it('lists the files with a fresh link', async () => {
  kvStore.set('task_attachments:task-1', [
    { id: 'f1', name: 'A', path: 'p', url: 'https://example.test/old' },
  ]);
  const { attachments } = await (await todo.request(url, { headers })).json();
  expect(attachments).toEqual([
    { id: 'f1', name: 'A', path: 'p', url: 'https://example.test/open' },
  ]);
});

it('deletes a file from the card and from storage', async () => {
  rpc.mockResolvedValue({ data: { id: 'f1', path: 'task-1/1-a.pdf' } });
  expect((await remove()).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('remove_task_file', { p_task: 'task-1', p_file: 'f1' });
  expect(bucket.remove).toHaveBeenCalledWith(['task-1/1-a.pdf']);
});

it('says when the file is gone already, and needs permission to edit', async () => {
  expect((await remove()).status).toBe(404);
  grant(['view']);
  rpc.mockClear();
  expect((await remove()).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
  expect(bucket.remove).not.toHaveBeenCalled();
});

it('limits the status endpoint to staff', async () => {
  expect((await todo.request('/')).status).toBe(401);
  expect(
    (await todo.request('/', { headers: { ...headers, 'x-test-role': 'client' } })).status,
  ).toBe(403);
  expect(await (await todo.request('/', { headers })).json()).toEqual({
    service: 'todo',
    status: 'active',
  });
});

it.each(['', '2026/02/03', '2026-13-05'])(
  'rejects missing or invalid task dates (%s)',
  async (date) => {
    const response = await todo.request('/by-date' + (date ? '?date=' + date : ''), { headers });
    expect(response.status).toBe(400);
  },
);

it('omits completed items from due-today but keeps them in a dated query for wrapped records', async () => {
  // Retain the legacy wrapper and field spelling alongside flat board rows.
  vi.setSystemTime(new Date('2026-02-03T00:00:00Z'));
  const due = { id: 'today', dueDate: '2026-02-03', status: 'in_progress' };
  const completed = { ...due, id: 'done', status: 'completed' };
  kvStore.set('task:today', { value: due });
  kvStore.set('task:done', { value: completed });
  kvStore.set('task:later', { value: { ...due, id: 'later', dueDate: '2026-02-04' } });
  kvStore.set('task:unscheduled', { value: { id: 'draft' } });
  kvStore.set('task:empty', { value: null });
  expect(await (await todo.request('/due-today', { headers })).json()).toEqual([due]);
  const response = await todo.request('/by-date?date=2026-02-03', { headers });
  expect(await response.json()).toEqual([completed, due]); // In board key order.
});

it.each([
  [null, 'No file uploaded'],
  [new File([], 'empty.pdf'), 'Attachment file is empty'],
  [new File(['x'], 'invalid.sh', { type: 'application/x-sh' }), 'not allowed'],
] as const)(
  'refuses invalid uploads before storage or metadata writes (%s)',
  async (file, error) => {
    const body = new FormData();
    if (file) body.append('file', file);
    const result = await todo.request(url, { method: 'POST', headers, body });
    expect(result.status).toBe(400);
    expect((await result.json()).error).toContain(error);
    expect(bucket.upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  },
);

it('retains existing links when signing fails and skips files with no storage path', async () => {
  const files = [
    { id: 'a', path: 'stored', url: 'https://example.test/old' },
    { id: 'b', name: 'Legacy' },
  ];
  kvStore.set('task_attachments:task-1', files);
  bucket.createSignedUrl.mockResolvedValueOnce({ data: null });
  expect(await (await todo.request(url, { headers })).json()).toEqual({ attachments: files });
  expect(bucket.createSignedUrl).toHaveBeenCalledExactlyOnceWith('stored', 86400);
});

it('keeps removal successful when only storage cleanup fails', async () => {
  rpc.mockResolvedValueOnce({ data: { id: 'f1', path: 'stored' } });
  bucket.remove.mockResolvedValueOnce({ error: { message: 'Offline' } });
  expect(await (await remove()).json()).toEqual({ success: true });
  expect(bucket.remove).toHaveBeenCalledWith(['stored']);
});

for (const path of ['/due-today', '/by-date?date=2026-02-03']) {
  it('requires task view permission at ' + path, async () => {
    permission.mockResolvedValue({ modules: { tasks: { access: false } } });
    expect((await todo.request(path, { headers })).status).toBe(403);
  });
  it('returns a task board record on its due date at ' + path, async () => {
    const task = {
      id: 'flat',
      title: 'Client review',
      status: 'in_progress',
      due_date: '2026-02-03',
    };
    kvStore.set('task:flat', task);
    kvStore.set('task:archived', { ...task, id: 'archived', status: 'archived' });
    kvStore.set('task:template', { ...task, id: 'template', isTemplate: true });
    vi.setSystemTime(new Date('2026-02-03T00:00:00Z'));
    const response = await todo.request(path, { headers });
    expect(await response.json()).toEqual([task]);
  });
}
