/** Personnel notes, the two secondary indexes and the task created from a note. */
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import {
  limitOnly,
  resetAuthMocks,
  seedAuthUser,
  supa,
  USER_ID,
} from './helpers/auth-routes-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../notes-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/auth-routes-harness.ts')).makeSupabaseMock(),
);

const provider = vi.fn<typeof fetch>();
const personnel = `/?personnelId=${USER_ID}`;

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  provider.mockReset();
  resetAuthMocks();
  seedAuthUser();
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'OPENAI_API_KEY' ? 'test-key' : undefined) },
  });
  vi.stubGlobal('fetch', provider);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function createNote(fields: Record<string, unknown> = {}) {
  const res = await request(app, '/', {
    method: 'POST',
    body: {
      personnelId: USER_ID,
      title: '  Call back  ',
      content: 'Confirm appointment',
      ...fields,
    },
  });
  expect(res.status).toBe(201);
  const { note } = await res.json();
  return note;
}

async function list(path: string) {
  const res = await request(app, path);
  expect(res.status).toBe(200);
  return (await res.json()).notes;
}

describe('notes access and validation', () => {
  it.each([
    ['GET', personnel],
    ['GET', '/client/amy'],
    ['GET', '/one'],
    ['POST', '/'],
    ['PUT', '/one'],
    ['DELETE', '/one'],
    ['POST', '/one/summarise'],
    ['POST', '/one/convert-to-task'],
  ])('requires an admin before handling %s %s', async (method, path) => {
    const anonymous = await request(app, path, { method, auth: false });
    expect(anonymous.status).toBe(401);
    seedAuthUser({ role: 'client' });
    const client = await request(app, path, { method });
    expect(client.status).toBe(403);
    expect(await client.json()).toMatchObject({ code: 'FORBIDDEN_ADMIN' });
    expect(kvStore.size).toBe(0);
    expect(supa.rpc).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });

  it('keeps a person to their own notes, whoever they name', async () => {
    const note = await createNote({ personnelId: 'other' });
    expect(note.personnelId).toBe(USER_ID);
    expect(await list('/?personnelId=other')).toEqual([note]);
  });

  it.each([
    { personnelId: USER_ID, title: '   ' },
    { personnelId: USER_ID, title: 5 },
  ])('refuses invalid note %j without writing either index', async (body) => {
    expect((await request(app, '/', { method: 'POST', body })).status).toBe(400);
    expect(kvStore.size).toBe(0);
  });

  it.each([
    ['GET', '/missing'],
    ['PUT', '/missing'],
    ['DELETE', '/missing'],
    ['POST', '/missing/summarise'],
    ['POST', '/missing/convert-to-task'],
  ])('reports a missing note on %s %s without side effects', async (method, path) => {
    seedAuthUser({ role: 'super_admin' });
    const res = await request(app, path, {
      method,
      body: method === 'PUT' ? { title: 'Edit' } : undefined,
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'Note not found' });
    expect(kvStore.size).toBe(0);
    expect(provider).not.toHaveBeenCalled();
  });
});

describe("somebody else's note", () => {
  const ASKS: [method: string, path: string][] = [
    ['GET', '/theirs'],
    ['PUT', '/theirs'],
    ['POST', '/theirs/summarise'],
    ['POST', '/theirs/convert-to-task'],
    ['DELETE', '/theirs'],
  ];
  const theirs = {
    ...{ id: 'theirs', personnelId: 'colleague', title: 'Theirs', content: '', tags: [] },
    updatedAt: '2026-11-01T00:00:00Z',
  };
  const answers = async () => {
    const statuses: number[] = [];
    for (const [method, path] of ASKS) {
      const body = method === 'PUT' ? { title: 'Mine now' } : undefined;
      statuses.push((await request(app, path, { method, body })).status);
    }
    return statuses;
  };
  const may = (...modules: string[]) =>
    kvStore.set(`permissions:${USER_ID}`, {
      modules: Object.fromEntries(modules.map((name) => [name, { access: true }])),
    });

  it('is not there, unless it is about a client and the person works with clients', async () => {
    kvStore.set('note:theirs', { ...theirs, clientId: 'amy' });
    may('tasks');
    expect(await answers()).toEqual([404, 404, 404, 404, 404]);
    may('tasks', 'clients');
    // It holds nothing to summarise.
    expect(await answers()).toEqual([200, 200, 400, 200, 200]);

    kvStore.set('note:theirs', theirs);
    expect(await answers()).toEqual([404, 404, 404, 404, 404]);
    expect(kvStore.get('note:theirs')).toEqual(theirs);
  });

  it('is open to a super admin', async () => {
    kvStore.set('note:theirs', theirs);
    seedAuthUser({ role: 'super_admin' });
    expect(await answers()).toEqual([200, 200, 400, 200, 200]);
  });
});

