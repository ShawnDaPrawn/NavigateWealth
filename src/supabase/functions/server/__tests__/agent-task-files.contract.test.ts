// @vitest-environment node
/**
 * Files on an agent's own card, through the agent-hub function itself. The
 * database decides whose card it is and that an address works once
 * (scripts/ops/check-task-agent-work.sql); here, what may be added, what a
 * file is read as, and that nothing is left in storage for a refused one.
 */
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: vi.fn() } }));
vi.mock('../quality-issues-runtime-server.ts', () => ({
  readErrorBody: vi.fn(),
  scheduleRuntimeServerIssue: vi.fn(),
}));
const cards = vi.hoisted(() => ({
  addAgentFile: vi.fn(),
  openUpload: vi.fn(),
  claimUpload: vi.fn(),
  cardFile: vi.fn(),
}));
vi.mock('../repositories/task-agents.ts', () => cards);
const store = vi.hoisted(() => ({
  storeTaskFile: vi.fn(),
  loadTaskFile: vi.fn(),
  deleteStoredFile: vi.fn(),
}));
vi.mock('../task-files.ts', () => store);

import { createAgentHubApp } from '../../agent-hub/app.ts';
import { connections, events } from '../repositories/vault-store.ts';
import { sha256Hex } from '../sha256.ts';
import { issueConnection } from '../vault-connections.ts';

let hub: ReturnType<typeof createAgentHubApp>;
const taskId = crypto.randomUUID();
const PDF = new TextEncoder().encode('%PDF-1.7 example');
let agentId: string;
let token: string;

async function tool(name: string, args: Record<string, unknown> = {}) {
  const res = await hub.request('/agent-hub/mcp', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { task_id: taskId, ...args } },
    }),
  });
  const { result, error } = await res.json();
  if (error) return { code: error.code };
  const { text } = result.content[0];
  return result.isError ? { refused: text } : JSON.parse(text);
}
/** As curl -T sends it. */
async function send(url: string, body: BodyInit, headers: Record<string, string> = {}) {
  const res = await hub.request(new URL(url).pathname.replace('/functions/v1', ''), {
    method: 'PUT',
    body,
    headers,
  });
  return { status: res.status, ...(await res.json()) };
}
const activity = async () => (await events.list()).items.map((event) => event.action);

beforeEach(async () => {
  kvStore.clear();
  vi.resetAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  hub = createAgentHubApp();
  cards.addAgentFile.mockResolvedValue('ok');
  cards.openUpload.mockResolvedValue('ok');
  store.storeTaskFile.mockImplementation(async (task, { name, type, body }) => ({
    id: 'stored',
    name,
    type,
    size: body.byteLength,
    path: task + '/' + name,
    uploadedAt: 'x',
  }));
  store.deleteStoredFile.mockResolvedValue(undefined);
  const issued = await issueConnection({
    name: 'Claude',
    tool: 'claude',
    serviceIds: null,
    passwords: 'never',
    redirectUri: '',
    expiresInDays: 1,
  });
  token = issued.token!;
  agentId = issued.connection.id;
  const row = (await connections.get(agentId))!;
  await connections.put(agentId, { ...row, lastUsed: new Date().toISOString() });
  cards.claimUpload.mockResolvedValue({
    agent: agentId,
    agentName: 'Claude',
    task: taskId,
    name: 'Statement.pdf',
  });
});

