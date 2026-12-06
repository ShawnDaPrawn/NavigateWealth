/**
 * The row written for each error occurrence.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issue-events.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: vi.fn(() => ({ rpc })),
}));

import {
  __resetQualityIssueEventsForTests,
  cleanRequestIds,
  recordQualityIssueEvent,
  scheduleQualityIssueEvent,
  toEventRow,
} from '../quality-issue-events.ts';

const EVENT = {
  fingerprint: 'fp-1',
  source: 'runtime-client' as const,
  kind: 'window-error',
  message: 'Boom',
};

function setEnv(env: Record<string, string>): void {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: (key: string) => env[key] } };
}

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: 1, error: null });
  __resetQualityIssueEventsForTests();
  setEnv({ SUPABASE_URL: 'https://test.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' });
});

afterEach(() => {
  delete (globalThis as { Deno?: unknown }).Deno;
  delete (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime;
});

describe('toEventRow', () => {
  it('stores a browser family, not the user agent', () => {
    const row = toEventRow({
      ...EVENT,
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    });
    expect(row).toMatchObject({
      browser: 'Chrome',
      browser_version: '126',
      os: 'Windows',
      device: 'desktop',
    });
    expect(JSON.stringify(row)).not.toContain('Mozilla');
  });

  it('leaves the browser empty for a server event', () => {
    const row = toEventRow({ ...EVENT, source: 'runtime-server', method: 'get', statusCode: 500 });
    expect(row).toMatchObject({ browser: null, os: null, method: 'GET', status_code: '500' });
  });

  it('keeps only values that look like request ids, and at most ten', () => {
    expect(cleanRequestIds(['req-123456', 'has space', '<b>', 7, 'req-123456'])).toEqual([
      'req-123456',
    ]);
    expect(cleanRequestIds('req-123456')).toEqual([]);
    const many = Array.from({ length: 14 }, (_, i) => `request-${i}`);
    expect(cleanRequestIds(many)).toEqual(many.slice(-10));
  });
});

describe('recordQualityIssueEvent', () => {
  it('calls the database function with the row', async () => {
    await recordQualityIssueEvent({ ...EVENT, release: 'abc1234', requestIds: ['req-123456'] });
    expect(rpc).toHaveBeenCalledWith('record_quality_issue_event', {
      p_event: expect.objectContaining({
        fingerprint: 'fp-1',
        release: 'abc1234',
        request_ids: ['req-123456'],
      }),
    });
  });

  it('does nothing outside the Edge Function', async () => {
    __resetQualityIssueEventsForTests();
    setEnv({});
    await recordQualityIssueEvent(EVENT);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    rpc.mockRejectedValue(new Error('database is down'));
    await expect(recordQualityIssueEvent(EVENT)).resolves.toBeUndefined();
  });
});

describe('scheduleQualityIssueEvent', () => {
  it('hands the write to waitUntil where the runtime has it', async () => {
    const waitUntil = vi.fn();
    (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime = { waitUntil };
    await scheduleQualityIssueEvent(EVENT);
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });

  it('awaits the write where there is no such hook', async () => {
    await scheduleQualityIssueEvent(EVENT);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
