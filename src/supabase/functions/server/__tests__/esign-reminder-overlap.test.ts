/** The reminder sweep as production runs it: on every server, against the stored history. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { EsignKeys as keys } from '../esign-keys.ts';
import { setReminderConfig } from '../esign-automation.ts';
import { runReminderSweep } from '../esign-reminder-service.ts';

const email = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({ esignPgRepo: { insertAudit: vi.fn() } }));
vi.mock('../supabase-sdk.ts', () => ({ createClient: () => ({}) }));
vi.mock('../email-service.ts', () => ({ sendSigningReminder: email }));
vi.mock('../sms-service.ts', () => ({ sendReminderSms: vi.fn() }));

const now = Date.parse('2026-05-01T12:00:00Z');
const day = (offset: number) => new Date(now + offset * 86_400_000).toISOString();
const settings = keys.envelope('env') + ':reminder_config';

function seed(expiresIn: number) {
  const envelope = { id: 'env', document_id: 'doc', title: 'Review', status: 'sent' };
  kvStore.set(keys.envelope('env'), { ...envelope, expires_at: day(expiresIn) });
}

beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'fixture' } });
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(now);
  vi.clearAllMocks();
  kvStore.clear();
  seed(10);
  kvStore.set(keys.envelopeSigners('env'), ['s']);
  kvStore.set(keys.PREFIX_SIGNER + 's', {
    id: 's',
    envelope_id: 'env',
    email: 'signer@example.test',
    status: 'sent',
    invite_sent_at: day(-4),
    access_token: 'fixture',
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('writes to a signer once when two servers sweep at the same moment', async () => {
  const sweeps = await Promise.all([runReminderSweep(), runReminderSweep()]);
  expect(sweeps.map((sweep) => sweep.remindersSent).sort()).toEqual([0, 1]);
  expect(email).toHaveBeenCalledTimes(1);
  // Nothing is left behind that would hold back the next reminder.
  expect(kvStore.has(keys.reminderClaim('env'))).toBe(false);
  vi.setSystemTime(now + 4 * 86_400_000);
  expect((await runReminderSweep()).remindersSent).toBe(1);
});

it('takes over from a server that stopped half way, once its claim has run out', async () => {
  kvStore.set(keys.reminderClaim('env'), { owner: 'stopped', expiresAt: now + 1 });
  expect((await runReminderSweep()).remindersSent).toBe(0);
  vi.setSystemTime(now + 2);
  expect((await runReminderSweep()).remindersSent).toBe(1);
});

it.each(['fixed', 'escalating'] as const)(
  'sends no %s reminder for a link that has run out',
  async (schedule) => {
    // The document only becomes "expired" when a sweep, up to six hours later, says so.
    await setReminderConfig('env', { schedule });
    seed(0);
    expect(await runReminderSweep()).toMatchObject({ remindersSent: 0, errors: [] });
    expect(email).not.toHaveBeenCalled();
  },
);

it('sends nothing, and changes nothing, while the saved settings cannot be read', async () => {
  await setReminderConfig('env', { auto_remind: false });
  const read = vi.mocked(kv.get);
  const original = read.getMockImplementation()!;
  read.mockImplementation(async (key) => {
    if (key === settings) throw new Error('Read unavailable');
    return original(key);
  });
  try {
    expect((await runReminderSweep()).errors).toHaveLength(1);
    await expect(setReminderConfig('env', { max_reminders: 2 })).rejects.toThrow();
  } finally {
    read.mockImplementation(original);
  }
  expect(email).not.toHaveBeenCalled();
  expect(kvStore.get(settings)).toMatchObject({ auto_remind: false });
});