describe('notes indexes', () => {
  it('moves a link between clients and removes it without losing personnel ownership', async () => {
    const note = await createNote({ clientId: 'amy' });
    expect(note).toMatchObject({
      title: 'Call back',
      tags: [],
      color: 'default',
      convertedToTaskId: null,
    });
    const sibling = await createNote({ clientId: 'amy', title: 'Unrelated' });
    const path = `/${note.id}`;
    const body = { clientId: 'ben', title: '  Updated  ', tags: ['review'] };
    const res = await request(app, path, { method: 'PUT', body });
    expect(res.status).toBe(200);
    const { note: moved } = await res.json();
    expect(moved).toMatchObject({
      ...body,
      title: 'Updated',
      content: note.content,
      personnelId: USER_ID,
    });
    expect(await list('/client/amy')).toEqual([sibling]);
    expect(await list('/client/ben')).toEqual([moved]);

    const unlink = await request(app, path, { method: 'PUT', body: { clientId: null } });
    expect(unlink.status).toBe(200);
    expect(await list('/client/ben')).toEqual([]);
    expect(await list(personnel)).toContainEqual(
      expect.objectContaining({ id: note.id, clientId: null }),
    );
  });

  it('drops deleted references from both indexes and keeps other notes intact', async () => {
    const removed = await createNote({ clientId: 'amy' });
    const kept = await createNote({ clientId: 'amy' });
    const path = `/${removed.id}`;
    expect((await request(app, path, { method: 'DELETE' })).status).toBe(200);
    expect((await request(app, path)).status).toBe(404);
    // The list endpoints silently skip stale IDs, so also inspect the stored indexes.
    expect(kvStore.get(`notes:personnel:${USER_ID}`)).toEqual([kept.id]);
    expect(kvStore.get('notes:client:amy')).toEqual([kept.id]);
    expect(await list(personnel)).toEqual([kept]);
    expect(await list('/client/amy')).toEqual([kept]);
  });

  it('leaves everything as it was when a list it has to change cannot be read', async () => {
    const note = await createNote({ clientId: 'amy' });
    // The failure itself is stored too, for the Issues screen.
    const stored = () => [...kvStore].filter(([key]) => key.startsWith('note'));
    const before = stored();
    const path = `/${note.id}`;
    const ASKS: [method: string, path: string, body: unknown, list: string][] = [
      ['POST', '/', { title: 'New', clientId: 'amy' }, `notes:personnel:${USER_ID}`],
      ['POST', '/', { title: 'New', clientId: 'ben' }, 'notes:client:ben'],
      ['PUT', path, { clientId: 'ben' }, 'notes:client:ben'],
      ['PUT', path, { clientId: null }, 'notes:client:amy'],
      ['DELETE', path, undefined, `notes:personnel:${USER_ID}`],
      ['DELETE', path, undefined, 'notes:client:amy'],
    ];
    onTestFinished(() => void vi.mocked(kv.get).mockReset());
    for (const [method, address, body, list] of ASKS) {
      vi.mocked(kv.get).mockImplementation(async (key) => {
        if (key === list) throw new Error('the database is away');
        return kvStore.get(key) ?? null;
      });
      expect((await request(app, address, { method, body })).status).toBe(500);
      expect(stored()).toEqual(before);
    }
  });

  it('lists pinned notes first, then newest edits, and hides archived notes on the client only', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const pinned = await createNote({ clientId: 'amy' });
    const edited = await createNote({ clientId: 'amy' });
    const newest = await createNote({ clientId: 'amy' });
    const archived = await createNote({ clientId: 'amy' });
    const update = async (id: string, body: Record<string, unknown>) => {
      vi.advanceTimersByTime(1000);
      const res = await request(app, `/${id}`, { method: 'PUT', body });
      expect(res.status).toBe(200);
      return (await res.json()).note;
    };
    const pin = await update(pinned.id, { isPinned: true });
    const edit = await update(edited.id, { content: 'Reschedule' });
    const archive = await update(archived.id, { isArchived: true });
    expect(await list(personnel)).toEqual([pin, archive, edit, newest]);
    expect(await list('/client/amy')).toEqual([pin, edit, newest]);
  });
});