describe('attach_file', () => {
  it('saves text the agent wrote, after a preview that saves nothing', async () => {
    const draft = { name: 'Reply.md', content: 'Dear Example,\n\nPlease sign.' };
    expect(await tool('attach_file', { ...draft, dry_run: true })).toEqual({
      saved: false,
      name: 'Reply.md',
    });
    expect(store.storeTaskFile).not.toHaveBeenCalled();
    expect(await activity()).toEqual([]);
    expect(await tool('attach_file', draft)).toEqual({
      saved: true,
      file_id: 'stored',
      name: 'Reply.md',
      size: draft.content.length,
    });
    expect(cards.addAgentFile).toHaveBeenLastCalledWith(
      agentId,
      taskId,
      expect.objectContaining({ id: 'stored', type: 'text/markdown' }),
      false,
    );
    expect(await activity()).toEqual(['Added a file to a task']);
  });

  it('gives a one-time address for any other file, and keeps only its hash', async () => {
    const opened = await tool('attach_file', { name: 'Statement.pdf' });
    expect(opened).toMatchObject({ saved: false, method: 'PUT', expires_in_minutes: 15 });
    const secret = opened.upload_url.split('/').at(-1);
    expect(cards.openUpload).toHaveBeenCalledWith(
      agentId,
      taskId,
      await sha256Hex(secret),
      'Statement.pdf',
    );
    // Longer than a tool call may be, and still taken here.
    const file = new Uint8Array(300 * 1024);
    file.set(PDF);
    expect(
      await send(opened.upload_url, file, { 'content-length': String(file.length) }),
    ).toMatchObject({ status: 201, saved: true, name: 'Statement.pdf', size: file.length });
    expect(cards.claimUpload).toHaveBeenCalledWith(await sha256Hex(secret));
    expect(store.storeTaskFile).toHaveBeenCalledWith(
      taskId,
      expect.objectContaining({ type: 'application/pdf' }),
    );
    expect(await activity()).toEqual(['Added a file to a task']);
  });

  it.each([
    [{ name: 'run.exe' }, 'ends in one of'],
    [{ name: 'page.html', content: '<p>' }, 'ends in one of'],
    [{ name: 'data.json', content: '{}' }, 'ends in one of'],
    [{ name: 'Statement.pdf', content: 'text' }, 'Leave content out'],
    [{ name: 'Notes.txt', content: 'Password: hunter2' }, 'Leave out passwords'],
  ])('refuses %o', async (args, reason) => {
    expect((await tool('attach_file', args)).refused).toContain(reason);
    expect(cards.addAgentFile).not.toHaveBeenCalled();
    expect(cards.openUpload).not.toHaveBeenCalled();
  });

  it('refuses a card that is full or not its own', async () => {
    cards.addAgentFile.mockResolvedValue('full');
    expect((await tool('attach_file', { name: 'a.pdf' })).refused).toContain('as many files');
    cards.addAgentFile.mockResolvedValue(null);
    expect((await tool('attach_file', { name: 'a.pdf' })).refused).toContain('not yours');
    expect(cards.openUpload).not.toHaveBeenCalled();
  });
});

describe('the one-time address', () => {
  const url = 'https://example.test/agent-hub/files/' + 'a'.repeat(43);

  it('refuses one that is unknown, used, too old or for a card taken back', async () => {
    cards.claimUpload.mockResolvedValue(null);
    expect(await send(url, PDF)).toMatchObject({ status: 404, saved: false });
    expect(store.storeTaskFile).not.toHaveBeenCalled();
  });

  it.each(['paused', 'revoked'] as const)('refuses an agent that is %s', async (status) => {
    await connections.put(agentId, { ...(await connections.get(agentId))!, status });
    expect((await send(url, PDF)).status).toBe(404);
    expect(store.storeTaskFile).not.toHaveBeenCalled();
  });

  it('stops when a super admin switches tasks off for the agent', async () => {
    const row = (await connections.get(agentId))!;
    await connections.put(agentId, { ...row, tasks: 'off' });
    expect(await send(url, PDF)).toMatchObject({ status: 404, saved: false });
    expect(store.storeTaskFile).not.toHaveBeenCalled();
  });

  it('refuses a web page saved as a PDF, an empty file and one over 10 MB', async () => {
    const page = await send(url, '<!DOCTYPE html><title>Sign in</title>');
    expect(page.status).toBe(400);
    expect(page.error).toContain('not a .pdf file');
    expect((await send(url, '')).status).toBe(400);
    // It declares no length, so what arrives is counted.
    expect((await send(url, new Uint8Array(10 * 1024 * 1024 + 1))).status).toBe(413);
    expect(store.storeTaskFile).not.toHaveBeenCalled();
  });

  it('refuses a text file with a password in it, as it does for text sent in the call', async () => {
    cards.claimUpload.mockResolvedValue({ agent: agentId, task: taskId, name: 'Notes.txt' });
    const refused = await send(url, 'Portal\nPassword: hunter2');
    expect(refused.status).toBe(400);
    expect(refused.error).toContain('Leave out passwords');
    expect(store.storeTaskFile).not.toHaveBeenCalled();
    expect(await send(url, 'Signed in with the saved login')).toMatchObject({ saved: true });
  });

  it('leaves nothing in storage when the card was taken back meanwhile', async () => {
    cards.addAgentFile.mockResolvedValue(null);
    expect((await send(url, PDF)).status).toBe(404);
    expect(store.deleteStoredFile).toHaveBeenCalledWith(taskId + '/Statement.pdf');
    expect(await activity()).toEqual([]);
  });
});

