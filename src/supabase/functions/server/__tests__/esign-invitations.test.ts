/**
 * Who is invited to sign, when, and what shows that they opened the document.
 *
 * The routes, the signer records and the activity log are the real ones; only
 * the email, the text message and the stored files are stand-ins.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});

const io = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  sendInviteSms: vi.fn(),
  emitWebhookEvent: vi.fn(),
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
  getAuthContext: () => ({
    user: { id: 'sender', email: 'adviser@example.test', app_metadata: { firm_id: 'ours' } },
  }),
}));
vi.mock('../idempotency.ts', () => ({ requireIdempotency: io.pass }));
vi.mock('../esign-rate-limit.ts', () => ({ rateLimit: io.pass }));
vi.mock('../esign-postgres-repo.ts', () => ({
  esignPgRepo: new Proxy({}, { get: () => vi.fn(async () => undefined) }),
  dualWriteEnabled: false,
}));
vi.mock('../esign-storage.ts', () => ({
  getDocumentUrl: async (path: string) => `https://files.test/${path}`,
  initializeStorageBuckets: vi.fn(),
  downloadDocument: vi.fn(),
  calculateHash: vi.fn(),
}));
vi.mock('../email-service.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../email-service.ts')>()),
  sendEmail: io.sendEmail,
}));
vi.mock('../sms-service.ts', () => ({ sendInviteSms: io.sendInviteSms, sendOtpSms: vi.fn() }));
vi.mock('../webhook-service.ts', () => ({ emitWebhookEvent: io.emitWebhookEvent }));
vi.mock('../esign-inapp-notifications.ts', () => ({ enqueue: vi.fn() }));
vi.mock('../esign-completion-queue.ts', () => ({
  kickCompletionDrain: vi.fn(),
  enqueueCompletion: vi.fn(async () => undefined),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: { admin: { getUserById: async () => ({ data: { user: null } }) } },
    rpc: async () => ({
      data: { allowed: true, remaining: 100, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
  }),
}));

import { Hono } from 'npm:hono';
import type { EsignSigner } from '../esign-types.ts';
import { EsignKeys } from '../esign-keys.ts';
import { getAuditTrail } from '../esign-services.ts';
import { nextInLine } from '../esign-invitations.ts';
import { signerRecords } from '../repositories/esign-signers-repository.ts';
import { get, setIfFieldEquals } from '../kv_store.tsx';
import { kvStore, request } from './helpers/contract-harness.ts';
import accessRoutes from '../esign-signer-access-routes.ts';
import submitRoutes from '../esign-signer-submit-routes.ts';
import orderRoutes from '../esign-sender-download-routes.ts';

const app = new Hono().route('/', accessRoutes).route('/', submitRoutes).route('/', orderRoutes);
const ENVELOPE = 'e';
const NAMES = ['Thandi', 'Sipho', 'Copy', 'Lerato'];
const signerKey = (n: number) => EsignKeys.PREFIX_SIGNER + `s${n}`;
const signer = (n: number) => kvStore.get(signerKey(n)) as EsignSigner;
const envelope = () => kvStore.get(EsignKeys.envelope(ENVELOPE)) as Record<string, unknown>;

/** A document that is signed one after the other: Thandi, Sipho, a copy, Lerato. */
function seed(fields: Record<string, unknown> = {}, signers: Record<number, object> = {}) {
  kvStore.clear();
  kvStore.set(EsignKeys.envelope(ENVELOPE), {
    id: ENVELOPE,
    firm_id: 'ours',
    title: 'Mandate',
    message: 'Please sign before Friday',
    status: 'sent',
    signing_mode: 'sequential',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    document_id: 'd',
    ...fields,
  });
  kvStore.set(EsignKeys.PREFIX_DOCUMENT + 'd', { id: 'd', storage_path: 'mandate.pdf' });
  kvStore.set(EsignKeys.envelopeFields(ENVELOPE), []);
  kvStore.set(
    EsignKeys.envelopeSigners(ENVELOPE),
    NAMES.map((_, i) => `s${i + 1}`),
  );
  NAMES.forEach((name, i) => {
    const n = i + 1;
    kvStore.set(signerKey(n), {
      id: `s${n}`,
      envelope_id: ENVELOPE,
      name,
      email: `${name.toLowerCase()}@example.test`,
      kind: name === 'Copy' ? 'cc' : 'signer',
      status: n === 1 ? 'sent' : 'pending',
      order: n,
      requires_otp: false,
      access_token: `link-${n}`,
      ...signers[n],
    });
    kvStore.set(EsignKeys.signerToken(`link-${n}`), `s${n}`);
  });
}