describe('note summaries and conversion', () => {
  beforeEach(() => {
    kvStore.set(`permissions:${USER_ID}`, { modules: { tasks: { access: true } } });
  });

  it('charges only summarisation to the signed-in user and stops before the provider on refusal', async () => {
    const note = await createNote({ personnelId: 'author' });
    expect(supa.rpc).not.toHaveBeenCalled();
    limitOnly(`usr:${USER_ID}`);
    const res = await request(app, `/${note.id}/summarise`, { method: 'POST' });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: 'AI_USAGE_LIMIT' });
    expect(provider).not.toHaveBeenCalled();
    expect(kvStore.get(`note:${note.id}`)).toEqual(note);
  });

  it('refuses a blank note without a provider call', async () => {
    const note = await createNote({ content: '  ' });
    const res = await request(app, `/${note.id}/summarise`, { method: 'POST' });
    expect(res.status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it('keeps note content local when summarisation is unconfigured', async () => {
    vi.stubGlobal('Deno', { env: { get: () => undefined } });
    const note = await createNote();
    const res = await request(app, `/${note.id}/summarise`, { method: 'POST' });
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({
      success: false,
      error: 'AI summarisation is not configured',
    });
    expect(provider).not.toHaveBeenCalled();
  });

  it('leaves the original note intact when the provider is unreachable', async () => {
    const note = await createNote();
    provider.mockRejectedValueOnce(new Error('Network unavailable'));
    const res = await request(app, `/${note.id}/summarise`, { method: 'POST' });
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ success: false });
    expect(kvStore.get(`note:${note.id}`)).toEqual(note);
  });

  it.each([
    ['provider refusal', 503, { error: 'provider diagnostics' }],
    ['no answer', 200, { choices: [] }],
    ['blank answer', 200, { choices: [{ message: { content: '  ' } }] }],
  ] as const)('preserves a previous summary on %s', async (_name, status, response) => {
    const note = await createNote();
    const saved = { ...note, summary: 'Previous' };
    kvStore.set(`note:${note.id}`, saved);
    provider.mockResolvedValueOnce(Response.json(response, { status }));
    const res = await request(app, `/${note.id}/summarise`, { method: 'POST' });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ success: false });
    expect(kvStore.get(`note:${note.id}`)).toEqual(saved);
  });

  it('keeps an identity number in the note from the model, and in the summary for the adviser', async () => {
    const note = await createNote({ content: 'Thandi, 850101 5800 085, retires in June.' });
    provider.mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: 'Thandi ([NW-NUMBER-1]): June.' } }] }),
    );

    const res = await request(app, `/${note.id}/summarise`, { method: 'POST' });

    expect(res.status).toBe(200);
    expect(kvStore.get(`note:${note.id}`)).toMatchObject({
      content: note.content,
      summary: 'Thandi (850101 5800 085): June.',
    });
    const sent = String(provider.mock.calls[0][1]?.body);
    expect(sent).toContain('Thandi, [NW-NUMBER-1], retires in June.');
    expect(sent).toContain('write its mark exactly');
    expect(sent).not.toContain('850101');
  });

  it('persists a trimmed summary, uses it for the task and returns the same task ID on retry', async () => {
    const note = await createNote({ clientId: 'amy', tags: ['urgent'] });
    provider.mockResolvedValueOnce(
      Response.json({ choices: [{ message: { content: '  Confirm by Friday.\n' } }] }),
    );
    const path = `/${note.id}`;
    const summary = await request(app, `${path}/summarise`, { method: 'POST' });
    expect(summary.status).toBe(200);
    const { messages } = JSON.parse(String(provider.mock.calls[0][1]?.body));
    expect(messages[1].content).toContain(note.title);
    expect(messages[1].content).toContain(note.content);
    const convert = () => request(app, `${path}/convert-to-task`, { method: 'POST' });
    const result = await convert();
    expect(result.status).toBe(200);
    const { taskId } = await result.json();
    expect(kvStore.get(`task:${taskId}`)).toMatchObject({
      title: note.title,
      description: 'Confirm by Friday.',
      category: 'client',
      tags: ['urgent', 'from-note'],
      created_by: USER_ID,
    });
    const read = await request(app, path);
    expect(await read.json()).toMatchObject({
      note: { summary: 'Confirm by Friday.', convertedToTaskId: taskId },
    });
    const retry = await convert();
    expect(retry.status).toBe(400);
    expect(await retry.json()).toMatchObject({ taskId });
    expect([...kvStore.keys()].filter((key) => key.startsWith('task:'))).toEqual([
      `task:${taskId}`,
    ]);
  });

  it('makes one task of a note that is converted twice at the same moment', async () => {
    const note = await createNote();
    kvStore.set(`note:${note.id}`, { ...note, updatedAt: '2026-12-01T08:00:00.000Z' });
    const convert = () => request(app, `/${note.id}/convert-to-task`, { method: 'POST' });
    const answers = await Promise.all([convert(), convert()]);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    const tasks = [...kvStore.keys()].filter((key) => key.startsWith('task:'));
    expect(tasks).toHaveLength(1);
    expect(tasks).toEqual([
      `task:${(kvStore.get(`note:${note.id}`) as { convertedToTaskId: string }).convertedToTaskId}`,
    ]);
  });

  it('leaves the note as it was when the task could not be stored', async () => {
    const note = await createNote();
    const saved = { ...note, updatedAt: '2026-12-01T08:00:00.000Z' };
    kvStore.set(`note:${note.id}`, saved);
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('the database is away'));
    const convert = () => request(app, `/${note.id}/convert-to-task`, { method: 'POST' });
    expect((await convert()).status).toBe(500);
    expect(kvStore.get(`note:${note.id}`)).toEqual(saved);
    expect((await convert()).status).toBe(200);
  });

  it('uses the original text for an unlinked note without a summary', async () => {
    const note = await createNote();
    const res = await request(app, `/${note.id}/convert-to-task`, { method: 'POST' });
    expect(res.status).toBe(200);
    const { taskId } = await res.json();
    expect(kvStore.get(`task:${taskId}`)).toMatchObject({
      description: note.content,
      category: 'internal',
    });
  });
});