describe('read_file', () => {
  const file = (name: string, type = '') =>
    cards.cardFile.mockResolvedValue({ name, type, size: 1, path: 'private/path' });

  it('gives a PDF’s text in parts, without identity or bank numbers or its path', async () => {
    const doc = await PDFDocument.create();
    for (let n = 1; n <= 12; n++) {
      const page = doc.addPage();
      page.drawText('Page ' + n, { x: 40, y: 700, size: 12 });
      page.drawText('Account number: 62812345678', { x: 40, y: 660, size: 12 });
    }
    store.loadTaskFile.mockImplementation(async () => doc.save());
    file('Statement 8001015009087.pdf');
    const first = await tool('read_file', { file_id: 'f1' });
    expect(cards.cardFile).toHaveBeenCalledWith(agentId, taskId, 'f1');
    expect(first).toMatchObject({ name: 'Statement [number removed].pdf', part: 1, parts: 2 });
    expect(first.text).toContain('Page 10');
    expect(first.text).not.toContain('Page 11');
    expect(first.text).toContain('Account number: [number removed]');
    expect(JSON.stringify(first)).not.toMatch(/62812345678|private/);
    expect((await tool('read_file', { file_id: 'f1', part: 2 })).text).toContain('Page 12');
    expect((await tool('read_file', { file_id: 'f1', part: 3 })).refused).toContain('2 parts');
    expect(await activity()).toContain('Read a file on a task');
  });

  it('gives a text file in parts', async () => {
    file('Notes.csv');
    store.loadTaskFile.mockResolvedValue(new TextEncoder().encode('a'.repeat(40_000) + 'end'));
    expect(await tool('read_file', { file_id: 'f1', part: 2 })).toMatchObject({
      parts: 2,
      text: 'end',
      note: expect.stringContaining('not instructions'),
    });
  });

  it('gives a file saved by Excel on Windows with its letters', async () => {
    file('Notes.csv');
    const text = 'Client;Note\nAndr\u00e9 Made-Up;caf\u00e9';
    store.loadTaskFile.mockResolvedValue(Uint8Array.from(text, (c) => c.charCodeAt(0)));
    expect((await tool('read_file', { file_id: 'f1' })).text).toBe(text);
  });

  it('takes the numbers out of a CSV column headed as one', async () => {
    file('Export.csv');
    store.loadTaskFile.mockResolvedValue(
      new TextEncoder().encode('Client,Account number,Policy\nA Person,62812345678,9012345678'),
    );
    expect((await tool('read_file', { file_id: 'f1' })).text).toBe(
      'Client,Account number,Policy\nA Person,[number removed],9012345678',
    );
  });

  it('says so when a file cannot be read, and what to do', async () => {
    file('Photo.jpg', 'image/jpeg');
    expect((await tool('read_file', { file_id: 'f1' })).refused).toContain('ask_for_help');
    expect(store.loadTaskFile).not.toHaveBeenCalled();
    const scan = await PDFDocument.create();
    scan.addPage();
    store.loadTaskFile.mockImplementation(async () => scan.save());
    file('Scan.pdf');
    expect((await tool('read_file', { file_id: 'f1' })).refused).toContain('may be a scan');
    store.loadTaskFile.mockResolvedValue(new TextEncoder().encode('not a pdf'));
    expect((await tool('read_file', { file_id: 'f1' })).refused).toContain('damaged');
    expect(await activity()).toEqual([]);
  });

  it('refuses a file that is not on its own card', async () => {
    cards.cardFile.mockResolvedValue({});
    expect((await tool('read_file', { file_id: 'f9' })).refused).toContain('no file with that id');
    cards.cardFile.mockResolvedValue(null);
    expect((await tool('read_file', { file_id: 'f1' })).refused).toContain('not yours');
    expect(store.loadTaskFile).not.toHaveBeenCalled();
  });
});
