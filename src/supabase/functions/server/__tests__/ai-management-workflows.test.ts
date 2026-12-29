import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import type { KBEntry } from '../kb-service.ts';
import type { PromptVersion } from '../prompt-service.ts';
import app from '../ai-management-routes.ts';
import jobs from '../ai-management-jobs-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return { requireAdmin: makeRoleGate(['admin'], 'ADMIN_REQUIRED') };
});
vi.mock('../ai-model-config.ts', () => ({ OPENAI_PRIMARY_MODEL: 'test-model' }));
vi.mock('../vasco-surfaces.ts', () => ({ SURFACE_MODEL: {}, describeSurfaces: vi.fn() }));
const io = vi.hoisted(() => ({
  cron: vi.fn(),
  meter: vi.fn(),
  fetchPage: vi.fn(),
  sync: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('../cron-auth.ts', () => ({ isAuthorizedCronRequest: io.cron }));
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit:
    ({ surface }: { surface: string }) =>
    async (_c: unknown, next: () => Promise<void>) => {
      io.meter(surface);
      return next();
    },
}));
vi.mock('../kb-link-fetcher.ts', async (original) => ({
  ...(await original<typeof import('../kb-link-fetcher.ts')>()),
  fetchLinkedSource: io.fetchPage,
}));
vi.mock('../vasco-rag-service.ts', () => ({
  syncKnowledgeEntry: io.sync,
  removeKnowledgeEntryFromIndex: io.remove,
}));

const page = { text: 'Current rates', title: 'Rate tables', contentType: 'text/html' };
const sourceUrl = 'https://source.example.test/rates';
const link = { type: 'link', sourceUrl, status: 'active' };
const policy = { type: 'policy', title: 'Policy', content: 'Original terms' };
const index = { indexed: true, chunkCount: 1 };
const prompts = '/prompts/vasco-public/public';
beforeEach(() => {
  kvStore.clear();
  vi.resetAllMocks();
  io.cron.mockResolvedValue(false);
  io.fetchPage.mockResolvedValue(page);
  io.sync.mockImplementation(async (entry: KBEntry) =>
    entry.status === 'active' ? index : { indexed: false, chunkCount: 0 },
  );
});
afterEach(() => vi.useRealTimers());

async function call(method: string, path: string, body?: unknown, status = 200) {
  const res = await request(app, path, { method, body, user: 'editor' });
  expect(res.status).toBe(status);
  return res.json();
}
async function create(body: unknown) {
  const { entry } = (await call('POST', '/kb', body, 201)) as { entry: KBEntry };
  return entry;
}
const read = (id: string) => call('GET', '/kb/' + id);