const post = (path: string, body: object) =>
  request(app, path, { method: 'POST', auth: false, body });
const open = (n: number) => post('/signer/validate', { access_token: `link-${n}` });
const sign = (n: number) =>
  post('/signer/submit', { access_token: `link-${n}`, signature_data: [] });
const setOrder = (signing_mode: string) =>
  request(app, `/envelopes/${ENVELOPE}/signing-mode`, { method: 'PATCH', body: { signing_mode } });
const written = () =>
  io.sendEmail.mock.calls.map(([m]) => m).filter((m) => m.kind === 'esign_invitation');
const invitedPeople = () => written().map((m) => m.to);
const actions = async () => (await getAuditTrail(ENVELOPE)).map((event) => event.action);

beforeEach(() => {
  vi.clearAllMocks();
  io.sendEmail.mockResolvedValue(true);
  io.sendInviteSms.mockResolvedValue({ delivered: true, provider: 'test', messageId: 'sms-1' });
  seed();
});

describe('opening the document', () => {
  it('is recorded once, for a signer who needs no code', async () => {
    const session = await (await open(1)).json();
    expect(session.document_url).toBe('https://files.test/mandate.pdf');
    const first = signer(1);
    expect(first).toMatchObject({ status: 'viewed', viewed_at: expect.any(String) });

    await open(1);
    expect(signer(1)).toEqual(first);
    const opened = (await getAuditTrail(ENVELOPE)).filter((event) => event.action === 'viewed');
    expect(opened).toMatchObject([
      { actor_type: 'signer', actor_id: 's1', email: 'thandi@example.test' },
    ]);
    expect(io.emitWebhookEvent.mock.calls).toMatchObject([
      [{ firmId: 'ours', eventType: 'signer.viewed', envelopeId: ENVELOPE }],
    ]);
  });

  it('does not count before it is their turn', async () => {
    expect(await (await open(2)).json()).toMatchObject({ is_turn: false });
    expect(signer(2)).not.toHaveProperty('viewed_at');
    expect(await actions()).toEqual([]);
  });

  it('never puts back a signature that was stored at the same moment', async () => {
    const before = signer(1);
    kvStore.set(signerKey(1), { ...before, status: 'signed', signed_at: 'now' });
    vi.mocked(get).mockResolvedValueOnce(before);
    expect(await signerRecords.opened('s1', '2026-12-27T10:00:00Z')).toBeNull();
    expect(signer(1)).toMatchObject({ status: 'signed', signed_at: 'now' });
    expect(signer(1)).not.toHaveProperty('viewed_at');
  });

  it('still shows the document when it cannot be recorded', async () => {
    vi.mocked(setIfFieldEquals).mockRejectedValueOnce(new Error('KV unavailable'));
    const response = await open(1);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ document_url: 'https://files.test/mandate.pdf' });
  });
});

