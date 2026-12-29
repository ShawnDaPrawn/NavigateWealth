/** E-sign maintenance with real ownership, signing order, recovery and branding logic. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { EsignKeys as keys } from '../esign-keys.ts';
import ops from '../esign-ops-routes.ts';
import admin from '../esign-firm-admin-routes.ts';
import { toPublicBranding } from '../esign-branding-service.ts';
import * as kv from '../kv_store.tsx';

const io = vi.hoisted(() => ({
  audit: vi.fn(),
  record: vi.fn(),
  signers: vi.fn(),
  update: vi.fn(),
  details: vi.fn(),
  send: vi.fn(),
  expiry: vi.fn(),
  reminder: vi.fn(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAdmin: makeRoleGate(['admin'], 'DENIED'),
    AuthError: class extends Error {},
    getAuthContext: async () => ({ user: { id: 'staff', app_metadata: { firm_id: 'our' } } }),
  };
});
vi.mock('../esign-rate-limit.ts', () => ({
  rateLimit: () => async (_: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../supabase-sdk.ts', () => ({ createClient: vi.fn() }));
vi.mock('../esign-storage.ts', () => ({ initializeStorageBuckets: vi.fn() }));
vi.mock('../api-key-service.ts', () => ({ resolveApiKey: vi.fn() }));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: io.record } }));
vi.mock('../esign-services.ts', () => ({
  getEnvelopeDetails: io.details,
  getEnvelopeSigners: io.signers,
  updateEnvelopeStatus: io.update,
  logAuditEvent: io.audit,
}));
vi.mock('../esign-expiry-service.ts', () => ({ runExpirySweep: io.expiry }));
vi.mock('../esign-reminder-service.ts', () => ({ runReminderSweep: io.reminder }));
vi.mock('../email-service.ts', () => ({ sendSigningReminder: io.send }));
vi.mock('../sms-service.ts', () => ({ getSmsProviderStatus: vi.fn() }));

const now = Date.parse('2026-05-11T12:00:00Z');
const ago = (days: number) => new Date(now - days * 86400000).toISOString();
function seed(id: string, extra: Record<string, unknown> = {}) {
  kvStore.set(keys.envelope(id), {
    id,
    title: 'Review ' + id,
    firm_id: 'our',
    status: 'sent',
    ...extra,
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(now);
  vi.stubGlobal('Deno', {
    env: { get: (key: string) => (key === 'SUPABASE_SERVICE_ROLE_KEY' ? 'fixture' : undefined) },
  });
  io.record.mockResolvedValue(undefined);
  io.details.mockImplementation(async (id: string) => kvStore.get(keys.envelope(id)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('bulk envelope maintenance', () => {
  const signer = {
    email: 'first@example.com',
    name: 'First',
    order: 1,
    status: 'sent',
    access_token: 'test',
  };
  const bulk = (action: string, body: unknown) =>
    request(ops, '/maintenance/bulk-' + action, { method: 'POST', body });
  beforeEach(() => {
    seed('ready');
    seed('closed', { status: 'completed' });
    seed('other', { firm_id: 'other' });
    seed('legacy', { firm_id: null });
  });

  it.each(['void', 'remind'])(
    'validates bulk %s and conceals envelopes without matching firm ownership',
    async (action) => {
      for (const envelopeIds of [null, []])
        expect((await bulk(action, { envelopeIds })).status).toBe(400);
      const envelopeIds = ['missing', 'other', 'legacy', 'closed'];
      const res = await bulk(action, { envelopeIds, dryRun: false });
      const { results } = await res.json();
      for (const row of results.slice(0, 3))
        expect(row).toMatchObject({ title: 'Unknown', error: 'Envelope not found' });
      expect(results[3].error).toContain('completed');
      expect(io.update).not.toHaveBeenCalled();
      expect(io.signers).not.toHaveBeenCalled();
      expect(io.send).not.toHaveBeenCalled();
    },
  );

  it('previews only the current signing turn and exposes no signing tokens', async () => {
    seed('finished');
    io.signers
      .mockResolvedValueOnce([signer, { ...signer, kind: 'cc' }, { ...signer, order: 2 }])
      .mockResolvedValueOnce([{ ...signer, status: 'signed' }]);
    const res = await bulk('remind', { envelopeIds: ['ready', 'finished'] });
    const data = await res.json();
    expect(data).toMatchObject({ dryRun: true, totalPendingSigners: 1, totalRemindersSent: 0 });
    expect(data.results[0].pendingSigners).toEqual([{ email: signer.email, name: signer.name }]);
    expect(data.results[1].error).toBe('No pending signers');
    expect(io.send).not.toHaveBeenCalled();
    expect(io.record).not.toHaveBeenCalled();
  });

  it('counts only accepted emails and continues past unreadable envelopes or failed sends', async () => {
    seed('parallel', { signing_mode: 'parallel' });
    io.details.mockRejectedValueOnce(new Error('Unavailable'));
    io.signers.mockResolvedValue([
      signer,
      { ...signer, order: 2, email: 'second@example.com' },
      { ...signer, order: 3, email: 'third@example.com' },
    ]);
    io.send
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const res = await bulk('remind', { envelopeIds: ['broken', 'parallel'], dryRun: false });
    expect(await res.json()).toMatchObject({
      totalRemindersSent: 1,
      totalPendingSigners: 3,
      results: [{ error: 'Unavailable' }, { remindersSent: 1 }],
    });
    expect(io.send).toHaveBeenLastCalledWith(
      expect.objectContaining({
        signerEmail: 'third@example.com',
        signingUrl: 'https://www.navigatewealth.co/sign?token=test',
      }),
    );
    expect(io.record.mock.lastCall![0]).toMatchObject({
      action: 'esign_bulk_remind',
      metadata: { envelopeCount: 2, totalRemindersSent: 1 },
    });
  });

  it('counts somebody as invited once a reminder to several documents reaches them', async () => {
    const waiting = (id: string) => ({
      ...signer,
      id,
      status: 'pending',
      email: id + '@example.com',
    });
    seed('parallel', { signing_mode: 'parallel' });
    const people = ['refused', 'reached'].map(waiting);
    people.forEach((person) => kvStore.set(keys.PREFIX_SIGNER + person.id, person));
    io.signers.mockResolvedValue(people);
    io.send.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await bulk('remind', { envelopeIds: ['parallel'], dryRun: false });
    expect(kvStore.get(keys.PREFIX_SIGNER + 'refused')).toEqual(people[0]);
    expect(kvStore.get(keys.PREFIX_SIGNER + 'reached')).toEqual({
      ...people[1],
      status: 'sent',
      invite_sent_at: ago(0),
    });
  });

  it('previews voids and audits only successful changes with the supplied reason', async () => {
    const envelopeIds = ['ready', 'closed'];
    const preview = await bulk('void', { envelopeIds });
    expect(await preview.json()).toMatchObject({ dryRun: true, voidedCount: 1 });
    expect(io.update).not.toHaveBeenCalled();
    expect(io.audit).not.toHaveBeenCalled();
    expect(io.record).not.toHaveBeenCalled();
    io.details.mockRejectedValueOnce(new Error('Unavailable'));
    const res = await bulk('void', {
      envelopeIds: ['broken', ...envelopeIds],
      dryRun: false,
      reason: 'Duplicate',
    });
    expect(await res.json()).toMatchObject({
      voidedCount: 1,
      results: [{ error: 'Unavailable' }, { voided: true }, { voided: false }],
    });
    expect(io.update).toHaveBeenCalledExactlyOnceWith(
      'ready',
      'voided',
      { voided_at: ago(0), void_reason: 'Duplicate' },
      ['sent', 'viewed', 'partially_signed'],
    );
    expect(io.audit.mock.lastCall![0]).toMatchObject({
      envelopeId: 'ready',
      action: 'envelope_voided_bulk',
      metadata: { reason: 'Duplicate', previousStatus: 'sent' },
    });
    expect(io.record.mock.lastCall![0]).toMatchObject({
      severity: 'critical',
      metadata: { voidedCount: 1, envelopeCount: 3 },
    });
  });
});

describe.each(['expiry', 'reminder'] as const)('%s maintenance', (kind) => {
  const path = '/maintenance/' + kind + '-sweep';
  const cron = (token: string) =>
    ops.request('/cron/' + kind + '-sweep', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
    });
  const result = { scannedCount: 3, errors: [{ error: 'Offline' }], durationMs: 8 };
  const sweep = io[kind];

  it('defaults manual runs to previews even on malformed JSON and audits explicit execution', async () => {
    sweep.mockResolvedValue(result);
    for (const raw of ['{', '{}', '{"dryRun":false}']) {
      const res = await request(ops, path, { method: 'POST', raw });
      const preview = !raw.includes('false');
      expect(await res.json()).toEqual({ success: true, ...result });
      expect(sweep).toHaveBeenLastCalledWith(preview);
      expect(io.audit.mock.lastCall![0]).toMatchObject({
        actorId: 'staff',
        action: kind + '_sweep_' + (preview ? 'preview' : 'applied'),
        metadata: { scannedCount: 3, errorCount: 1 },
      });
    }
  });

  it('requires scheduled credentials, records a system audit and reports failures', async () => {
    expect((await cron('wrong')).status).toBe(401);
    expect(sweep).not.toHaveBeenCalled();
    sweep.mockResolvedValueOnce(result).mockRejectedValueOnce(new Error('Try later'));
    expect((await cron('fixture')).status).toBe(200);
    expect(sweep).toHaveBeenCalledExactlyOnceWith(false);
    expect(io.audit.mock.lastCall![0]).toMatchObject({
      actorType: 'system',
      action: kind + '_sweep_cron',
    });
    const failed = await cron('fixture');
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: 'Try later' });
    expect(io.audit).toHaveBeenCalledTimes(1);
  });
});

describe('recovery bin', () => {
  const restore = (id: string) =>
    request(admin, '/recovery-bin/' + id + '/restore', { method: 'POST' });
  const purge = (id: string) => request(admin, '/recovery-bin/' + id, { method: 'DELETE' });

  it('lists only this firm’s deleted records newest first and restores with an audit trail', async () => {
    seed('other', { firm_id: 'other', deleted_at: ago(1) });
    seed('old', { deleted_at: ago(4) });
    seed('new', { deleted_at: ago(2), deleted_by: 'admin', delete_reason: 'discard' });
    seed('active');
    kvStore.set(keys.envelopeFields('old'), ['field']);
    const list = await request(admin, '/recovery-bin');
    expect(await list.json()).toMatchObject({
      retention_days: 90,
      envelopes: [{ id: 'new' }, { id: 'old' }],
    });
    expect((await restore('other')).status).toBe(403);
    expect((await restore('unknown')).status).toBe(404);
    expect((await restore('new')).status).toBe(200);
    const record = kvStore.get(keys.envelope('new'));
    expect(record).toMatchObject({ restored_by: 'staff', restored_at: ago(0) });
    for (const key of ['deleted_at', 'deleted_by', 'delete_reason'])
      expect(record).not.toHaveProperty(key);
    expect((await restore('new')).status).toBe(400);
    expect(io.audit.mock.lastCall![0]).toMatchObject({ action: 'restored', envelopeId: 'new' });
    expect(io.record).toHaveBeenCalledTimes(1);
  });

  it('removes related records and only the purged client index entry, and refuses live or foreign records', async () => {
    seed('live');
    seed('foreign', { firm_id: 'other', deleted_at: ago(1) });
    expect((await purge('foreign')).status).toBe(403);
    expect((await purge('live')).status).toBe(400);
    const untouched = new Map(kvStore);
    seed('old', { deleted_at: ago(5), client_id: 'client' });
    const index = keys.clientEnvelopes('client');
    kvStore.set(index, ['live', 'old']);
    kvStore.set(keys.envelopeSigners('old'), ['signer', 'absent']);
    kvStore.set(keys.PREFIX_SIGNER + 'signer', { access_token: 'token' });
    kvStore.set(keys.signerToken('token'), 'signer');
    kvStore.set(keys.envelopeFields('old'), ['field', null]);
    kvStore.set(keys.field('field'), { id: 'field' });
    kvStore.set(keys.envelopeAudit('old'), ['audit']);
    kvStore.set(keys.PREFIX_AUDIT + 'audit', { id: 'audit' });
    kvStore.set(keys.envelopeDocuments('old'), [{ document_id: 'a' }, { document_id: 'b' }]);
    for (const id of ['a', 'b']) kvStore.set(keys.envelopeDocumentManifest('old', id), {});
    kvStore.set(keys.envelopeAttachments('old'), []);
    expect((await purge('old')).status).toBe(200);
    expect(kvStore).toEqual(untouched.set(index, ['live']));
    expect(await (await purge('old')).json()).toMatchObject({ already: true });
    expect(io.record.mock.lastCall![0]).toMatchObject({
      entityId: 'old',
      action: 'esign_envelope_purged',
      severity: 'critical',
    });
  });

  /** The store as it is, but these keys cannot be deleted for now. */
  const cannotDelete = (...stuck: string[]) => {
    const del = vi.mocked(kv.del).getMockImplementation()!;
    vi.mocked(kv.del).mockImplementation(async (key) => {
      if (stuck.includes(key)) throw new Error('Not just now');
      return del(key);
    });
    return () => vi.mocked(kv.del).mockImplementation(del);
  };

  it.each([
    ['a signer', keys.PREFIX_SIGNER + 'signer'],
    ['a line of the audit trail', keys.PREFIX_AUDIT + 'audit'],
    ['the document itself', keys.envelope('old')],
  ])(
    'says so when %s could not be deleted, and takes the rest when asked again',
    async (_, key) => {
      seed('old', { deleted_at: ago(5) });
      kvStore.set(keys.envelopeSigners('old'), ['signer']);
      kvStore.set(keys.PREFIX_SIGNER + 'signer', { access_token: 'token' });
      kvStore.set(keys.signerToken('token'), 'signer');
      kvStore.set(keys.envelopeAudit('old'), ['audit']);
      kvStore.set(keys.PREFIX_AUDIT + 'audit', { id: 'audit' });
      const itWorksAgain = cannotDelete(key);

      const refused = await purge('old');
      expect(refused.status).toBe(500);
      expect(await refused.json()).toEqual({ error: 'Not just now' });
      expect(io.record).not.toHaveBeenCalled();
      const bin = await (await request(admin, '/recovery-bin')).json();
      expect(bin.envelopes).toMatchObject([{ id: 'old' }]);

      itWorksAgain();
      expect((await purge('old')).status).toBe(200);
      expect([...kvStore.keys()]).toEqual([]);
    },
  );

  it('goes on with the others when one cannot be deleted, and counts it', async () => {
    seed('stuck', { deleted_at: ago(100) });
    seed('next', { deleted_at: ago(95) });
    cannotDelete(keys.envelope('stuck'));
    const res = await request(admin, '/maintenance/recovery-sweep', { method: 'POST' });
    expect(await res.json()).toMatchObject({ purgedCount: 1, failedCount: 1 });
    expect([...kvStore.keys()]).toEqual([keys.envelope('stuck')]);
  });

  it('purges at the 90-day boundary and leaves invalid or recent dates untouched', async () => {
    seed('cutoff', { deleted_at: ago(90) });
    seed('missing');
    seed('recent', { deleted_at: ago(89) });
    seed('invalid', { deleted_at: 'invalid' });
    kvStore.set(keys.envelopeAudit('recent'), []);
    const res = await request(admin, '/maintenance/recovery-sweep', { method: 'POST' });
    expect(await res.json()).toMatchObject({ scannedCount: 4, purgedCount: 1 });
    expect(kvStore.has(keys.envelope('cutoff'))).toBe(false);
    for (const id of ['missing', 'recent', 'invalid'])
      expect(kvStore.has(keys.envelope(id))).toBe(true);
  });
});

