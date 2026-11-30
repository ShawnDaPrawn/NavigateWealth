/**
 * Large screening-list uploads: parts, then an atomic commit.
 *
 * The single-request upload parses the whole file in one edge worker, which
 * has 2 seconds of CPU. These tests drive the part upload the admin screen
 * uses and check that a failed import leaves the previous list in place.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  diffEntries,
  openListFile,
  parseListFile,
  type ScreeningEntry,
} from '../../../../shared/compliance/screening.ts';

const { authUsers, capabilities } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key === 'SUPER_ADMIN_EMAILS' ? '' : `test-${key}`) },
  };
  return {
    authUsers: new Map<string, Record<string, unknown>>(),
    capabilities: new Map<string, string[]>(),
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
    },
    from: () => ({
      select: () => ({ data: [], error: null }),
      insert: async () => ({ error: null }),
    }),
  }),
}));
vi.mock('../personnel-permissions-service.ts', () => ({
  PermissionsService: {
    isSuperAdmin: () => false,
    hasCapability: async (userId: string, module: string, capability: string) =>
      module === 'compliance' && (capabilities.get(userId) ?? []).includes(capability),
    getPermissions: async (userId: string) =>
      capabilities.has(userId)
        ? { modules: { compliance: { access: true, capabilities: capabilities.get(userId) } } }
        : null,
  },
}));

import { kvStore, multipart } from './helpers/contract-harness.ts';
import records from '../compliance-records-routes.ts';

const ALL = ['view', 'create', 'edit', 'approve', 'export'];
const asUser = (id: string, role = 'admin', caps = ALL) => {
  authUsers.set(`token-${id}`, {
    id,
    email: `${id}@example.co.za`,
    app_metadata: { role },
    user_metadata: { full_name: 'Key Individual' },
  });
  capabilities.set(id, caps);
  return `Bearer token-${id}`;
};

type Target = { request: (path: string, init: RequestInit) => Response | Promise<Response> };
const call = async (
  path: string,
  init: {
    method?: string;
    body?: unknown;
    form?: { body: string; contentType: string };
    auth?: string;
    headers?: Record<string, string>;
  } = {},
) => {
  const headers = new Headers(init.headers);
  headers.set('Authorization', init.auth ?? asUser('ki'));
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (init.form) headers.set('Content-Type', init.form.contentType);
  const started = performance.now();
  const res = await (records as Target).request(path, {
    method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
    headers,
    body: init.form?.body ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
  });
  const elapsed = performance.now() - started;
  const text = await res.text();
  return {
    status: res.status,
    body: text ? (JSON.parse(text) as any) : null,
    elapsed,
  };
};

const csvCell = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

function csvOf(entries: Array<Pick<ScreeningEntry, 'name' | 'reference' | 'aliases' | 'details'>>) {
  const lines = ['Name,Aliases,Date of birth,ID number,Nationality,Type,Reference,Details'];
  for (const entry of entries) {
    lines.push(
      [
        entry.name,
        (entry.aliases ?? []).join(';'),
        '1971-03-04',
        '',
        'Niger',
        'individual',
        entry.reference ?? '',
        entry.details ?? 'FICA Sch 3B',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}

async function importFile(listId: string, text: string, name = 'peps.csv') {
  const reader = openListFile(text, name);
  const partTimes: number[] = [];
  let uploadId = '';
  let index = 0;
  for (;;) {
    const batch = reader.next();
    if (!batch && index === 0) throw new Error('fixture has no entries');
    if (index === 0) {
      const started = await call(`/lists/${listId}/uploads`, {
        body: { fileName: name, versionDate: '2026-11-26', format: reader.format },
      });
      expect(started.status).toBe(201);
      uploadId = started.body.uploadId;
    }
    if (!batch) break;
    const part = await call(`/lists/${listId}/uploads/${uploadId}/parts`, {
      body: { index, entries: batch },
    });
    partTimes.push(part.elapsed);
    expect(part.status, JSON.stringify(part.body)).toBe(200);
    index += 1;
  }
  const commitTimes: number[] = [];
  let result: any = null;
  for (let step = 0; step < 100; step++) {
    const commit = await call(`/lists/${listId}/uploads/${uploadId}/commit`, {
      body: { entries: reader.entries, skipped: reader.skipped },
    });
    commitTimes.push(commit.elapsed);
    expect(commit.status, JSON.stringify(commit.body)).toBe(200);
    if (!commit.body.pending) {
      result = commit.body;
      break;
    }
  }
  return { result, partTimes, commitTimes, uploadId, reader };
}

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  capabilities.clear();
});

describe('screening list part upload', () => {
  it('replaces a list only when the upload is committed, and the counts match the parser', async () => {
    const first = await importFile(
      'pep-foreign',
      csvOf([
        { name: 'A One', reference: 'a' },
        { name: 'B Two', reference: 'b' },
        { name: 'C Three', reference: 'c' },
      ]),
    );
    expect(first.result).toMatchObject({ format: 'csv', added: 3, removed: 0, skipped: 0 });
    expect(first.result.list).toMatchObject({ entries: 3, versionDate: '2026-11-26' });

    const started = await call('/lists/pep-foreign/uploads', {
      body: { fileName: 'next.csv', versionDate: '2026-11-27', format: 'csv' },
    });
    const uploadId = started.body.uploadId as string;
    await call(`/lists/pep-foreign/uploads/${uploadId}/parts`, {
      body: { index: 0, entries: [{ name: 'Zed' }] },
    });
    const during = await call('/lists/pep-foreign/entries?q=Zed');
    expect(during.body.entries).toEqual([]);
    expect(during.body.total).toBe(0);
    const still = await call('/lists/pep-foreign/entries?q=One');
    expect(still.body.entries).toEqual([
      expect.objectContaining({ name: 'A One', reference: 'a', dob: '1971-03-04' }),
    ]);

    await call(`/lists/pep-foreign/uploads/${uploadId}`, { method: 'DELETE' });
    const afterAbort = await call(`/lists/pep-foreign/uploads/${uploadId}/commit`, {
      body: { entries: 1, skipped: 0 },
    });
    expect(afterAbort.status).toBe(409);

    const nextText = csvOf([
      { name: 'A One', reference: 'a' },
      { name: 'D Four', reference: 'd', aliases: ['Dee Four'] },
    ]);
    const second = await importFile('pep-foreign', nextText);
    const before = parseListFile(
      csvOf([
        { name: 'A One', reference: 'a' },
        { name: 'B Two', reference: 'b' },
        { name: 'C Three', reference: 'c' },
      ]),
      'peps.csv',
    );
    const after = parseListFile(nextText, 'peps.csv');
    const diff = diffEntries(before.entries, after.entries);
    expect(second.result).toMatchObject({
      added: diff.added.length,
      removed: diff.removed,
      skipped: 0,
      format: 'csv',
    });
    expect(second.result.list.entries).toBe(2);
    expect(second.result.list.history).toHaveLength(2);
    const found = await call('/lists/pep-foreign/entries?q=Four');
    expect(found.body.entries[0]).toMatchObject({
      name: 'D Four',
      aliases: ['Dee Four'],
      nationality: 'Niger',
    });
    expect((await call('/lists/pep-foreign/entries?q=Two')).body.total).toBe(0);

    const again = await call(`/lists/pep-foreign/uploads/${second.uploadId}/commit`, {
      body: { entries: 2, skipped: 0 },
    });
    expect(again.status).toBe(200);
    expect(again.body.list.history).toHaveLength(2);
  });

  it('rejects a gap, a retried part wins, and a newer upload cancels the previous one', async () => {
    await importFile('fic-tfs', csvOf([{ name: 'Kept Person', reference: 'k' }]));
    const started = await call('/lists/fic-tfs/uploads', {
      body: { fileName: 'gap.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    const uploadId = started.body.uploadId as string;
    await call(`/lists/fic-tfs/uploads/${uploadId}/parts`, {
      body: {
        index: 0,
        entries: [{ name: 'First' }],
      },
    });
    await call(`/lists/fic-tfs/uploads/${uploadId}/parts`, {
      body: { index: 2, entries: [{ name: 'Third' }] },
    });
    const gap = await call(`/lists/fic-tfs/uploads/${uploadId}/commit`, {
      body: { entries: 2, skipped: 0 },
    });
    expect(gap.status).toBe(400);
    expect(gap.body.code).toBe('LIST_UPLOAD_INCOMPLETE');
    expect((await call('/lists/fic-tfs/entries')).body.total).toBe(1);

    await call(`/lists/fic-tfs/uploads/${uploadId}/parts`, {
      body: { index: 0, entries: [{ name: 'Replaced' }, { name: 'Also' }] },
    });
    await call(`/lists/fic-tfs/uploads/${uploadId}/parts`, {
      body: { index: 1, entries: [{ name: 'Middle' }] },
    });
    const committed = await call(`/lists/fic-tfs/uploads/${uploadId}/commit`, {
      body: { entries: 4, skipped: 1 },
    });
    expect(committed.status).toBe(200);
    expect(committed.body).toMatchObject({ added: 4, removed: 1, skipped: 1 });
    expect((await call('/lists/fic-tfs/entries?q=Replaced')).body.total).toBe(1);
    expect((await call('/lists/fic-tfs/entries?q=First')).body.total).toBe(0);

    const older = await call('/lists/fic-tfs/uploads', {
      body: { fileName: 'old.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    const newer = await call('/lists/fic-tfs/uploads', {
      body: { fileName: 'new.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    await call(`/lists/fic-tfs/uploads/${newer.body.uploadId}/parts`, {
      body: { index: 0, entries: [{ name: 'Newest' }] },
    });
    const stale = await call(`/lists/fic-tfs/uploads/${older.body.uploadId}/commit`, {
      body: { entries: 1, skipped: 0 },
    });
    expect(stale.status).toBe(409);
    const fresh = await call(`/lists/fic-tfs/uploads/${newer.body.uploadId}/commit`, {
      body: { entries: 1, skipped: 0 },
    });
    expect(fresh.body.list.entries).toBe(1);
    expect((await call('/lists/fic-tfs/entries?q=Newest')).body.total).toBe(1);
    expect((await call('/lists/fic-tfs/entries?q=Replaced')).body.total).toBe(0);
  });

  it('keeps the previous entries when the single-request upload is too large to parse', async () => {
    await importFile('pep-domestic', csvOf([{ name: 'Still Here', reference: 's' }]));
    const res = await call('/lists/pep-domestic/upload', {
      method: 'POST',
      headers: { 'content-length': String(2_000_000) },
      body: { ignored: true },
    });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('LIST_FILE_USE_PARTS');
    expect((await call('/lists/pep-domestic/entries?q=Still')).body.total).toBe(1);
  });

  it('keeps a commit that has started when a newer upload begins', async () => {
    await importFile('pep-foreign', csvOf([{ name: 'Already There', reference: 'old' }]));
    const started = await call('/lists/pep-foreign/uploads', {
      body: { fileName: 'race.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    const uploadId = started.body.uploadId as string;
    await call(`/lists/pep-foreign/uploads/${uploadId}/parts`, {
      body: { index: 0, entries: [{ name: 'Incoming', reference: 'new' }] },
    });
    const sessionKey = `compliance:list-upload:${uploadId}`;
    const session = kvStore.get(sessionKey) as { versionKey: string };
    const chunkKey = [...kvStore.keys()].find((key) =>
      key.startsWith(`compliance:list-entries:pep-foreign:${session.versionKey}:`),
    );
    expect(chunkKey).toBeTruthy();
    // The commit has already won the open -> committing transition. A second
    // upload must not delete those chunks and leave the pointer aimed at nothing.
    kvStore.set(sessionKey, {
      ...(kvStore.get(sessionKey) as object),
      status: 'committing',
      sealed: true,
      expectedEntries: 1,
      skipped: 0,
    });
    const newer = await call('/lists/pep-foreign/uploads', {
      body: { fileName: 'other.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    expect(newer.status).toBe(201);
    expect(kvStore.has(chunkKey!)).toBe(true);
    const committed = await call(`/lists/pep-foreign/uploads/${uploadId}/commit`, {
      body: { entries: 1, skipped: 0 },
    });
    expect(committed.status).toBe(200);
    expect(committed.body.list.entries).toBe(1);
    expect((await call('/lists/pep-foreign/entries?q=Incoming')).body.entries[0].name).toBe(
      'Incoming',
    );
  });

  it('rejects a part that is not a list entry', async () => {
    const started = await call('/lists/pep-foreign/uploads', {
      body: { fileName: 'bad.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    const missing = await call(`/lists/pep-foreign/uploads/${started.body.uploadId}/parts`, {
      body: { index: 0, entries: [{ name: '   ' }] },
    });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('LIST_UPLOAD_PART');
    const huge = await call(`/lists/pep-foreign/uploads/${started.body.uploadId}/parts`, {
      body: { index: 0, entries: [{ name: 'A', details: 'x'.repeat(8_001) }] },
    });
    expect(huge.status).toBe(400);
    expect((await call('/lists/pep-foreign/entries')).body.total).toBe(0);
  });

  it('refuses an upload from someone who cannot edit, and a hand-kept list', async () => {
    const viewer = asUser('view', 'admin', ['view']);
    const refused = await call('/lists/pep-foreign/uploads', {
      auth: viewer,
      body: { fileName: 'x.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    expect(refused.status).toBe(403);
    const watch = await call('/lists/watchlist/uploads', {
      body: { fileName: 'x.csv', versionDate: '2026-11-26', format: 'csv' },
    });
    expect(watch.status).toBe(400);
    expect(watch.body.code).toBe('LIST_EDITABLE');
  });

  it('counts a replacement of a list that was stored before key chunks existed', async () => {
    const entries = Array.from({ length: 5_000 }, (_, i) => ({
      name: `Legacy ${i}`,
      reference: `L${i}`,
    }));
    // The one-shot path now writes key chunks. Remove them so commit has to
    // rebuild the comparison keys a few chunks at a time, as it will for any
    // list uploaded before this change.
    const form = multipart([
      { name: 'file', value: csvOf(entries), filename: 'legacy.csv', type: 'text/csv' },
      { name: 'versionDate', value: '2026-11-20' },
    ]);
    const uploaded = await call('/lists/pip/upload', { form });
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(200);
    for (const key of [...kvStore.keys()]) {
      if (key.startsWith('compliance:list-keys:pip:')) kvStore.delete(key);
    }
    const replacement = entries.slice(1);
    replacement.push({ name: 'Brand New', reference: 'new' });
    const result = await importFile('pip', csvOf(replacement));
    const diff = diffEntries(
      entries.map((entry) => ({ name: entry.name, reference: entry.reference })),
      replacement.map((entry) => ({ name: entry.name, reference: entry.reference })),
    );
    expect(result.result).toMatchObject({
      added: diff.added.length,
      removed: diff.removed,
      skipped: 0,
    });
    expect(result.result.list.entries).toBe(5_000);
    expect(result.commitTimes.length).toBeGreaterThan(1);
  });

  it('imports a 46,032-row list and replaces it without dropping the previous rows on a partial upload', async () => {
    const fixture = process.env.SCREENING_LIST_FIXTURE;
    const text =
      fixture != null && fixture !== ''
        ? readFileSync(fixture, 'utf8')
        : csvOf(
            Array.from({ length: 46_032 }, (_, i) => ({
              name: `Person ${i}`,
              reference: `wikidata:Q${i}`,
              aliases: [`Alias ${i}`, `Other ${i}`],
              details: `FICA Sch 3B: Office ${i % 7}`,
            })),
          );
    const parsed = parseListFile(text, 'fpep.csv');
    const parseStarted = performance.now();
    const parseHeap = process.memoryUsage().heapUsed;
    const counting = openListFile(text, 'fpep.csv');
    for (;;) {
      if (!counting.next()) break;
    }
    const parseMs = performance.now() - parseStarted;
    const parseHeapDeltaMb = Math.round((process.memoryUsage().heapUsed - parseHeap) / 1048576);
    const heapBefore = process.memoryUsage().heapUsed;
    const first = await importFile('pep-foreign', text, 'fpep_schedule_3b.csv');
    const heapAfter = process.memoryUsage().heapUsed;
    expect(first.result).toMatchObject({
      format: parsed.format,
      added: parsed.entries.length,
      removed: 0,
      skipped: parsed.skipped,
    });
    expect(first.result.list.entries).toBe(parsed.entries.length);
    const sample = parsed.entries[0];
    const found = await call(
      `/lists/pep-foreign/entries?q=${encodeURIComponent(sample.name.slice(0, 24))}`,
    );
    expect(found.body.entries.some((entry: ScreeningEntry) => entry.name === sample.name)).toBe(
      true,
    );
    const last = parsed.entries.at(-1)!;
    const tail = await call(
      `/lists/pep-foreign/entries?q=${encodeURIComponent(last.reference ?? last.name)}`,
    );
    expect(tail.body.total).toBeGreaterThan(0);

    const started = await call('/lists/pep-foreign/uploads', {
      body: { fileName: 'partial.csv', versionDate: '2026-11-30', format: 'csv' },
    });
    await call(`/lists/pep-foreign/uploads/${started.body.uploadId}/parts`, {
      body: { index: 0, entries: [{ name: 'Should Not Land', reference: 'nope' }] },
    });
    expect((await call('/lists/pep-foreign/entries?q=Should%20Not%20Land')).body.total).toBe(0);
    expect(first.result.list.entries).toBe(parsed.entries.length);

    const replacedEntries = parsed.entries.slice(1);
    replacedEntries.push({ name: 'ZZZ Unique Person', reference: 'zzz-new' });
    const second = await importFile('pep-foreign', csvOf(replacedEntries), 'fpep-next.csv');
    const diff = diffEntries(
      parsed.entries,
      parseListFile(csvOf(replacedEntries), 'next.csv').entries,
    );
    expect(second.result).toMatchObject({
      added: diff.added.length,
      removed: diff.removed,
    });
    expect((await call('/lists/pep-foreign/entries?q=ZZZ%20Unique')).body.entries[0]).toMatchObject(
      {
        name: 'ZZZ Unique Person',
        reference: 'zzz-new',
      },
    );
    expect(
      (
        await call(
          `/lists/pep-foreign/entries?q=${encodeURIComponent(sample.reference ?? sample.name)}`,
        )
      ).body.entries.some((entry: ScreeningEntry) => entry.name === sample.name),
    ).toBe(false);

    const maxPart = Math.max(...first.partTimes, ...second.partTimes);
    const maxCommit = Math.max(...first.commitTimes, ...second.commitTimes);
    const benchmark = {
      rows: parsed.entries.length,
      format: parsed.format,
      skipped: parsed.skipped,
      fixture: fixture ? 'attached-csv' : 'synthetic',
      parts: first.partTimes.length,
      parseMs: Math.round(parseMs),
      parseHeapDeltaMb,
      maxPartMs: Math.round(maxPart),
      maxCommitMs: Math.round(maxCommit),
      medianPartMs: Math.round(
        first.partTimes.slice().sort((a, b) => a - b)[Math.floor(first.partTimes.length / 2)] ?? 0,
      ),
      heapDeltaMb: Math.round((heapAfter - heapBefore) / 1048576),
      commitSteps: second.commitTimes.length,
      cpuBudgetMs: 2_000,
    };
    console.info(`list-upload-benchmark ${JSON.stringify(benchmark)}`);
    if (process.env.SCREENING_LIST_BENCHMARK) {
      writeFileSync(process.env.SCREENING_LIST_BENCHMARK, JSON.stringify(benchmark, null, 2));
    }
    // Each request has to finish inside the worker's remaining CPU, which is
    // about a second once the worker is half spent. The in-memory store is
    // CPU-bound, so wall time here is a stand-in for that budget.
    expect(maxPart).toBeLessThan(1_000);
    expect(maxCommit).toBeLessThan(1_000);
    expect(benchmark.heapDeltaMb).toBeLessThan(256);
  }, 180_000);
});
