/** Exercise scheduled e-sign decisions without reaching storage or delivery services. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { EsignKeys } from '../esign-keys.ts';
import {
  setRetentionPolicy,
  getRetentionPolicy,
  deleteRetentionPolicy,
  runRetentionSweep,
} from '../esign-retention-service.ts';
import { runReminderSweep } from '../esign-reminder-service.ts';

const io = vi.hoisted(() => ({
  list: vi.fn(),
  config: vi.fn(),
  signers: vi.fn(),
  events: vi.fn(),
  audit: vi.fn(),
  purge: vi.fn(),
  email: vi.fn(),
  sms: vi.fn(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-services.ts', () => ({
  getAllEnvelopes: io.list,
  getEnvelopeSigners: io.signers,
  getAuditTrail: io.events,
  logAuditEvent: io.audit,
}));
vi.mock('../esign-recovery-bin.ts', () => ({ hardDeleteEnvelope: io.purge }));
vi.mock('../esign-automation.ts', () => ({ getReminderConfig: io.config }));
vi.mock('../email-service.ts', () => ({ sendSigningReminder: io.email }));
vi.mock('../sms-service.ts', () => ({ sendReminderSms: io.sms }));

const now = Date.parse('2026-05-01T12:00:00Z');
const day = (offset: number) => new Date(now + offset * 86400000).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(now);
  kvStore.clear();
  vi.resetAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('firm-scoped retention', () => {
  const index = EsignKeys.retentionPoliciesIndex();
  const key = EsignKeys.envelope;
  const empty = { scanned: 0, purged: 0, softDeleted: 0, skipped: 0, errors: 0 };
  function seed(id: string, status: string, fields: Record<string, unknown> = {}) {
    kvStore.set(key(id), { id, status, document_id: 'doc-' + id, firm_id: 'firm', ...fields });
  }

  it('merges partial policy changes, clears invalid windows and indexes each firm once', async () => {
    const defaults = await setRetentionPolicy('other', {});
    expect(defaults).toMatchObject({
      completed_retention_days: null,
      draft_retention_days: null,
      terminated_retention_days: null,
      delete_artifacts: false,
    });
    const windows = {
      completed_retention_days: 60,
      terminated_retention_days: 20,
      draft_retention_days: 7.8,
    };
    await setRetentionPolicy('firm', { ...windows, delete_artifacts: true });
    await setRetentionPolicy('firm', { completed_retention_days: null });
    expect(await getRetentionPolicy('firm')).toMatchObject({
      ...windows,
      completed_retention_days: null,
      draft_retention_days: 7,
      delete_artifacts: true,
    });
    const updated = await setRetentionPolicy('firm', {
      terminated_retention_days: Infinity,
      draft_retention_days: 0,
    });
    expect(updated).toEqual({ ...defaults, firm_id: 'firm', delete_artifacts: true });
    expect(kvStore.get(index)).toEqual(['other', 'firm']);
    await deleteRetentionPolicy('firm');
    expect(await getRetentionPolicy('firm')).toBeNull();
    expect(kvStore.get(index)).toEqual(['other']);
  });

  it('avoids an envelope scan without a usable policy', async () => {
    expect(await runRetentionSweep()).toEqual(empty);
    kvStore.set(index, ['missing', 'invalid']);
    kvStore.set(EsignKeys.retentionPolicy('invalid'), 'corrupt');
    expect(await runRetentionSweep()).toEqual(empty);
    expect(kv.getByPrefix).not.toHaveBeenCalled();
  });

  it('soft deletes only at the configured ages and uses the latest terminal or draft edit time', async () => {
    await setRetentionPolicy('firm', {
      completed_retention_days: 30,
      terminated_retention_days: 10,
      draft_retention_days: 5,
    });
    seed('paid', 'completed', { completed_at: day(-30) });
    seed('rejected', 'declined', { declined_at: day(-11) });
    seed('late', 'expired', { expired_at: day(-10) });
    seed('old', 'draft', { created_at: day(-5) });
    seed('recent', 'voided', { voided_at: day(-30), recalled_at: day(-9) });
    seed('edited', 'draft', { created_at: day(-20), updated_at: day(-4) });
    seed('missing', 'draft');
    seed('unknown', 'completed');
    seed('active', 'sent', { created_at: day(-99) });
    seed('other', 'completed', { firm_id: 'other', completed_at: day(-60) });
    seed('removed', 'completed', { completed_at: day(-90), deleted_at: day(-2) });
    kvStore.set(EsignKeys.envelopeSigners('paid'), [{ id: 's' }]);
    kvStore.set(EsignKeys.envelopeFields('old'), { id: 'old', status: 'draft' });

    const result = await runRetentionSweep();
    expect(result).toEqual({ ...empty, scanned: 11, softDeleted: 4, skipped: 6 });
    for (const id of ['paid', 'rejected', 'late', 'old']) {
      expect(kvStore.get(key(id))).toMatchObject({
        deleted_at: day(0),
        deleted_by: 'system:retention',
        delete_reason: 'retention_policy',
        document_id: 'doc-' + id,
      });
    }
    const deleted = { envelopeId: 'late', action: 'retention_soft_deleted', actorType: 'system' };
    expect(io.audit).toHaveBeenCalledWith(expect.objectContaining(deleted));
    expect(await runRetentionSweep()).toMatchObject({ softDeleted: 0 });
    expect(io.audit).toHaveBeenCalledTimes(4);
    expect(io.purge).not.toHaveBeenCalled();
  });

  // An all-invalid timestamp list currently produces -Infinity, making any retention window pass.
  it.fails('keeps a completed document when the only terminal date is malformed', async () => {
    await setRetentionPolicy('firm', { completed_retention_days: 90, delete_artifacts: true });
    seed('invalid-time', 'completed', { completed_at: 'not-a-date' });
    const result = await runRetentionSweep();
    expect(io.purge).not.toHaveBeenCalled();
    expect(result).toMatchObject({ scanned: 1, purged: 0, skipped: 1 });
    expect(io.audit).not.toHaveBeenCalled();
  });

  it('audits permanent removal, isolates failures and leaves unlimited categories alone', async () => {
    await setRetentionPolicy('standalone', {
      terminated_retention_days: 1,
      delete_artifacts: true,
    });
    for (const id of ['failed', 'next']) seed(id, 'voided', { firm_id: null, voided_at: day(-5) });
    seed('keep', 'completed', { firm_id: null, completed_at: day(-300) });
    io.purge.mockRejectedValueOnce(new Error('Storage offline'));
    const result = await runRetentionSweep();
    expect(result).toEqual({ ...empty, scanned: 3, purged: 1, errors: 1, skipped: 1 });
    expect(io.purge.mock.calls).toEqual([['failed'], ['next']]);
    expect(io.audit).toHaveBeenCalledBefore(io.purge);
    expect(io.audit.mock.lastCall![0]).toMatchObject({
      action: 'retention_purged',
      envelopeId: 'next',
      metadata: {
        firm_id: 'standalone',
        status_at_purge: 'voided',
        policy: { terminated_days: 1 },
      },
    });
  });
});

describe('signer reminders', () => {
  const envelope = { id: 'env', title: 'Approval', status: 'sent' };
  const signer = {
    id: 's',
    name: 'Ava',
    email: 'ava@example.com',
    phone: 'fixture-phone',
    sms_opt_in: true,
    status: 'pending',
    invite_sent_at: day(-3),
    access_token: 'fixture',
  };
  const config = {
    auto_remind: true,
    schedule: 'escalating',
    remind_interval_days: 3,
    remind_before_expiry_days: 2,
    max_reminders: 5,
  };
  const sent = (tier: string, offset: number, signerId = 's') => ({
    action: 'reminder_sent',
    metadata: { signerId, tier },
    at: day(offset),
  });
  beforeEach(() => {
    io.list.mockResolvedValue([envelope]);
    io.config.mockResolvedValue(config);
    io.events.mockResolvedValue([]);
    io.signers.mockResolvedValue([signer]);
    io.email.mockResolvedValue(true);
    io.sms.mockResolvedValue({ delivered: true });
  });

  function expectNoDelivery() {
    expect(io.email).not.toHaveBeenCalled();
    expect(io.sms).not.toHaveBeenCalled();
    expect(io.audit).not.toHaveBeenCalled();
  }

  it('previews eligible envelopes without dispatching messages or consuming a tier', async () => {
    io.list.mockResolvedValue([
      envelope,
      { id: 'disabled', status: 'in_progress' },
      { id: 'closed', status: 'completed' },
    ]);
    io.config.mockResolvedValueOnce(config).mockResolvedValueOnce({ auto_remind: false });
    const preview = await runReminderSweep(true);
    expect(preview).toMatchObject({
      scannedCount: 2,
      eligibleEnvelopeCount: 1,
      remindersSent: 1,
      smsRemindersSent: 0,
    });
    expect(io.signers).toHaveBeenCalledExactlyOnceWith(envelope.id);
    expectNoDelivery();
  });

  it('skips copied, signed, uninvited, recently invited and capped recipients', async () => {
    io.config.mockResolvedValue({ ...config, max_reminders: 1 });
    io.events.mockResolvedValue([sent('urgent', -1)]);
    io.signers.mockResolvedValue([
      signer,
      { ...signer, id: 'copy', kind: 'cc' },
      { ...signer, id: 'completed', status: 'signed' },
      { ...signer, id: 'waiting', invite_sent_at: null },
      { ...signer, id: 'invalid', invite_sent_at: 'bad' },
      { ...signer, id: 'new', invite_sent_at: day(-2) },
    ]);
    const result = await runReminderSweep();
    expect(result).toMatchObject({ eligibleEnvelopeCount: 0, remindersSent: 0, errors: [] });
    expectNoDelivery();
  });

  it('prioritises the urgent window once per signer, then catches up missed offsets in order', async () => {
    io.list.mockResolvedValue([{ ...envelope, expires_at: day(2) }]);
    io.signers.mockResolvedValue([{ ...signer, invite_sent_at: day(-8) }]);
    const events = [sent('urgent', -1, 'other')];
    io.events.mockResolvedValue(events);
    io.audit.mockImplementation(({ metadata }) => events.push(sent(metadata.tier, 0)));
    for (const tier of ['urgent', 'escalating:0', 'escalating:1']) {
      expect((await runReminderSweep()).remindersSent).toBe(1);
      expect(io.audit.mock.lastCall![0]).toMatchObject({
        action: 'reminder_sent',
        metadata: { tier, signerId: signer.id, auto: true },
      });
    }
    expect((await runReminderSweep()).remindersSent).toBe(0);
    expect(io.email).toHaveBeenCalledTimes(3);
  });

  it('times fixed reminders from the latest successful event for this signer', async () => {
    io.config.mockResolvedValue({ ...config, schedule: 'fixed' });
    io.signers.mockResolvedValue([
      { ...signer, status: 'viewed', invite_sent_at: day(-15), sms_opt_in: false },
    ]);
    io.events.mockResolvedValue([
      sent('fixed:2', -2),
      sent('fixed:1', -8),
      sent('fixed:1', 0, 'other'),
      { action: 'viewed' },
    ]);
    expect((await runReminderSweep()).remindersSent).toBe(0);
    vi.setSystemTime(new Date(day(1)));
    expect((await runReminderSweep()).remindersSent).toBe(1);
    const { metadata } = io.audit.mock.lastCall![0];
    expect(metadata).toMatchObject({ tier: 'fixed:3', schedule: 'fixed' });
    expect(io.sms).not.toHaveBeenCalled();
  });

  it('retries the same tier after rejected email without sending a premature SMS', async () => {
    io.config.mockResolvedValue({ ...config, escalation_offsets_days: [0, NaN, 3] });
    io.email.mockResolvedValueOnce(false);
    expect(await runReminderSweep()).toMatchObject({
      remindersSent: 0,
      errors: [{ envelopeId: 'env', error: 'email:ava@example.com:not accepted for delivery' }],
    });
    expect(io.audit).not.toHaveBeenCalled();
    expect(io.sms).not.toHaveBeenCalled();

    const retry = await runReminderSweep();
    expect(retry).toMatchObject({ remindersSent: 1, smsRemindersSent: 1, errors: [] });
    const details = {
      signerName: signer.name,
      envelopeTitle: envelope.title,
      signingUrl: 'https://www.navigatewealth.co/sign?token=fixture',
    };
    expect(io.email).toHaveBeenCalledWith(
      expect.objectContaining({ ...details, signerEmail: signer.email }),
    );
    expect(io.sms).toHaveBeenCalledWith({ ...details, to: signer.phone });
    expect(io.audit.mock.lastCall![0].metadata.tier).toBe('escalating:2');
  });

  it('counts successful email separately from refused, failed and unavailable SMS', async () => {
    io.sms.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({ delivered: false });
    io.signers.mockResolvedValue([
      signer,
      { ...signer, id: 'second' },
      { ...signer, id: 'third', phone: null },
    ]);
    const result = await runReminderSweep();
    expect(result).toMatchObject({ remindersSent: 3, smsRemindersSent: 0, errors: [] });
    expect(io.audit).toHaveBeenCalledTimes(3);
    expect(io.sms).toHaveBeenCalledTimes(2);
  });

  it('separates scan failures from an individual envelope failure and continues with the next envelope', async () => {
    io.list.mockRejectedValueOnce(new Error('Listing failed'));
    expect(await runReminderSweep()).toMatchObject({
      scannedCount: 0,
      errors: [{ envelopeId: '*', error: 'Listing failed' }],
    });
    io.list.mockResolvedValue([
      { id: 'failed', status: 'in_progress' },
      { ...envelope, status: 'partially_signed' },
    ]);
    io.events.mockRejectedValueOnce(new Error('Audit unavailable'));
    expect(await runReminderSweep()).toMatchObject({
      scannedCount: 2,
      remindersSent: 1,
      errors: [{ envelopeId: 'failed', error: 'Audit unavailable' }],
    });
    expect(io.audit.mock.lastCall![0].envelopeId).toBe(envelope.id);
  });
});