describe('changing the order of a document that was sent', () => {
  it('invites everybody who was still waiting, once', async () => {
    const answer = await (await setOrder('parallel')).json();
    expect(answer).toEqual({ success: true, signing_mode: 'parallel', invited: 2, refused: [] });
    expect(invitedPeople()).toEqual(['sipho@example.test', 'lerato@example.test']);
    expect(written()[0].text).toContain('Please sign before Friday');
    expect(written()[0].text).toContain('https://www.navigatewealth.co/sign?token=link-2');
    expect([1, 2, 3, 4].map((n) => signer(n).status)).toEqual(['sent', 'sent', 'pending', 'sent']);
    expect(await actions()).toEqual(
      expect.arrayContaining(['signing_mode_changed', 'invite_sent', 'signer_status_changed']),
    );
    // Now it is anybody's turn, and nobody is written to twice.
    expect(await (await open(4)).json()).toMatchObject({ is_turn: true });
    expect(await (await setOrder('parallel')).json()).toMatchObject({ invited: 0 });
    expect(written()).toHaveLength(2);
  });

  it('names who could not be emailed, and leaves them without an invitation', async () => {
    io.sendEmail.mockResolvedValueOnce(false);
    expect(await (await setOrder('parallel')).json()).toMatchObject({
      invited: 1,
      refused: ['Sipho'],
    });
    expect(signer(2)).toMatchObject({ status: 'pending' });
    expect(signer(2)).not.toHaveProperty('invite_sent_at');
    expect(await actions()).toContain('invite_send_failed');
  });

  it('writes to nobody while the document is a draft', async () => {
    seed({ status: 'draft', signing_mode: undefined }, { 1: { status: 'pending' } });
    expect(await (await setOrder('parallel')).json()).toMatchObject({ invited: 0 });
    expect(envelope()).toMatchObject({ status: 'draft', signing_mode: 'parallel' });
    expect(written()).toEqual([]);
  });

  it('refuses when the first signature came in at the same moment', async () => {
    const before = envelope();
    kvStore.set(EsignKeys.envelope(ENVELOPE), { ...before, status: 'partially_signed' });
    vi.mocked(get).mockResolvedValueOnce(before);
    expect((await setOrder('parallel')).status).toBe(409);
    expect(envelope()).toMatchObject({ status: 'partially_signed', signing_mode: 'sequential' });
    expect(written()).toEqual([]);
  });
});

describe('signing one after the other', () => {
  it('invites the next signer, by text message too when they asked for it', async () => {
    seed({}, { 2: { phone: '+27820000000', sms_opt_in: true } });
    expect((await sign(1)).status).toBe(200);
    expect(invitedPeople()).toEqual(['sipho@example.test']);
    expect(signer(2)).toMatchObject({ status: 'sent', invite_sent_at: expect.any(String) });
    expect(io.sendInviteSms).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '+27820000000',
        signingUrl: 'https://www.navigatewealth.co/sign?token=link-2',
      }),
    );
    expect(await actions()).toContain('invite_sms_sent');
  });

  it('writes again to a signer who was told to wait', async () => {
    // Sent to everybody at once, opened by Sipho, then put in an order.
    seed({ signing_mode: 'parallel' }, { 2: { status: 'sent' }, 4: { status: 'sent' } });
    await open(2);
    await setOrder('sequential');
    expect(await (await open(2)).json()).toMatchObject({ is_turn: false });
    await sign(1);
    expect(invitedPeople()).toEqual(['sipho@example.test']);
    expect(signer(2)).toMatchObject({ status: 'viewed', invite_sent_at: expect.any(String) });
  });

  it('keeps the signature when the next signer cannot be written to', async () => {
    io.sendEmail.mockRejectedValueOnce(new Error('Mail service down'));
    expect(await (await sign(1)).json()).toMatchObject({ signed: true, envelope_complete: false });
    expect(signer(1).status).toBe('signed');
  });

  it('asks everybody in the name of the colleague who sent the document', async () => {
    // The first signer read an email address, the next ones the firm's name.
    const askedBy = async (next: () => Promise<unknown>) => {
      io.sendEmail.mockClear();
      seed({ created_by_user_id: 'sender' });
      await next();
      return written().map((m) => m.text.match(/^(.*) has sent you/m)?.[1]);
    };
    const oneSigns = () => sign(1);
    expect(await askedBy(oneSigns)).toEqual(['Navigate Wealth']);

    const named = (next: () => Promise<unknown>) => async () => {
      kvStore.set('personnel:profile:sender', { firstName: 'Zanele', lastName: 'Dube' });
      await next();
    };
    expect(await askedBy(named(oneSigns))).toEqual(['Zanele Dube']);
    expect(await askedBy(named(() => setOrder('parallel')))).toEqual([
      'Zanele Dube',
      'Zanele Dube',
    ]);
  });

  it('writes to nobody who could sign all along', () => {
    const at = (order: number, status: EsignSigner['status']) => ({ order, status });
    const both = [at(1, 'sent'), at(1, 'signed'), at(2, 'pending')];
    expect(nextInLine(both, both[1])).toBeUndefined();
    const last = [at(1, 'signed'), at(2, 'signed')];
    expect(nextInLine(last, last[1])).toBeUndefined();
  });
});
