import { Hono } from 'npm:hono';
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { EsignKeys as keys } from '../esign-keys.ts';
import { getAuditTrail, getSignerByToken } from '../esign-services.ts';
import { get } from '../kv_store.tsx';
import lifecycle from '../esign-sender-lifecycle-routes.ts';
import downloads from '../esign-sender-download-routes.ts';
import audit from '../esign-sender-audit-routes.ts';

// Keep ownership checks, signer turn order, token rotation and audit writes real.
const io = vi.hoisted(() => ({
  sendRecallNotification: vi.fn(),
  sendSigningReminder: vi.fn(),
  enqueue: vi.fn(),
  emitWebhookEvent: vi.fn(),
  downloadDocument: vi.fn(),
  burnIn: vi.fn(),
  mergeCertificate: vi.fn(),
  generateCompletionCertificate: vi.fn(),
  buildEvidencePack: vi.fn(),
  getCertificate: vi.fn(),
  pass: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => ({
  AuthError: class extends Error {},
  requireAdmin: io.pass(),
  getAuthContext: () => ({ user: { id: 'sender', app_metadata: { firm_id: 'ours' } } }),
}));
vi.mock('../idempotency.ts', () => ({ requireIdempotency: io.pass }));
vi.mock('../esign-rate-limit.ts', () => ({ rateLimit: io.pass }));
vi.mock('../esign-postgres-repo.ts', () => ({ esignPgRepo: { insertAudit: vi.fn() } }));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: async () => {} } }));
vi.mock('../api-key-service.ts', () => ({ resolveApiKey: vi.fn() }));
vi.mock('../email-service.ts', () => io);
vi.mock('../webhook-service.ts', () => io);
vi.mock('../esign-inapp-notifications.ts', () => io);
vi.mock('../esign-storage.ts', () => ({
  ...io,
  getDocumentUrl: (p: string) => 'doc/' + p,
  getCertificateUrl: (p: string) => 'cert/' + p,
}));
vi.mock('../esign-pdf.service.ts', () => ({ PDFService: io }));
vi.mock('../esign-certificates.ts', () => io);
vi.mock('../esign-evidence-export.ts', () => io);

const app = new Hono().route('/', lifecycle).route('/', downloads).route('/', audit);
const key = keys.envelope('e');
const doc = keys.PREFIX_DOCUMENT + 'd';
const mode = { signing_mode: 'parallel' };
const stored = { signed_document_path: 'signed' };
const original = { storage_path: 'source', original_filename: 'offer.pdf' };
const envelope = { id: 'e', firm_id: 'ours', document_id: 'd', title: 'Offer' };
function seed(status: string, extra = {}) {
  kvStore.set(key, { ...envelope, status, ...extra });
}
function recipients(...states: string[]) {
  kvStore.set(keys.envelopeSigners('e'), states);
  states.forEach((id, i) => {
    const kind = id === 'cc' ? 'cc' : 'signer';
    const signer = { id, kind, email: id + '@example.test', envelope_id: 'e', order: i + 1 };
    const status = id === 'cc' ? 'sent' : id;
    const access_token = 'old-' + id;
    kvStore.set(keys.PREFIX_SIGNER + id, { ...signer, status, access_token });
    kvStore.set(keys.signerToken(access_token), id);
  });
}
async function call(route: string, status = 200, method = 'GET', body?: unknown) {
  const res = await request(app, '/envelopes/e' + route, { method, body });
  expect(res.status, route).toBe(status);
  return res;
}
const json = async (...args: Parameters<typeof call>) => (await call(...args)).json();
const remind = (status = 200) => call('/remind', status, 'POST');
beforeEach(() => {
  vi.resetAllMocks();
  kvStore.clear();
  seed('sent');
});

const reads = [
  '/download',
  '/audit',
  '/document',
  '/certificate',
  '/audit/export',
  '/evidence-pack',
  '/reminder-config',
];
it.each([
  ...reads.map((route) => ['GET', route]),
  ['DELETE', ''],
  ['POST', '/recall'],
  ['POST', '/remind'],
  ['PUT', '/reminder-config'],
  ['PATCH', '/signing-mode'],
])('%s %s rejects foreign, missing and unreadable envelopes', async (method, route) => {
  const body = ['POST', 'PUT', 'PATCH'].includes(method) ? mode : undefined;
  seed('sent', { firm_id: 'theirs' });
  expect(await json(route, 403, method, body)).toEqual({ error: 'Forbidden' });
  expect(kvStore.get(key)).toMatchObject({ status: 'sent', firm_id: 'theirs' });
  kvStore.clear();
  await call(route, method === 'DELETE' ? 200 : 404, method, body);
  vi.mocked(get).mockRejectedValueOnce(new Error('KV unavailable'));
  await call(route, 500, method, body);
  expect(kvStore.size).toBe(0);
  expect(io.downloadDocument).not.toHaveBeenCalled();
});

