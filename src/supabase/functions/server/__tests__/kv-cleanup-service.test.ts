/**
 * kv-cleanup-service.ts — what the nightly job is allowed to delete.
 *
 * `kv-cleanup-cron.contract.test.ts` stubs this module, so a change to the
 * purge rules would leave that route green while `kv-cleanup-nightly` deleted
 * a live public-form rate-limit bucket (resetting the limit) or a confirmed
 * newsletter subscriber. The consent records live under `newsletter:`, the
 * same prefix as an unconfirmed signup token.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  rows: [] as { key: string; value: unknown }[],
  readError: null as Error | null,
}));

const kv = vi.hoisted(() => ({
  mdel: vi.fn(async (_keys: string[]) => undefined),
  set: vi.fn(async (_key: string, _value: unknown) => undefined),
  get: vi.fn(async (_key: string) => null as unknown),
  listByPrefix: vi.fn(async (prefix: string, options?: { limit?: number }) => {
    if (state.readError) throw state.readError;
    // 100 rows unless asked for more, like the real one.
    return state.rows.filter((row) => row.key.startsWith(prefix)).slice(0, options?.limit ?? 100);
  }),
}));

vi.mock('../kv_store.tsx', () => kv);
vi.mock('../stderr-logger.ts', () => ({
  createModuleLogger: () => ({ info: vi.fn(), error: vi.fn(), warn: vi.fn() }),
}));

import { getLastCleanupRun, runKvCleanup } from '../kv-cleanup-service.ts';

const NOW = Date.parse('2026-10-14T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const iso = (ms: number) => new Date(ms).toISOString();

function deletedKeys(): string[] {
  return kv.mdel.mock.calls.flatMap((call) => call[0] as string[]);
}

beforeEach(() => {
  state.rows = [];
  state.readError = null;
  kv.mdel.mockClear();
  kv.mdel.mockResolvedValue(undefined);
  kv.set.mockReset();
  kv.set.mockResolvedValue(undefined);
  kv.get.mockReset();
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  vi.mocked(Date.now).mockRestore();
});

describe('rate-limit buckets', () => {
  it('drops a bucket only once every timestamp is at least an hour old', async () => {
    state.rows = [
      {
        key: 'rate_limit:contact:a@example.com',
        value: { timestamps: [NOW - 2 * HOUR, NOW - HOUR + 1] },
      },
      {
        key: 'rate_limit:csp-report:1.1.1.1',
        value: { timestamps: [NOW - HOUR] },
      },
      {
        key: 'rate_limit:runtime-client:8.8.8.8',
        value: { timestamps: [NOW - HOUR + 1] },
      },
      {
        key: 'rate_limit:newsletter-unsubscribe:9.9.9.9',
        value: { timestamps: [] },
      },
      { key: 'rate_limit:vasco-handoff:ip:7.7.7.7', value: { timestamps: [NOW - HOUR] } },
      { key: 'rate_limit:vasco-chat:ip:7.7.7.7', value: { timestamps: [NOW - HOUR] } },
      { key: 'rate_limit:form-request:ip:7.7.7.7', value: { timestamps: [NOW - HOUR] } },
      { key: 'rate_limit:newsletter-subscribe:e@example.com', value: { timestamps: [NOW - HOUR] } },
      { key: 'rate_limit:fna-intake:draft:client-1', value: { timestamps: [NOW - HOUR] } },
      { key: 'rate_limit:form-prefill:resolve:staff-1', value: { timestamps: [NOW - HOUR] } },
      { key: 'rate_limit:quote:b@example.com', value: null },
      { key: 'rate_limit:submission:c@example.com', value: { timestamps: 'nope' } },
      { key: 'rate_limit:consultation:d@example.com', value: {} },
      {
        key: 'rate_limit:login:should-stay',
        value: { timestamps: [NOW - 5 * HOUR] },
      },
    ];

    const result = await runKvCleanup({ dryRun: false });

    expect(deletedKeys().sort()).toEqual(
      [
        'rate_limit:csp-report:1.1.1.1',
        'rate_limit:newsletter-unsubscribe:9.9.9.9',
        'rate_limit:vasco-handoff:ip:7.7.7.7',
        'rate_limit:vasco-chat:ip:7.7.7.7',
        'rate_limit:form-request:ip:7.7.7.7',
        'rate_limit:newsletter-subscribe:e@example.com',
        'rate_limit:fna-intake:draft:client-1',
        'rate_limit:form-prefill:resolve:staff-1',
        'rate_limit:quote:b@example.com',
        'rate_limit:submission:c@example.com',
        'rate_limit:consultation:d@example.com',
      ].sort(),
    );
    expect(result.categories.rateLimits.keysDeleted).toBe(11);
  });

  it('deletes in batches of 100', async () => {
    state.rows = Array.from({ length: 101 }, (_, i) => ({
      key: `rate_limit:contact:stale-${String(i).padStart(3, '0')}`,
      value: { timestamps: [NOW - 2 * HOUR] },
    }));

    const result = await runKvCleanup({ dryRun: false });

    expect(kv.mdel).toHaveBeenCalledTimes(2);
    expect(kv.mdel.mock.calls[0][0]).toHaveLength(100);
    expect(kv.mdel.mock.calls[1][0]).toEqual(['rate_limit:contact:stale-100']);
    expect(result.categories.rateLimits).toMatchObject({
      keysFound: 101,
      keysDeleted: 101,
      sampleKeys: state.rows.slice(0, 10).map((row) => row.key),
    });
  });
});

describe('newsletter consent records', () => {
  it('deletes an unconfirmed signup past 48 hours and leaves everyone else', async () => {
    state.rows = [
      {
        key: 'newsletter:thandi@example.com',
        value: {
          email: 'thandi@example.com',
          confirmed: true,
          active: true,
          subscribedAt: iso(NOW - 400 * DAY),
        },
      },
      {
        key: 'newsletter:gone@example.com',
        value: {
          email: 'gone@example.com',
          confirmed: true,
          active: false,
          subscribedAt: iso(NOW - 400 * DAY),
          unsubscribedAt: iso(NOW - 10 * DAY),
        },
      },
      {
        key: 'newsletter:group_backfill:legacy_subscribers',
        value: { completedAt: iso(NOW - 400 * DAY), subscriberCount: 10, batchCount: 1 },
      },
      {
        key: 'newsletter:pending-fresh@example.com',
        value: {
          email: 'pending-fresh@example.com',
          confirmed: false,
          active: false,
          subscribedAt: iso(NOW - 48 * HOUR),
          confirmToken: 'still-inside',
        },
      },
      {
        key: 'newsletter:pending-old@example.com',
        value: {
          email: 'pending-old@example.com',
          confirmed: false,
          active: false,
          subscribedAt: iso(NOW - 48 * HOUR - 1),
          confirmToken: 'expired',
        },
      },
      {
        // Somebody typed the address of a person who had opted out.
        key: 'newsletter:opted-out@example.com',
        value: {
          email: 'opted-out@example.com',
          confirmed: false,
          active: false,
          subscribedAt: iso(NOW - 30 * DAY),
          unsubscribedAt: iso(NOW - 200 * DAY),
          confirmToken: 'never-used',
        },
      },
      {
        key: 'newsletter:pending-undated@example.com',
        value: { email: 'pending-undated@example.com', confirmed: false, active: false },
      },
    ];

    await runKvCleanup({ dryRun: false });

    expect(deletedKeys()).toEqual(['newsletter:pending-old@example.com']);
  });
});

describe('form copies and the submissions mirror', () => {
  it('purges a raw copy strictly older than the retention window', async () => {
    const cutoff = NOW - 90 * DAY;
    state.rows = [
      { key: 'contact_form:old', value: { submittedAt: iso(cutoff - 1) } },
      { key: 'contact_form:on-cutoff', value: { submittedAt: iso(cutoff) } },
      { key: 'contact_form:recent', value: { submittedAt: iso(NOW - DAY) } },
      { key: 'contact_form:undated', value: { email: 'a@example.com' } },
      { key: 'contact_form:unreadable', value: { submittedAt: 'not-a-date' } },
      { key: 'contact_form:empty', value: null },
      { key: 'consultation:old', value: { submittedAt: iso(cutoff - 1) } },
      { key: 'quote_request:old', value: { submittedAt: iso(NOW - 100 * DAY) } },
      { key: 'quote_request:recent', value: { submittedAt: iso(NOW - DAY) } },
      {
        key: 'submission:sub_mirrored',
        value: { submittedAt: iso(NOW - 400 * DAY), type: 'contact' },
      },
    ];

    const result = await runKvCleanup({ dryRun: false });

    expect(deletedKeys().sort()).toEqual(
      ['contact_form:old', 'contact_form:empty', 'consultation:old', 'quote_request:old'].sort(),
    );
    expect(result.categories.oldContactForms.keysDeleted).toBe(3);
    expect(result.categories.oldQuoteRequests.keysDeleted).toBe(1);
  });

  it('uses the caller retention for forms and leaves the audit window alone', async () => {
    state.rows = [
      { key: 'contact_form:two-days', value: { submittedAt: iso(NOW - 2 * DAY) } },
      { key: 'contact_form:half-day', value: { submittedAt: iso(NOW - 12 * HOUR) } },
      {
        key: 'audit:suspension_attempt:two-days',
        value: { timestamp: iso(NOW - 2 * DAY) },
      },
    ];

    await runKvCleanup({ dryRun: false, retentionDays: 1, auditRetentionDays: 365 });

    expect(deletedKeys()).toEqual(['contact_form:two-days']);
  });
});

describe('audit entries', () => {
  it('dates every audit: key on the audit window and keeps one it cannot date', async () => {
    const cutoff = NOW - 365 * DAY;
    state.rows = [
      {
        key: 'audit:admin:old',
        value: { timestamp: iso(cutoff - 1), createdAt: iso(NOW) },
      },
      {
        key: 'audit:admin:recent-stamp',
        value: { timestamp: iso(NOW - DAY), createdAt: iso(cutoff - 1) },
      },
      {
        key: 'audit:suspension_attempt:created',
        value: { timestamp: '', createdAt: iso(cutoff - 1) },
      },
      { key: 'audit:admin:undated', value: { action: 'kv_cleanup_live' } },
      { key: 'audit:admin:blank', value: null },
      {
        key: 'audit:admin:on-cutoff',
        value: { timestamp: iso(cutoff) },
      },
    ];

    await runKvCleanup({ dryRun: false });

    expect(deletedKeys().sort()).toEqual(
      ['audit:admin:old', 'audit:suspension_attempt:created', 'audit:admin:blank'].sort(),
    );
  });

  it('checks every entry, not the first thousand', async () => {
    state.rows = Array.from({ length: 1500 }, (_, i) => ({
      key: `audit:admin:${i}`,
      value: { timestamp: iso(NOW - 366 * DAY) },
    }));

    const result = await runKvCleanup({ dryRun: false });

    expect(result.totalKeysDeleted).toBe(1500);
  });
});

describe('answers kept for a repeated request', () => {
  it('takes away the ones whose day is over, and leaves a request that is still running', async () => {
    state.rows = [
      { key: 'idempotency:u1:/send:over', value: { body: '{}', expiresAt: NOW } },
      { key: 'idempotency:u1:/send:crashed', value: { startedAt: 1, expiresAt: NOW - HOUR } },
      { key: 'idempotency:u1:/send:kept', value: { body: '{}', expiresAt: NOW + 1 } },
      { key: 'idempotency:u1:/send:running', value: { startedAt: NOW, expiresAt: NOW + 60_000 } },
      { key: 'idempotency:u1:/send:blank', value: null },
    ];

    const result = await runKvCleanup({ dryRun: false });

    expect(deletedKeys()).toEqual([
      'idempotency:u1:/send:over',
      'idempotency:u1:/send:crashed',
      'idempotency:u1:/send:blank',
    ]);
    expect(result.categories.expiredReplies).toMatchObject({ keysFound: 3, keysDeleted: 3 });
    expect(result.totalKeysDeleted).toBe(3);
  });
});

describe('dry run and last-run status', () => {
  beforeEach(() => {
    state.rows = [{ key: 'rate_limit:contact:stale', value: { timestamps: [NOW - 2 * HOUR] } }];
  });

  it('previews by default and writes nothing', async () => {
    const result = await runKvCleanup();

    expect(result.dryRun).toBe(true);
    expect(result.retentionDays).toBe(90);
    expect(result.auditRetentionDays).toBe(365);
    expect(result.totalKeysFound).toBe(1);
    expect(result.totalKeysDeleted).toBe(0);
    expect(kv.mdel).not.toHaveBeenCalled();
    expect(kv.set).not.toHaveBeenCalled();
  });

  it('records a live run, and a failed status write still returns the result', async () => {
    kv.set.mockRejectedValueOnce(new Error('persist down'));

    const result = await runKvCleanup({ dryRun: false });

    expect(result.totalKeysDeleted).toBe(1);
    expect(deletedKeys()).toEqual(['rate_limit:contact:stale']);
    expect(kv.set).toHaveBeenCalledWith('system:kv_cleanup:last_run', {
      timestamp: result.timestamp,
      totalKeysFound: 1,
      totalKeysDeleted: 1,
      durationMs: result.durationMs,
      retentionDays: 90,
      auditRetentionDays: 365,
    });
  });

  it('deletes nothing when a prefix read fails', async () => {
    state.readError = new Error('statement timeout');

    await expect(runKvCleanup({ dryRun: false })).rejects.toThrow(
      /KV fetch failed for prefix ".*": statement timeout/,
    );
    expect(kv.mdel).not.toHaveBeenCalled();
    expect(kv.set).not.toHaveBeenCalled();
  });
});

describe('getLastCleanupRun', () => {
  it('returns the stored summary, and null when there has been no run', async () => {
    const summary = {
      timestamp: iso(NOW),
      totalKeysFound: 4,
      totalKeysDeleted: 4,
      durationMs: 12,
      retentionDays: 90,
      auditRetentionDays: 365,
    };
    kv.get.mockResolvedValueOnce(summary);
    await expect(getLastCleanupRun()).resolves.toEqual(summary);

    kv.get.mockResolvedValueOnce(null);
    await expect(getLastCleanupRun()).resolves.toBeNull();

    kv.get.mockRejectedValueOnce(new Error('kv down'));
    await expect(getLastCleanupRun()).rejects.toThrow('kv down');
  });
});