describe('agent registry and administration', () => {
  it('protects reads and paid writes before any storage or embedding work', async () => {
    expect((await request(app, '/agents', { auth: false })).status).toBe(401);
    const denied = await request(app, '/kb', { as: 'client', method: 'POST', body: link });
    expect(denied.status).toBe(403);
    expect(io.meter).not.toHaveBeenCalled();
    expect(io.fetchPage).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('seeds agents once and preserves stored settings when a different agent falls back to defaults', async () => {
    expect(await call('GET', '/')).toMatchObject({ service: 'ai-management', status: 'active' });
    const first = (await call('GET', '/agents')) as { agents: { id: string }[] };
    const original = first.agents.find((a) => a.id === 'vasco-public');
    expect(original).toMatchObject({ contexts: ['public'], model: 'test-model' });
    const custom = { ...original, name: 'Edited' };
    kvStore.set('ai:agent:vasco-public:config', custom);
    expect(await call('GET', '/agents/vasco-public')).toEqual({ agent: custom });
    const agentIds = ['unknown', 'vasco-public', 'vasco-authenticated'];
    kvStore.set('ai:agent:registry', { agentIds });
    kvStore.delete('ai:agent:vasco-authenticated:config');
    const fallback = first.agents.find((a) => a.id === 'vasco-authenticated');
    expect(await call('GET', '/agents')).toEqual({ agents: [custom, fallback] });
    expect(await call('GET', '/agents/vasco-authenticated')).toEqual({ agent: fallback });
    await call('GET', '/agents/unknown', undefined, 404);
    kvStore.set('ai:agent:registry', { agentIds: [] });
    expect(await call('GET', '/agents')).toEqual(first);
  });
});

describe('knowledge management', () => {
  it.each([
    [{ title: 'Missing type' }, 'type'],
    [{ ...policy, type: 'unknown' }, 'type must'],
    [{ ...policy, title: ' ' }, 'title'],
    [{ ...policy, content: '' }, 'content is required'],
    [{ type: 'qa', question: 'When?' }, 'question and answer'],
    [{ type: 'qa', answer: 'Now' }, 'question and answer'],
    [{ type: 'link' }, 'sourceUrl'],
    [{ ...link, refreshIntervalDays: 4 }, 'refreshIntervalDays'],
    [{ ...policy, content: 'a'.repeat(100001) }, 'too long'],
    [{ ...policy, type: 'reference', content: 'a'.repeat(650001) }, 'too long'],
  ] as const)('rejects invalid knowledge entry %#', async (body, message) => {
    const response = await call('POST', '/kb', body, 400);
    expect(response).toEqual({ error: expect.stringContaining(message) });
    expect(io.fetchPage).not.toHaveBeenCalled();
    expect(io.sync).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });

  it('records the current editor and defaults, then validates edits against the stored question', async () => {
    const qa = { type: 'qa', title: ' Fee ', question: 'Fee?', answer: 'See contract' };
    const entry = await create({ ...qa, createdBy: 'other', id: 'client' });
    const defaults = {
      status: 'draft',
      category: 'General',
      tags: [],
      agentScope: 'all',
      priority: 5,
    };
    expect(entry).toMatchObject({ ...defaults, title: 'Fee', content: '', createdBy: 'editor' });
    expect(entry.id).not.toBe('client');
    const path = '/kb/' + entry.id;
    await call('PUT', path, { answer: '' }, 400);
    expect(await read(entry.id)).toEqual({ entry });
    const change = { answer: 'See fee table', status: 'active', category: 'Costs', priority: 0 };
    const mixed = { tags: ['fees', 4], agentScope: ['vasco-public', false], createdBy: 'other' };
    const result = await call('PUT', path, { ...change, ...mixed });
    const filtered = { tags: ['fees'], agentScope: ['vasco-public'] };
    const expected = { ...change, ...filtered, createdBy: 'editor', question: 'Fee?' };
    expect(result).toMatchObject({ entry: expected, index });
    expect(io.sync).toHaveBeenLastCalledWith(expect.objectContaining(expected));
    expect(await call('GET', '/kb')).toMatchObject({ entries: [expected] });
    const stats = { total: 1, active: 1, byType: { qa: 1 }, categories: ['Costs'] };
    expect(await call('GET', '/kb/stats')).toMatchObject({ stats });
    await call('POST', path + '/refresh', {}, 400);
  });

  it('forgets the question and answer of an entry that becomes an article', async () => {
    const entry = await create({ type: 'qa', title: 'Fee', question: 'Fee?', answer: 'R100' });
    await call('PUT', '/kb/' + entry.id, { type: 'article', content: 'Fees depend on the work.' });
    const { entry: stored } = await read(entry.id);
    expect(stored).toMatchObject({ type: 'article', content: 'Fees depend on the work.' });
    expect(stored).not.toHaveProperty('question');
    expect(stored).not.toHaveProperty('answer');
  });

  it('retains a long reference when embedding fails and deletes it despite index cleanup failure', async () => {
    io.sync.mockRejectedValueOnce(new Error('Index unavailable'));
    const source = { sourceFileName: 'r'.repeat(270), agentScope: 'all', status: 'active' };
    const body = { ...policy, ...source, type: 'reference', content: 'x'.repeat(100001) };
    const result = (await call('POST', '/kb', body, 201)) as { entry: KBEntry; index: unknown };
    expect(result.index).toEqual({ indexed: false, chunkCount: 0, error: 'Index unavailable' });
    expect(result.entry.sourceFileName).toHaveLength(255);
    expect(await read(result.entry.id)).toEqual({ entry: result.entry });
    io.remove.mockRejectedValueOnce(new Error('Still offline'));
    expect(await call('DELETE', '/kb/' + result.entry.id)).toEqual({ success: true });
    expect(io.remove).toHaveBeenCalledWith(result.entry.id);
    expect(await call('GET', '/kb')).toEqual({ entries: [] });
  });

  it.each([
    ['GET', ''],
    ['PUT', ''],
    ['POST', '/refresh'],
    ['DELETE', ''],
  ])('returns 404 for %s /kb/missing%s', async (method, suffix) => {
    const body = method === 'PUT' ? policy : undefined;
    const missing = await call(method, '/kb/missing' + suffix, body, 404);
    expect(missing).toEqual({ error: "KB entry 'missing' not found" });
    expect(io.remove).not.toHaveBeenCalled();
    expect(io.sync).not.toHaveBeenCalled();
  });
});

describe('linked knowledge sources', () => {
  it('uses the fetched title and content and ignores client-supplied fetch metadata', async () => {
    const edits = { content: 'typed', fetchStatus: 'error', lastFetchedAt: 'old' };
    const entry = await create({ ...link, ...edits, sourceUrl: ' ' + sourceUrl + '#top ' });
    expect(io.fetchPage).toHaveBeenCalledWith(sourceUrl);
    const fetched = { content: page.text, sourceUrl, refreshIntervalDays: 30, fetchStatus: 'ok' };
    expect(entry).toMatchObject({ ...fetched, title: page.title });
    const change = { ...edits, title: 'Rates', sourceUrl, status: 'archived' };
    const result = await call('PUT', '/kb/' + entry.id, change);
    const saved = {
      ...fetched,
      title: 'Rates',
      lastFetchedAt: entry.lastFetchedAt,
      status: 'archived',
    };
    expect(result).toMatchObject({ entry: saved, index: { indexed: false } });
    expect(io.fetchPage).toHaveBeenCalledOnce();
  });

  it('re-fetches a changed source and keeps manual refresh when the page has no title', async () => {
    io.fetchPage.mockResolvedValueOnce({ ...page, title: null });
    const entry = await create({ ...link, refreshIntervalDays: 0 });
    expect(entry.title).toBe('source.example.test');
    io.fetchPage.mockResolvedValueOnce({ ...page, text: 'Different page' });
    const sourceUrl = 'https://other.example.test/rates';
    const updated = await call('PUT', '/kb/' + entry.id, { sourceUrl });
    expect(updated).toMatchObject({
      entry: { sourceUrl, content: 'Different page', refreshIntervalDays: 0 },
    });
    expect(io.fetchPage).toHaveBeenLastCalledWith(sourceUrl);
  });

  it('rejects unavailable sources on create or conversion before changing the stored copy', async () => {
    io.fetchPage.mockRejectedValueOnce(new Error('private details'));
    const error = { code: 'LINK_FETCH_FAILED', error: 'The page could not be fetched.' };
    expect(await call('POST', '/kb', link, 422)).toEqual(error);
    expect(kvStore.size).toBe(0);
    const previous = await create(policy);
    io.fetchPage.mockRejectedValueOnce(new Error('offline'));
    const path = '/kb/' + previous.id;
    expect(await call('PUT', path, link, 422)).toEqual(error);
    expect(await read(previous.id)).toEqual({ entry: previous });
    expect(await call('PUT', path, link)).toMatchObject({
      entry: { type: 'link', content: page.text, refreshIntervalDays: 30 },
    });
  });

  it('does not recreate a page deleted during a change of source', async () => {
    const entry = await create(link);
    const path = '/kb/' + entry.id;
    io.fetchPage.mockImplementationOnce(async () => {
      await call('DELETE', path);
      return page;
    });
    await call('PUT', path, { sourceUrl: sourceUrl + '/new' }, 404);
    expect(await call('GET', '/kb')).toEqual({ entries: [] });
    expect(io.sync).toHaveBeenCalledOnce();
  });

  it('retains the last copy on failed refresh and reindexes the recovered page', async () => {
    const entry = await create({ ...link, title: 'Custom rates' });
    expect(entry.title).toBe('Custom rates');
    const path = '/kb/' + entry.id + '/refresh';
    io.fetchPage.mockRejectedValueOnce(new Error('Unavailable'));
    expect(await call('POST', path)).toMatchObject({
      entry: { content: page.text, fetchStatus: 'error' },
      refresh: { ok: false, changed: false },
    });
    expect(io.sync).toHaveBeenCalledOnce();
    io.fetchPage.mockResolvedValueOnce({ ...page, text: 'Updated rates' });
    expect(await call('POST', path)).toMatchObject({
      entry: { content: 'Updated rates', fetchStatus: 'ok' },
      refresh: { ok: true, changed: true },
      index,
    });
    expect(io.meter.mock.calls).toEqual(Array(3).fill(['kb-embedding']));
  });

  it('meters staff refreshes and runs authenticated schedules without a user charge', async () => {
    const run = (auth: boolean) => request(jobs, '/refresh-links', { method: 'POST', auth });
    expect((await run(false)).status).toBe(401);
    const staff = await run(true);
    expect(staff.headers.get('cache-control')).toBe('no-store');
    expect(io.meter).toHaveBeenCalledWith('kb-embedding');
    io.cron.mockResolvedValueOnce(true);
    const scheduled = await run(false);
    const result = await scheduled.json();
    expect(result).toMatchObject({ success: true, run: { refreshed: 0, failed: 0 } });
    expect(io.meter).toHaveBeenCalledOnce();
  });
});

describe('prompt history', () => {
  it.each([
    ['GET', ''],
    ['PUT', '/draft'],
    ['POST', '/publish'],
    ['GET', '/versions'],
    ['POST', '/rollback'],
    ['POST', '/seed'],
  ])('blocks unknown contexts for %s %s', async (method, suffix) => {
    const res = await call(method, '/prompts/vasco-public/other' + suffix, undefined, 400);
    expect(res).toEqual({ error: 'Invalid context' });
    expect(kvStore.size).toBe(0);
  });

  it('rejects missing or malformed prompts and unknown rollback targets', async () => {
    await call('POST', prompts + '/seed', { seedPrompt: 12 }, 400);
    await call('POST', prompts + '/seed', {}, 400);
    await call('PUT', prompts + '/draft', { prompt: [] }, 400);
    await call('PUT', prompts + '/draft', {}, 400);
    await call('POST', prompts + '/rollback', {}, 400);
    await call('POST', prompts + '/rollback', { versionId: 'unknown' }, 404);
    expect(kvStore.size).toBe(0);
  });

  it('refuses a draft written over one the person has not seen', async () => {
    const save = (prompt: string, from: string, status = 200) =>
      call('PUT', prompts + '/draft', { prompt, from }, status);
    await call('POST', prompts + '/seed', { seedPrompt: 'Initial' });
    await save('Theirs', 'Initial');
    expect(await save('Mine', 'Initial', 409)).toEqual({
      error: expect.stringContaining('Copy your text'),
    });
    expect(await call('GET', prompts)).toMatchObject({ draft: 'Theirs' });
    // Sent again because the first answer never arrived.
    await save('Theirs', 'Initial');
    await save('Theirs, longer', 'Theirs');
    expect(await call('GET', prompts)).toMatchObject({ draft: 'Theirs, longer' });
  });

  it('keeps the draft separate, publishes it, and audits rollback as a new version', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const post = (suffix: string, body?: unknown) => call('POST', prompts + suffix, body);
    const publish = async (prompt: string) => {
      await call('PUT', prompts + '/draft', { prompt });
      vi.advanceTimersByTime(1000);
      const { version } = (await post('/publish')) as { version: PromptVersion };
      expect(version).toMatchObject({ context: 'public', prompt, publishedBy: 'editor' });
      return version;
    };
    await post('/seed', { seedPrompt: 'Initial' });
    await call('PUT', prompts + '/draft', { prompt: 'In progress' });
    const seeded = await post('/seed', { seedPrompt: 'New default' });
    expect(seeded).toEqual({ active: 'Initial', draft: 'In progress', versions: [] });
    const first = await publish('First');
    const second = await publish('Second');
    vi.advanceTimersByTime(1000);
    const rolledBack = await post('/rollback', { versionId: first.id });
    const { version } = rolledBack as { version: PromptVersion };
    expect(version.id).not.toEqual(first.id);
    const versions = [version, second, first];
    expect(await call('GET', prompts)).toEqual({ active: 'First', draft: 'First', versions });
    expect(await call('GET', prompts + '/versions')).toEqual({ versions });
    const admin = await call('GET', '/prompts/vasco-public/admin');
    expect(admin).toEqual({ active: null, draft: null, versions: [] });
  });
});