it('never discards completed or partially executed envelopes', async () => {
  seed('completed');
  await call('', 400, 'DELETE');
  seed('viewed', { created_by_user_id: 'sender' });
  recipients('signed');
  await call('', 400, 'DELETE');
  expect(kvStore.get(key)).not.toHaveProperty('deleted_at');
  await call('/recall', 200, 'POST', {});
  expect(kvStore.get(key)).toMatchObject({ status: 'voided', void_reason: 'Recalled by admin' });
});

it.each(['sent', 'viewed', 'draft'])('discards %s only once', async (status) => {
  seed(status);
  recipients('pending', 'viewed');
  io.sendRecallNotification.mockRejectedValueOnce(new Error('mail offline'));
  const route = status === 'draft' ? '' : '?reason=replaced';
  const count = status === 'draft' ? 0 : 2;
  const result = await json(route, 200, 'DELETE');
  expect(result).toMatchObject({ recovery_window_days: 90, notifiedSigners: count });
  const reason = count ? 'replaced' : 'Discarded by admin';
  expect(kvStore.get(key)).toMatchObject({ deleted_by: 'sender', delete_reason: reason });
  expect(await json('', 200, 'DELETE')).toMatchObject({ already: true });
  expect(io.sendRecallNotification).toHaveBeenCalledTimes(count);
  expect(await getSignerByToken('old-pending')).toEqual(
    count ? null : expect.objectContaining({ id: 'pending' }),
  );
});

it('recalls pending invitations, preserves completed signatures and notifies the sender', async () => {
  seed('partially_signed', { created_by_user_id: 'owner' });
  recipients('signed', 'sent', 'viewed', 'pending');
  io.sendRecallNotification.mockRejectedValueOnce(new Error('mail offline'));
  const reason = 'Incorrect date';
  const { envelope } = await json('/recall', 200, 'POST', { reason });
  expect(envelope).toMatchObject({ status: 'voided', void_reason: reason });
  const statuses = envelope.signers.map((s: { status: string }) => s.status);
  expect(statuses).toEqual(['signed', 'declined', 'declined', 'declined']);
  expect(await getSignerByToken('old-sent')).toBeNull();
  expect(io.sendRecallNotification).toHaveBeenCalledTimes(4);
  expect(io.enqueue.mock.calls[0][0]).toMatchObject({ userId: 'owner', metadata: { reason } });
  expect(io.emitWebhookEvent.mock.calls[0][0].payload).toMatchObject({ signer_count: 4, reason });
  await call('/recall', 400, 'POST', {});
  await remind(400);
});

it('only reminds the next eligible signer and uses the newly issued link', async () => {
  recipients('signed', 'cc');
  await remind(400);
  recipients('signed', 'cc', 'sent', 'pending');
  io.sendSigningReminder.mockResolvedValue(true);
  await remind();
  expect(io.sendSigningReminder).toHaveBeenCalledTimes(1);
  const { signingUrl, signerEmail } = io.sendSigningReminder.mock.calls[0][0];
  expect(signerEmail).toBe('sent@example.test');
  const token = new URL(signingUrl).searchParams.get('token')!;
  expect(await getSignerByToken(token)).toMatchObject({ id: 'sent' });
  expect(await getSignerByToken('old-sent')).toBeNull();
});

it('counts and audits only accepted reminders when delivery partially fails', async () => {
  seed('sent', mode);
  recipients('pending', 'viewed', 'sent');
  io.sendSigningReminder
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue(true);
  const sent = await (await remind()).json();
  expect(sent).toMatchObject({ totalReminders: 1, remindersSent: [{ signerId: 'sent' }] });
  const events = (await getAuditTrail('e')).filter((e) => e.action === 'reminder_sent');
  expect(events).toMatchObject([{ email: 'sent@example.test' }]);
});

it('preserves omitted reminder settings and normalises the escalation schedule', async () => {
  const route = '/reminder-config';
  const config = {
    auto_remind: false,
    schedule: 'fixed',
    remind_interval_days: 5,
    max_reminders: 0,
  };
  const update = { ...config, remind_before_expiry_days: 1, escalation_offsets_days: [7, 0, 2] };
  await call(route, 200, 'PUT', update);
  await call(route, 200, 'PUT', { schedule: null, escalation_offsets_days: 'invalid' });
  expect(await json(route)).toEqual({ config: { ...update, escalation_offsets_days: [2, 7] } });
});

