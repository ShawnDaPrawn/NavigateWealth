/**
 * Runtime-issue recorder — SECURITY-AUDIT A17 regression guard
 * ============================================================
 *
 * `recordRuntimeServerIssue` is a read-modify-write, and `kv.set` is a bare
 * upsert: no compare-and-set, no row lock. It sits on the error path of every
 * route behind the 77 lazy mounts, and it was awaited before the response went
 * out. Two consequences, both worst during exactly the incident the dashboard
 * exists to surface:
 *
 *   - concurrent 500s read the same snapshot, so occurrence counts under-report;
 *   - every 500 paid two serialised round-trips to the same Supabase project
 *     that is already degraded, so the error path amplified its own load.
 *
 * Since 2026-12-06 each issue has a row of its own (two different failures can
 * no longer overwrite each other) and every occurrence is also written to the
 * events table, which is the record the counter summarises.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/runtime-issue-recorder.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const store = new Map<string, unknown>();
/** Resolves the next kv.get, so a second writer can be interleaved mid-write. */
let gateGet: (() => void) | null = null;

vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => {
    if (gateGet) {
      await new Promise<void>((resolve) => {
        gateGet = resolve;
      });
    }
    return store.get(key) ?? null;
  }),
  set: vi.fn(async (key: string, value: unknown) => {
    store.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    store.delete(key);
  }),
  getByPrefix: vi.fn(async (prefix: string) =>
    [...store.entries()].filter(([key]) => key.startsWith(prefix)).map(([, value]) => value),
  ),
  mget: vi.fn(),
  mset: vi.fn(),
  mdel: vi.fn(async (keys: string[]) => {
    keys.forEach((key) => store.delete(key));
  }),
}));

const recordedEvents: Array<Record<string, unknown>> = [];
vi.mock('../quality-issue-events.ts', () => ({
  recordQualityIssueEvent: vi.fn(async (event: Record<string, unknown>) => {
    recordedEvents.push(event);
  }),
}));

import {
  recordRuntimeServerIssue,
  scheduleRuntimeServerIssue,
  getRuntimeServerIssues,
} from '../quality-issues-runtime-server.ts';
import { MAX_REFUSALS_A_MINUTE } from '../refused-jobs.ts';

const anError = (name: string) => Object.assign(new Error(`${name} failed`), { name });

beforeEach(() => {
  store.clear();
  recordedEvents.length = 0;
  gateGet = null;
});

afterEach(() => {
  delete (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime;
});

describe('concurrent writes in one isolate', () => {
  it('does not lose an occurrence increment when two 500s race', async () => {
    // The defect verbatim: both callers read the same snapshot and the second
    // write clobbers the first's increment. Serialising the chain fixes the
    // same-isolate half of this.
    const input = { error: anError('BoomError'), path: '/a', method: 'GET', statusCode: 500 };

    await Promise.all([recordRuntimeServerIssue(input), recordRuntimeServerIssue(input)]);

    const issues = await getRuntimeServerIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0].occurrences).toBe(2);
  });

  it('keeps distinct errors as distinct issues', async () => {
    await Promise.all([
      recordRuntimeServerIssue({ error: anError('AError'), path: '/a', statusCode: 500 }),
      recordRuntimeServerIssue({ error: anError('BError'), path: '/b', statusCode: 500 }),
    ]);

    expect(await getRuntimeServerIssues()).toHaveLength(2);
  });

  it('a failing write does not poison the chain for the next caller', async () => {
    // The chain is shared module state; if one rejection propagated, every later
    // 500 in the isolate would silently stop being recorded.
    await recordRuntimeServerIssue({ error: null as never, path: '/x', statusCode: 500 });
    await recordRuntimeServerIssue({ error: anError('LaterError'), path: '/y', statusCode: 500 });

    const issues = await getRuntimeServerIssues();
    expect(issues.some((i) => i.ruleId === 'LaterError')).toBe(true);
  });
});

