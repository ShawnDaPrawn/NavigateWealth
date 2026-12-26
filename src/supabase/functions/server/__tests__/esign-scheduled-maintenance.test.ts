import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { EsignKeys as keys } from '../esign-keys.ts';
import { setReminderConfig } from '../esign-automation.ts';
import { runReminderSweep } from '../esign-reminder-service.ts';
import { runRetentionSweep, setRetentionPolicy } from '../esign-retention-service.ts';
import { purgeExpiredDeletedEnvelopes } from '../esign-recovery-bin.ts';

const io = vi.hoisted(() => ({
  email: vi.fn(async () => true),
  remove: vi.fn(
    async (_bucket: string, _paths: string[]): Promise<{ error: null | { message: string } }> => ({
      error: null,
    }),
  ),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({ esignPgRepo: { insertAudit: vi.fn() } }));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    storage: {
      from: (bucket: string) => ({ remove: (paths: string[]) => io.remove(bucket, paths) }),
    },
  }),
}));
vi.mock('../email-service.ts', () => ({ sendSigningReminder: io.email }));
vi.mock('../sms-service.ts', () => ({ sendReminderSms: vi.fn() }));

const now = Date.parse('2026-05-01T12:00:00Z');
const day = (d: number) => new Date(now + 86400000 * d).toISOString();
const key = keys.envelope('env');
const signed = 'completed/env/signed_document.pdf';

function seed(fields: Record<string, unknown> = {}) {
  kvStore.set(key, {
    id: 'env',
    document_id: 'doc',
    title: 'Review',
    firm_id: 'firm',
    status: 'sent',
    expires_at: day(10),
    ...fields,
  });
  kvStore.set(keys.envelopeSigners('env'), ['s']);
  kvStore.set(keys.PREFIX_SIGNER + 's', {
    id: 's',
    envelope_id: 'env',
    email: 'case@example.test',
    status: 'sent',
    invite_sent_at: day(-4),
    access_token: 'fixture',
  });
}

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(now);
  vi.clearAllMocks();
  kvStore.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('serialises overlapping jobs, reclaims abandoned work and observes the delivery history', async () => {
  seed();
  kvStore.set(keys.reminderClaim('env'), { owner: 'abandoned', expiresAt: now - 1 });
  await Promise.all([runReminderSweep(), runReminderSweep()]);
  expect(io.email).toHaveBeenCalledTimes(1);
  expect(kvStore.has(keys.reminderClaim('env'))).toBe(false);
  expect((await runReminderSweep()).remindersSent).toBe(0);
});

it.each(['fixed', 'escalating'] as const)(
  'suppresses %s mail from the instant the link expires',
  async (schedule) => {
    seed({ expires_at: day(0) });
    await setReminderConfig('env', { schedule });
    expect((await runReminderSweep()).remindersSent).toBe(0);
    expect(io.email).not.toHaveBeenCalled();
  },
);

it.each(['settings', 'history'])('defers delivery on an unavailable %s read', async (kind) => {
  seed();
  await setReminderConfig('env', { auto_remind: kind !== 'settings' });
  const broken = kind === 'settings' ? key + ':reminder_config' : keys.envelopeAudit('env');
  const read = vi.mocked(kv.get);
  const original = read.getMockImplementation()!;
  read.mockImplementation(async (k) => {
    if (k === broken) throw new Error('Read unavailable');
    return original(k);
  });
  try {
    const result = await runReminderSweep();
    expect(result.errors).toHaveLength(1);
    expect(io.email).not.toHaveBeenCalled();
    expect(kvStore.has(keys.reminderClaim('env'))).toBe(false);
  } finally {
    read.mockImplementation(original);
  }
});

function legacyDecline() {
  seed({ status: 'declined', updated_at: day(-31) });
  kvStore.set(keys.envelopeAudit('env'), ['a']);
  kvStore.set(keys.PREFIX_AUDIT + 'a', {
    id: 'a',
    envelope_id: 'env',
    action: 'declined',
    at: day(-31),
  });
}

it('uses the recorded decline event on older envelopes', async () => {
  legacyDecline();
  await setRetentionPolicy('firm', { terminated_retention_days: 30 });
  expect((await runRetentionSweep()).softDeleted).toBe(1);
});

it('can retry an older decline after the audit is gone but the envelope delete failed', async () => {
  legacyDecline();
  await setRetentionPolicy('firm', { terminated_retention_days: 30, delete_artifacts: true });
  const del = vi.mocked(kv.del);
  const original = del.getMockImplementation()!;
  del.mockImplementation(async (k) => {
    if (k === key) throw new Error('Write unavailable');
    return original(k);
  });
  try {
    expect(await runRetentionSweep()).toMatchObject({ errors: 1, purged: 0 });
    expect(kvStore.has(keys.envelopeAudit('env'))).toBe(false);
    expect(kvStore.get(key)).toMatchObject({ declined_at: day(-31) });
  } finally {
    del.mockImplementation(original);
  }
  expect(await runRetentionSweep()).toMatchObject({ errors: 0, purged: 1 });
  expect(kvStore.has(key)).toBe(false);
});