it('changes mode on active invitations only and records the transition', async () => {
  const patch = (body: unknown, status = 400) => call('/signing-mode', status, 'PATCH', body);
  await patch({});
  await patch({ signing_mode: 'custom' });
  seed('completed');
  await patch(mode);
  seed('sent', { signing_mode: 'sequential' });
  await patch(mode, 200);
  expect(kvStore.get(key)).toMatchObject({ ...mode, status: 'sent' });
  const change = (await getAuditTrail('e')).find((e) => e.action === 'signing_mode_changed');
  expect(change?.metadata).toEqual({ from: 'sequential', to: 'parallel' });
});

it('rejects incomplete downloads and distinguishes missing source, storage and rendering failures', async () => {
  await call('/download', 400);
  seed('completed');
  await call('/download', 404);
  await call('/document', 404);
  kvStore.set(doc, original);
  expect(await json('/document')).toEqual({ url: 'doc/source' });
  await call('/download', 500);
  io.downloadDocument.mockResolvedValue('source');
  io.burnIn.mockRejectedValueOnce(new Error('invalid PDF'));
  expect((await json('/download', 500)).error).toBe('Failed to generate signed PDF');
});

it('prefers the signed artifact, falling back to burn-in and optional certificate merging', async () => {
  seed('completed', stored);
  async function check(bytes: string, name = 'signed_document.pdf') {
    const res = await call('/download');
    expect(res.headers.get('content-disposition')).toContain(name);
    expect(await res.text()).toBe(bytes);
  }
  io.downloadDocument.mockImplementation((p: string) => p);
  await check('signed');
  kvStore.set(doc, original);
  await check('signed', 'offer_signed.pdf');
  expect(io.burnIn).not.toHaveBeenCalled();
  io.downloadDocument.mockImplementation((p: string) => (p === 'signed' ? null : p));
  io.burnIn.mockResolvedValue({ pdfBuffer: 'burned' });
  io.generateCompletionCertificate.mockResolvedValueOnce({ pdfBuffer: 'cert' });
  io.generateCompletionCertificate.mockRejectedValueOnce(new Error()).mockResolvedValue({});
  io.mergeCertificate.mockResolvedValue('merged');
  await check('merged', 'offer_signed.pdf');
  expect(io.burnIn).toHaveBeenCalledWith('source', [], []);
  expect(io.mergeCertificate).toHaveBeenCalledWith('burned', 'cert');
  kvStore.set(doc, { storage_path: 'source' });
  await check('burned');
  await check('burned');
});

it('exports the certificate and non-cacheable evidence pack with an audit entry', async () => {
  seed('completed');
  io.getCertificate.mockResolvedValueOnce({ exists: false });
  await call('/certificate', 404);
  io.getCertificate.mockResolvedValue({ exists: true, storagePath: 'proof' });
  expect(await json('/certificate')).toMatchObject({ url: 'cert/proof' });
  await call('/evidence-pack', 404);
  io.buildEvidencePack.mockResolvedValue({ filename: 'proof.zip', zip: Uint8Array.of(80, 75) });
  const res = await call('/evidence-pack');
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.text()).toBe('PK');
  const metadata = { bytes: 2, filename: 'proof.zip' };
  const { events } = await json('/audit');
  expect(events).toMatchObject([{ action: 'evidence_pack_exported', metadata }]);
});

it('exports chronological CSV with legacy timestamps and escaped metadata', async () => {
  await call('/audit/export', 404);
  kvStore.set(keys.envelopeAudit('e'), ['a', 'b', 'c']);
  const actor = { actor_type: 'sender', email: 'a@example.test', ip: '127.0.0.1' };
  const row = { envelope_id: 'e' };
  const first = {
    ...row,
    ...actor,
    at: '2025',
    action: 'invitation_sent',
    metadata: { copies: 2 },
  };
  kvStore.set(keys.PREFIX_AUDIT + 'a', first);
  kvStore.set(keys.PREFIX_AUDIT + 'b', { ...row, created_at: '2024' });
  kvStore.set(keys.PREFIX_AUDIT + 'c', row);
  const csv = await (await call('/audit/export')).text();
  expect(csv.split('\n').slice(1)).toEqual([
    '"","","","","",""',
    '"2024","","","","",""',
    '"2025","INVITATION SENT","sender","a@example.test","127.0.0.1","{""copies"":2}"',
  ]);
});
