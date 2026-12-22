// @vitest-environment node
/** Staff adding, opening and deleting a card's files, with a mock database and storage. */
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
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    rpc,
    storage: {
      listBuckets: async () => ({ data: [{ name: 'make-91ed8379-todo-attachments' }] }),
      from: () => bucket,
    },
  }),
}));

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
afterEach(() => vi.unstubAllGlobals());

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
