// @vitest-environment node
/**
 * A provider's spreadsheet, from the upload to the policies: what a person sees
 * before anything is written, what waits for them, and what accepting it may
 * change. The routes, the spreadsheet reader and the matching are real; the
 * store and the sign-in check are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['admin'], 'AUTH'),
    requireAdmin: makeRoleGate(['admin'], 'ADMIN'),
  };
});

import app from '../integrations-upload-routes.ts';
import * as kv from '../kv_store.tsx';

type Json = Record<string, any>;
const POLICIES = 'policies:client:11111111-2222-4333-8444-555555555555';
const MAPPING = 'config:mapping:allan-gray:retirement_pre';
const SCOPE = { providerId: 'allan-gray', categoryId: 'retirement_pre' };
const FILE = 'Policy Number,Current Value\nAG-1,250\nAG-404,90\n';
const EXTRA_COLUMN = 'Policy Number,Current Value,Note\nAG-1,250,hello\n';

const upload = async (mode: string, csv = FILE, over: Json = {}) => {
  const form = new FormData();
  form.append('file', new File([csv], 'june.csv', { type: 'text/csv' }));
  for (const [name, value] of Object.entries({ ...SCOPE, mode, ...over })) form.append(name, value);
  const res = await app.request('/upload', {
    method: 'POST',
    headers: { Authorization: 'Bearer test' },
    body: form,
  });
  return { status: res.status, body: (await res.json()) as Json };
};
const read = async (path: string) => (await (await request(app, path)).json()) as Json;
const accept = async (runId: string, body: Json = SCOPE) =>
  request(app, `/sync-runs/${runId}/publish`, { method: 'POST', body });
const policy = () => (kvStore.get(POLICIES) as Json[])[0];
const stored = (prefix: string) => [...kvStore.keys()].filter((key) => key.startsWith(prefix));
const configure = (settings: Json) =>
  kvStore.set(MAPPING, {
    fieldMapping: { 'Policy Number': 'policy_number', 'Current Value': 'current_value' },
    fieldBindings: [
      {
        targetFieldId: 'policy_number',
        columnName: 'Policy Number',
        targetFieldName: 'Policy Number',
      },
      {
        targetFieldId: 'current_value',
        columnName: 'Current Value',
        targetFieldName: 'Current Value',
      },
    ],
    settings,
  });

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  configure({});
  kvStore.set('provider:allan-gray', { id: 'allan-gray', name: 'Allan Gray' });
  kvStore.set('config:schema:retirement_pre', {
    categoryId: 'retirement_pre',
    fields: [
      { id: 'policy_number', name: 'Policy Number', type: 'text' },
      { id: 'current_value', name: 'Current Value', type: 'currency' },
    ],
  });
  kvStore.set(POLICIES, [
    {
      ...SCOPE,
      id: 'pol-1',
      clientId: '11111111-2222-4333-8444-555555555555',
      data: { policy_number: 'AG-1', current_value: 100 },
    },
  ]);
});

describe('looking at a file first', () => {
  it('shows what it holds and writes nothing', async () => {
    const before = [...kvStore.keys()];
    const { status, body } = await upload('preview');
    expect(status).toBe(200);
    expect(body.preview).toMatchObject({
      totalRows: 2,
      mappedColumns: ['Policy Number', 'Current Value'],
      unmappedColumns: [],
    });
    expect(body.preview.sampleData).toHaveLength(2);
    expect([...kvStore.keys()]).toEqual(before);
    expect(policy().data.current_value).toBe(100);
  });

  it('names a column nobody has mapped, and refuses the file where that is not allowed', async () => {
    configure({ ignoreUnmatched: false });
    expect((await upload('preview', EXTRA_COLUMN)).body.preview).toMatchObject({
      unmappedColumns: ['Note'],
      validationErrors: [expect.stringContaining('Note')],
    });
    configure({ ignoreUnmatched: false, strictMode: true });
    const strict = await upload('commit', EXTRA_COLUMN);
    expect(strict).toMatchObject({ status: 400, body: { preview: { unmappedColumns: ['Note'] } } });
    expect(stored('sync-run:')).toEqual([]);
  });

  it.each([
    ['without any policy in it', 'Policy Number,Current Value\n', {}, 'policy rows'],
    ['over the size limit', 'x'.repeat(5 * 1024 * 1024 + 1), {}, '5 MB'],
    ['for no product', FILE, { categoryId: '' }, 'Missing context'],
    ['with an instruction it does not know', FILE, { mode: 'other' }, 'Invalid mode'],
  ])('refuses a file %s', async (_what, csv, over, error) => {
    const { status, body } = await upload('commit', csv, over);
    expect(status).toBe(400);
    expect(body.error).toContain(error);
    expect(stored('sync-run:')).toEqual([]);
  });

  it('needs the columns to be mapped before a file can be committed', async () => {
    kvStore.delete(MAPPING);
    expect((await upload('commit')).body.error).toContain('configure mappings first');
    expect((await upload('preview')).status).toBe(200);
  });
});

describe('committing a file', () => {
  it('waits for a person, and says in the history what needs attention', async () => {
    const { result } = (await upload('commit')).body;
    expect(result).toMatchObject({ insertedRows: 0, stagedRows: 2 });
    expect(policy().data.current_value).toBe(100);
    const { run } = await read(`/sync-runs/${result.runId}`);
    expect(run.rows).toMatchObject([
      { matchStatus: 'matched', diffs: [{ oldValue: 100, newValue: 250 }] },
      { matchStatus: 'unmatched', diffs: [] },
    ]);
    expect(await read('/history?providerId=allan-gray&categoryId=retirement_pre')).toMatchObject([
      { fileName: 'june.csv', rowCount: 2, errorCount: 1, publishedRows: 0, runId: result.runId },
    ]);
  });

  it('is applied at once for a provider set to publish by itself', async () => {
    configure({ autoPublish: true });
    const { result } = (await upload('commit')).body;
    expect(result).toMatchObject({ insertedRows: 1, autoPublished: true });
    expect(policy().data.current_value).toBe(250);
    const { run } = await read(`/sync-runs/${result.runId}`);
    expect(run).toMatchObject({ status: 'partially_published', summary: { publishedRows: 1 } });
    expect(run.publishingAt).toBeUndefined();
  });

  it('can be found and accepted again when applying it was cut off', async () => {
    configure({ autoPublish: true });
    let atTheChange: Json[] = [];
    const write = vi.mocked(kv.set).getMockImplementation()!;
    vi.mocked(kv.set).mockImplementation(async (key: string, value: unknown) => {
      if (key === POLICIES) atTheChange = stored('sync-run:').map((k) => kvStore.get(k) as Json);
      await write(key, value);
    });
    await upload('commit');
    vi.mocked(kv.set).mockImplementation(write);

    expect(atTheChange).toHaveLength(1);
    expect(atTheChange[0]).toMatchObject({
      status: 'staged',
      rows: [{ matchStatus: 'matched', diffs: [{ oldValue: 100, newValue: 250 }] }, {}],
    });
    // Nobody decides on it while its rows are being written. The claim lapses.
    expect((await accept(atTheChange[0].id)).status).toBe(200);
    kvStore.set(`sync-run:${atTheChange[0].id}`, atTheChange[0]);
    expect((await accept(atTheChange[0].id)).status).toBe(409);
    const lapsed = { ...atTheChange[0], publishingAt: '2026-01-01T00:00:00.000Z' };
    kvStore.set(`sync-run:${lapsed.id}`, lapsed);
    expect((await accept(lapsed.id)).status).toBe(200);
    expect(policy().data.current_value).toBe(250);
  });
});

describe('accepting what a file changes', () => {
  const commit = async () => (await upload('commit')).body.result.runId as string;

  it('changes the policy, and keeps the row that matched nothing out of it', async () => {
    const res = await accept(await commit());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ summary: { publishedRows: 1, unmatchedRows: 1 } });
    expect(policy().data.current_value).toBe(250);
  });

  it('changes only the rows that were ticked', async () => {
    const runId = await commit();
    expect((await accept(runId, { ...SCOPE, rowIds: ['another-row'] })).status).toBe(200);
    expect(policy().data.current_value).toBe(100);
  });

  it('does not undo a later correction when the same file is accepted again', async () => {
    const runId = await commit();
    await accept(runId);
    kvStore.set(POLICIES, [{ ...policy(), data: { ...policy().data, current_value: 300 } }]);
    await accept(runId);
    expect(policy().data.current_value).toBe(300);
  });

  it('is refused from the screen of another product', async () => {
    const res = await accept(await commit(), { ...SCOPE, categoryId: 'risk_planning' });
    expect(res.status).toBe(409);
    expect(policy().data.current_value).toBe(100);
  });
});