describe('one row per issue, and one event per occurrence', () => {
  it('stores each issue under its own key, never in the shared array', async () => {
    await recordRuntimeServerIssue({ error: anError('AError'), path: '/a', statusCode: 500 });
    await recordRuntimeServerIssue({ error: anError('BError'), path: '/b', statusCode: 500 });

    expect(store.has('quality_issues:runtime_server')).toBe(false);
    const rowKeys = [...store.keys()].filter((key) =>
      key.startsWith('quality_issues:runtime_server_issue:'),
    );
    expect(rowKeys).toHaveLength(2);
  });

  it('carries the count over from the shared array the issue used to live in', async () => {
    await recordRuntimeServerIssue({ error: anError('OldError'), path: '/old', statusCode: 500 });
    const [row] = await getRuntimeServerIssues();
    // Put it back where issues lived before the move, as production still has them.
    store.clear();
    store.set('quality_issues:runtime_server', [
      { ...row, occurrences: 41, firstSeenAt: '2026-11-01T00:00:00.000Z' },
    ]);

    await recordRuntimeServerIssue({ error: anError('OldError'), path: '/old', statusCode: 500 });

    const issues = await getRuntimeServerIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0].occurrences).toBe(42);
    expect(issues[0].firstSeenAt).toBe('2026-11-01T00:00:00.000Z');
  });

  it('writes an event for every occurrence, with the request id and who hit it', async () => {
    const input = {
      error: anError('BoomError'),
      path: '/make-server-91ed8379/tasks',
      method: 'GET',
      statusCode: 500,
      requestId: 'req-12345678',
      userId: 'user-1',
    };
    await recordRuntimeServerIssue(input);
    await recordRuntimeServerIssue({ ...input, requestId: 'req-87654321' });

    expect(recordedEvents).toHaveLength(2);
    expect(recordedEvents[0]).toMatchObject({
      source: 'runtime-server',
      kind: 'server-exception',
      errorName: 'BoomError',
      method: 'GET',
      statusCode: 500,
      userId: 'user-1',
      requestIds: ['req-12345678'],
    });
    expect(recordedEvents[1].requestIds).toEqual(['req-87654321']);
    expect(recordedEvents[0].fingerprint).toBe(recordedEvents[1].fingerprint);
  });
});

describe('a scheduled job that was refused', () => {
  const MAIN = '/make-server-91ed8379';
  const refused = (path: string, statusCode = 401, words = 'Unauthorized — cron auth required') =>
    recordRuntimeServerIssue({
      refusedJob: true,
      responseBody: JSON.stringify({ error: words }),
      path,
      method: 'POST',
      statusCode,
    });
  const titles = async () =>
    (await getRuntimeServerIssues()).map((issue) => `${issue.title} × ${issue.occurrences}`).sort();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is one entry for each status, which keeps every job among its events', async () => {
    vi.setSystemTime('2027-01-02T04:00:00Z');
    await refused(`${MAIN}/esign/cron/expiry-sweep`);
    await refused(`${MAIN}/calendar-digest/send-daily`);
    await refused('/wills/jobs/gone', 404, 'Not found');

    expect(await titles()).toEqual([
      'Scheduled job refused (401): POST /calendar-digest/send-daily × 2',
      'Scheduled job refused (404): POST /wills/jobs/gone × 1',
    ]);
    const entries = Object.fromEntries(
      (await getRuntimeServerIssues()).map((issue) => [issue.ruleId, issue]),
    );
    expect(entries['http-401']).toMatchObject({
      summary:
        'The server refused a scheduled job, so it did nothing: Unauthorized — cron auth required. ' +
        'Job: POST /calendar-digest/send-daily.',
      likelyCause: 'The job sends another token than the server expects.',
      area: 'Scheduled jobs',
      priority: 'high',
    });
    expect(entries['http-404'].likelyCause).toBe(
      'The job calls an address that was changed or taken out.',
    );
    expect(recordedEvents.map(({ kind, path }) => [kind, path])).toEqual([
      ['scheduled-job-refused', `${MAIN}/esign/cron/expiry-sweep`],
      ['scheduled-job-refused', `${MAIN}/calendar-digest/send-daily`],
      ['scheduled-job-refused', '/wills/jobs/gone'],
    ]);
  });

  it('is written down only so often a minute: anybody can send such a request', async () => {
    vi.setSystemTime('2027-01-02T05:00:00Z');
    for (let n = 0; n < MAX_REFUSALS_A_MINUTE + 25; n += 1) await refused(`/made-up/${n}`, 404);
    expect(recordedEvents).toHaveLength(MAX_REFUSALS_A_MINUTE);

    vi.setSystemTime('2027-01-02T05:01:00Z');
    await refused(`${MAIN}/esign/cron/expiry-sweep`);
    expect(recordedEvents).toHaveLength(MAX_REFUSALS_A_MINUTE + 1);
    // A failure of the server itself is never held back.
    await recordRuntimeServerIssue({ error: anError('RealError'), path: '/a', statusCode: 500 });
    expect(recordedEvents).toHaveLength(MAX_REFUSALS_A_MINUTE + 2);
  });
});

