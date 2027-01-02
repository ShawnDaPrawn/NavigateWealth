/**
 * POST /wills/jobs/sweep-files: the nightly removal of issued wills' files
 * that no will points to any more, such as those of a deleted account.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/file-sweep.test.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => undefined } };
});

const rpc = vi.hoisted(() => ({
  calls: [] as Array<{ name: string; args: unknown }>,
  answer: { data: [] as unknown, error: null as { message: string } | null },
}));

vi.mock('../service-client.ts', () => ({
  serviceClient: () => ({
    rpc: async (name: string, args: unknown) => {
      rpc.calls.push({ name, args });
      return rpc.answer;
    },
  }),
}));
vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});
vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => undefined),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));
vi.mock('../../server/kv_store.tsx', () => ({ get: vi.fn(async () => null) }));
vi.mock('../../server/supabase-sdk.ts', () => ({
  // The cron check asks the database about the token: there is none here.
  createClient: () => ({ rpc: async () => ({ data: false, error: null }) }),
}));

import { scheduleRuntimeServerIssue } from '../../server/quality-issues-runtime-server.ts';
import { createWillsApp } from '../app';
import {
  createSupabaseUnclaimedFiles,
  SWEEP_BATCH,
  SWEEP_GRACE_SECONDS,
  sweepWillFiles,
  type UnclaimedFiles,
} from '../file-sweep';
import { memoryFiles, memoryStore } from './memory-store';

const GONE =
  '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/NW-7K3M.pdf';
const KEPT =
  '22222222-2222-4222-8222-222222222222/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/NW-9P2Q.pdf';

const listing = (paths: string[]): UnclaimedFiles => ({ list: vi.fn(async () => paths) });

function setUp({ cron = true, unclaimed = listing([GONE]) } = {}) {
  const files = memoryFiles();
  files.stored.set(GONE, new Uint8Array([1]));
  files.stored.set(KEPT, new Uint8Array([2]));
  const app = createWillsApp({
    store: memoryStore(),
    files,
    unclaimed,
    allowCron: async () => cron,
  });
  const sweep = (headers = {}) =>
    app.request('/wills/jobs/sweep-files', { method: 'POST', headers });
  return { files, sweep, unclaimed };
}

beforeEach(() => {
  vi.mocked(scheduleRuntimeServerIssue).mockClear();
  rpc.calls.length = 0;
  rpc.answer = { data: [], error: null };
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
});

describe('POST /wills/jobs/sweep-files', () => {
  it('removes the files no will points to, and no others', async () => {
    const { files, sweep, unclaimed } = setUp();

    const response = await sweep();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ removed: 1, failed: 0, more: false });
    expect(unclaimed.list).toHaveBeenCalledWith(SWEEP_BATCH);
    expect(files.stored.has(GONE)).toBe(false);
    expect(files.stored.has(KEPT)).toBe(true);
  });

  it('answers nobody without the cron token, and removes nothing', async () => {
    const { files, sweep, unclaimed } = setUp({ cron: false });

    const response = await sweep();

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: 'CRON_AUTH_REQUIRED' });
    expect(unclaimed.list).not.toHaveBeenCalled();
    expect(files.stored.has(GONE)).toBe(true);
  });

  it('puts a scheduled run that is refused on the Issues screen, and no other caller', async () => {
    const { sweep } = setUp({ cron: false });
    await sweep();
    expect(scheduleRuntimeServerIssue).not.toHaveBeenCalled();

    await sweep({ 'user-agent': 'pg_net/0.19.5' });
    expect(scheduleRuntimeServerIssue).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        refusedJob: true,
        path: '/wills/jobs/sweep-files',
        statusCode: 401,
      }),
    );
  });

  it('is not reached by a signed-in session alone: the real check wants the token', async () => {
    const app = createWillsApp({ store: memoryStore(), files: memoryFiles() });
    const response = await app.request('/wills/jobs/sweep-files', {
      method: 'POST',
      headers: { Authorization: 'Bearer a-signed-in-session' },
    });
    expect(response.status).toBe(401);
  });
});

describe('one sweep', () => {
  it('keeps going past a file it cannot remove, and leaves it for the next run', async () => {
    const files = memoryFiles();
    files.stored.set(GONE, new Uint8Array([1]));
    files.stored.set(KEPT, new Uint8Array([2]));
    const remove = files.remove.bind(files);
    files.remove = async (path) => {
      if (path === GONE) throw new Error('Storage is away');
      return remove(path);
    };

    const result = await sweepWillFiles(listing([GONE, KEPT]), files);

    expect(result).toEqual({ removed: 1, failed: 1, more: false });
    expect(files.stored.has(GONE)).toBe(true);
    expect(files.stored.has(KEPT)).toBe(false);
    // The log names the will, not the code printed on it.
    expect(String(vi.mocked(console.error).mock.calls[0][0])).not.toContain('NW-7K3M');
  });

  it('says when the batch was full, so more may be waiting', async () => {
    const result = await sweepWillFiles(listing([GONE, KEPT]), memoryFiles(), 2);
    expect(result.more).toBe(true);
  });
});

describe('which files the database names', () => {
  it('asks for a batch, older than the grace period, and reads the paths', async () => {
    rpc.answer = { data: [{ path: GONE }, { path: '' }, { path: null }], error: null };

    const paths = await createSupabaseUnclaimedFiles().list(50);

    expect(rpc.calls).toEqual([
      {
        name: 'will_files_unclaimed',
        args: { p_limit: 50, p_grace_seconds: SWEEP_GRACE_SECONDS },
      },
    ]);
    expect(paths).toEqual([GONE]);
    expect(SWEEP_GRACE_SECONDS).toBeGreaterThanOrEqual(3600);
  });

  it('fails the run when the database cannot answer', async () => {
    rpc.answer = { data: null, error: { message: 'permission denied' } };
    await expect(createSupabaseUnclaimedFiles().list(50)).rejects.toThrow('permission denied');
  });
});