it('preserves the history and files if the older envelope changes during date recovery', async () => {
  legacyDecline();
  kvStore.set(keys.envelopeAttachments('env'), [{ storage_path: 'env/a-proof.pdf' }]);
  await setRetentionPolicy('firm', { terminated_retention_days: 30, delete_artifacts: true });
  const write = vi.mocked(kv.setIfFieldEquals);
  const original = write.getMockImplementation()!;
  write.mockImplementationOnce(async (...args) => {
    kvStore.set(key, Object.assign({}, kvStore.get(key), { updated_at: day(0) }));
    return original(...args);
  });
  expect(await runRetentionSweep()).toMatchObject({ skipped: 1, purged: 0 });
  expect(io.remove).not.toHaveBeenCalled();
  expect(kvStore.get(keys.envelopeAudit('env'))).toEqual(['a']);
  expect(kvStore.get(key)).toMatchObject({ updated_at: day(0) });
});

async function completed(path = signed) {
  seed({ status: 'completed', completed_at: day(-95), signed_document_path: path });
  kvStore.set(keys.certificate('env'), { storage_path: 'env/certificate.pdf' });
  kvStore.set(keys.envelopeAttachments('env'), [{ storage_path: 'env/a-proof.pdf' }]);
  await setRetentionPolicy('firm', { completed_retention_days: 90, delete_artifacts: true });
}

it('keeps references for retry after a storage failure, then removes all three file types', async () => {
  await completed();
  io.remove.mockResolvedValueOnce({ error: { message: 'offline' } });
  expect(await runRetentionSweep()).toMatchObject({ purged: 0, errors: 1 });
  expect(kvStore.has(key)).toBe(true);
  expect(kvStore.has(keys.envelopeAttachments('env'))).toBe(true);
  io.remove.mockClear();
  expect(await runRetentionSweep()).toMatchObject({ purged: 1, errors: 0 });
  expect(io.remove.mock.calls).toEqual([
    [expect.stringMatching(/-attachments$/), ['env/a-proof.pdf']],
    [expect.stringMatching(/-certificates$/), ['env/certificate.pdf']],
    [expect.stringMatching(/-documents$/), [signed]],
  ]);
  expect(kvStore.has(key)).toBe(false);
  expect(kvStore.has(keys.certificate('env'))).toBe(false);
});
it.each(['completed/other/signed_document.pdf', 'env/../original.pdf', signed])(
  'protects foreign and shared files (%s)',
  async (path) => {
    await completed(path);
    kvStore.set(keys.PREFIX_DOCUMENT + 'doc', { storage_path: signed });
    expect(await runRetentionSweep()).toMatchObject({ purged: 0, errors: 1 });
    expect(io.remove).not.toHaveBeenCalled();
    expect(kvStore.has(key)).toBe(true);
  },
);
it('counts only confirmed purges and retries the failed envelope', async () => {
  seed({ deleted_at: day(-95) });
  const del = vi.mocked(kv.del);
  const original = del.getMockImplementation()!;
  del.mockImplementation(async (k) => {
    if (k === key) throw new Error('Write unavailable');
    return original(k);
  });
  try {
    expect(await purgeExpiredDeletedEnvelopes()).toMatchObject({ purgedCount: 0, failedCount: 1 });
    expect(kvStore.has(key)).toBe(true);
  } finally {
    del.mockImplementation(original);
  }
  expect(await purgeExpiredDeletedEnvelopes()).toMatchObject({ purgedCount: 1, failedCount: 0 });
});

it.each(['event', 'index'])(
  'retries a missing reminder %s write without contacting the signer twice',
  async (part) => {
    seed();
    await setReminderConfig('env', { max_reminders: 1 });
    const write = vi.mocked(kv.set);
    const original = write.getMockImplementation()!;
    write.mockImplementation(async (k, v) => {
      if (part === 'index' ? k === keys.envelopeAudit('env') : k.startsWith(keys.PREFIX_AUDIT)) {
        throw new Error('Audit storage unavailable');
      }
      return original(k, v);
    });
    try {
      await runReminderSweep();
      vi.setSystemTime(new Date(day(1)));
      await runReminderSweep();
    } finally {
      write.mockImplementation(original);
    }
    vi.setSystemTime(new Date(day(4)));
    await runReminderSweep();
    expect(io.email).toHaveBeenCalledTimes(1);
    expect(kvStore.has(keys.reminderClaim('env'))).toBe(false);
    const events = kvStore.get(keys.envelopeAudit('env')) as string[];
    expect(events).toHaveLength(1);
    expect(kvStore.get(keys.PREFIX_AUDIT + events[0])).toMatchObject({
      action: 'reminder_sent',
      at: day(0),
    });
  },
);