describe('scheduling off the request path', () => {
  it('hands the write to EdgeRuntime.waitUntil and returns without awaiting it', async () => {
    const waitUntil = vi.fn();
    (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime = { waitUntil };

    // Block the KV read so the write cannot possibly have finished; the
    // scheduler must still return promptly.
    gateGet = () => {};

    await scheduleRuntimeServerIssue({ error: anError('SlowError'), path: '/s', statusCode: 500 });

    expect(waitUntil).toHaveBeenCalledTimes(1);
    // Release the gate so the pending write can settle before the test ends.
    const release = gateGet as unknown as () => void;
    gateGet = null;
    release?.();
  });

  it('falls back to awaiting the write where waitUntil does not exist', async () => {
    // Vitest and any runtime without the hook: behaviour must be exactly what
    // it was before A17, or a record could be lost to isolate suspension.
    expect((globalThis as { EdgeRuntime?: unknown }).EdgeRuntime).toBeUndefined();

    await scheduleRuntimeServerIssue({ error: anError('SyncError'), path: '/f', statusCode: 500 });

    const issues = await getRuntimeServerIssues();
    expect(issues.some((i) => i.ruleId === 'SyncError')).toBe(true);
  });

  it('never throws, whatever it is handed', async () => {
    // It runs inside the error handler; a throw here turns a handled 500 into an
    // unhandled one.
    await expect(
      scheduleRuntimeServerIssue({ error: undefined, path: undefined, statusCode: 500 }),
    ).resolves.toBeUndefined();
  });
});

describe('labels and grouping', () => {
  it('describes a hand-built 500 from its response body', async () => {
    await recordRuntimeServerIssue({
      responseBody: Promise.resolve(JSON.stringify({ error: 'Failed to generate download URL' })),
      path: '/make-server-91ed8379/documents/3f2a1b4c-1234-4abc-8def-1234567890ab/download',
      method: 'GET',
      statusCode: 500,
    });

    const [issue] = await getRuntimeServerIssues();
    expect(issue.title).toBe(
      'GET /documents/:id/download failed (500): Failed to generate download URL',
    );
    expect(issue.message).toBe('Failed to generate download URL');
    expect(issue.route).toBe('/documents/:id/download');
    expect(issue.area).toBe('API · Documents');
    expect(issue.summary).toBeTruthy();
    expect(issue.details).toContain('Status: 500');
  });

  it('groups the same failure on different records into one issue', async () => {
    const body = (id: string) =>
      JSON.stringify({ error: `Failed to load client ${id}`, details: 'timeout after 30 s' });
    await recordRuntimeServerIssue({
      responseBody: body('3f2a1b4c-1234-4abc-8def-1234567890ab'),
      path: '/make-server-91ed8379/clients/3f2a1b4c-1234-4abc-8def-1234567890ab',
      method: 'GET',
      statusCode: 500,
    });
    await recordRuntimeServerIssue({
      responseBody: body('99999999-1234-4abc-8def-1234567890ab'),
      path: '/make-server-91ed8379/clients/99999999-1234-4abc-8def-1234567890ab',
      method: 'GET',
      statusCode: 500,
    });

    const issues = await getRuntimeServerIssues();
    expect(issues).toHaveLength(1);
    expect(issues[0].occurrences).toBe(2);
  });

  it('keeps two different failures on the same route apart', async () => {
    await recordRuntimeServerIssue({ error: anError('AError'), path: '/a', statusCode: 500 });
    await recordRuntimeServerIssue({
      responseBody: '{"error":"Storage bucket missing"}',
      path: '/a',
      statusCode: 500,
    });
    expect(await getRuntimeServerIssues()).toHaveLength(2);
  });

  it('prefers the exception over the shared handler’s generic body', async () => {
    await recordRuntimeServerIssue({
      error: Object.assign(new TypeError('rows.map is not a function'), { name: 'TypeError' }),
      responseBody: '{"message":"An unexpected error occurred"}',
      path: '/tasks',
      method: 'GET',
      statusCode: 500,
    });
    const [issue] = await getRuntimeServerIssues();
    expect(issue.title).toBe("GET /tasks failed (500): 'rows.map' is not a function");
    expect(issue.details).toContain('Stack:');
  });

  it('survives a body that cannot be read', async () => {
    await recordRuntimeServerIssue({
      responseBody: Promise.reject(new Error('stream broke')),
      path: '/x',
      statusCode: 503,
    });
    const [issue] = await getRuntimeServerIssues();
    expect(issue.title).toContain('/x failed (503)');
  });
});

describe('messageFromResponseBody', () => {
  it('reads the shapes routes actually use', async () => {
    const { messageFromResponseBody } = await import('../quality-issues-runtime-server.ts');
    expect(messageFromResponseBody('{"error":"A"}')).toBe('A');
    expect(messageFromResponseBody('{"message":"B"}')).toBe('B');
    expect(messageFromResponseBody('{"error":"C","details":"D"}')).toBe('C: D');
    expect(messageFromResponseBody('{"error":{"message":"E"}}')).toBe('E');
    expect(messageFromResponseBody('<html><title>502 Bad Gateway</title></html>')).toBe(
      '502 Bad Gateway',
    );
    expect(messageFromResponseBody('')).toBeUndefined();
  });
});