describe('signing page branding', () => {
  const save = (body: unknown) => request(admin, '/branding', { method: 'PUT', body });

  it.each([
    ['logo_url', 'http://example.com/logo.png'],
    ['accent_hex', '#001'],
    ['support_email', 'invalid'],
  ])('rejects invalid %s without replacing the active configuration', async (field, value) => {
    const key = keys.firmBranding('our');
    kvStore.set(key, { display_name: 'Original' });
    const res = await save({ [field]: value });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringContaining(field) });
    expect(kvStore.get(key)).toEqual({ display_name: 'Original' });
  });

  it('limits public branding to normalised signer-facing fields and supports clearing it', async () => {
    const contact = { logo_url: 'https://example.com/logo', support_email: 'support@example.com' };
    const response = await save({
      ...contact,
      display_name: ' Example ',
      accent_hex: '#0033AA',
      firm_id: 'other',
    });
    const { branding } = await response.json();
    expect(branding.firm_id).toBe('our');
    expect(toPublicBranding(branding)).toEqual({
      ...contact,
      display_name: 'Example',
      accent_hex: '#0033aa',
    });
    expect(kvStore.has(keys.firmBranding('other'))).toBe(false);
    const empty = await save({});
    expect(toPublicBranding((await empty.json()).branding)).toBeNull();
    await request(admin, '/branding', { method: 'DELETE' });
    const cleared = await request(admin, '/branding');
    expect(await cleared.json()).toEqual({ branding: null });
  });
});
