/**
 * Two signer-facing regressions found on 2026-11-23.
 *
 * 1. Opening a signing link that needs a one-time PIN never emailed the PIN.
 *    The auto-send sat after an early return taken by exactly those signers,
 *    so every signer had to press "resend".
 * 2. "Download Copy" on the completion screen could never work: the signing
 *    token is rotated on submit. The submit response now carries a
 *    download-only grant, which the download route must accept — and which
 *    must open nothing else.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({
  esignPgRepo: new Proxy({}, { get: () => vi.fn(async () => undefined) }),
  dualWriteEnabled: false,
}));
vi.mock('../esign-storage.ts', () => ({
  uploadAttachment: vi.fn(async () => ({ path: 'uploads/proof.pdf', error: null })),
  initializeStorageBuckets: vi.fn(),
  downloadDocument: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  getDocumentUrl: vi.fn(async (path: string) => `https://signed.test/${path}`),
  calculateHash: vi.fn(async () => 'sha256:test'),
}));
vi.mock('../webhook-service.ts', () => ({ emitWebhookEvent: vi.fn() }));
vi.mock('../esign-inapp-notifications.ts', () => ({ enqueue: vi.fn() }));
const io = vi.hoisted(() => ({
  emails: [] as Array<{ to: string; subject: string; text?: string }>,
  kicks: 0,
}));
vi.mock('../email-service.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../email-service.ts')>()),
  sendEmail: vi.fn(async (m: { to: string; subject: string; text?: string }) => {
    io.emails.push(m);
    return true;
  }),
}));
vi.mock('../sms-service.ts', () => ({
  sendOtpSms: vi.fn(async () => ({ delivered: false })),
  sendInviteSms: vi.fn(async () => true),
}));
vi.mock('../esign-completion-queue.ts', () => ({
  kickCompletionDrain: vi.fn(() => {
    io.kicks += 1;
  }),
  enqueueCompletion: vi.fn(async () => undefined),
}));
vi.mock('../esign-rate-limit.ts', () => ({
  rateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) =>
        token === 'client-session'
          ? { data: { user: { id: 'client-1', email: 'thandi@example.test' } }, error: null }
          : { data: { user: null }, error: { message: 'no' } },
      admin: { getUserById: async () => ({ data: { user: { email: 'sender@example.test' } } }) },
    },
    rpc: async () => ({
      data: { allowed: true, remaining: 100, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
  }),
}));

import { sendEmail } from '../email-service.ts';
import { get } from '../kv_store.tsx';
import { downloadDocument, uploadAttachment } from '../esign-storage.ts';
import { emitWebhookEvent } from '../webhook-service.ts';
import { enqueue } from '../esign-inapp-notifications.ts';
import { getAuditTrail } from '../esign-services.ts';
import { alignFileGlobal, kvStore, multipart, request } from './helpers/contract-harness.ts';
import { EsignKeys } from '../esign-keys.ts';
import { Hono } from 'npm:hono';

const accessRoutes = (await import('../esign-signer-access-routes.ts')).default;
const extrasRoutes = (await import('../esign-signer-extras-routes.ts')).default;
const { issueSignerDownloadGrant, rotateSignerToken } = await import('../esign-services.ts');
const { hardDeleteEnvelope } = await import('../esign-recovery-bin.ts');

const app = new Hono();
app.route('/', accessRoutes);
app.route('/', extrasRoutes);
app.route('/', (await import('../esign-signer-submit-routes.ts')).default);
app.route('/', (await import('../esign-sender-envelope-routes.ts')).default);

const ENV = 'env-otp';
const SIGNER = 'signer-otp';

function seed(envelope: Record<string, unknown> = {}, signer: Record<string, unknown> = {}) {
  kvStore.clear();
  kvStore.set(EsignKeys.envelope(ENV), {
    id: ENV,
    title: 'Record of advice',
    status: 'sent',
    signing_mode: 'parallel',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
    created_at: new Date().toISOString(),
    ...envelope,
  });
  kvStore.set(EsignKeys.envelopeSigners(ENV), [SIGNER]);
  kvStore.set(EsignKeys.envelopeFields(ENV), []);
  kvStore.set(EsignKeys.PREFIX_SIGNER + SIGNER, {
    id: SIGNER,
    envelope_id: ENV,
    name: 'Thandi Mokoena',
    email: 'thandi@example.test',
    status: 'sent',
    order: 1,
    requires_otp: true,
    otp_verified: false,
    access_token: 'tok-live',
    ...signer,
  });
  kvStore.set(EsignKeys.signerToken('tok-live'), SIGNER);
}

const validate = (token = 'tok-live') =>
  app.request('/signer/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ access_token: token }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  io.emails.length = 0;
  io.kicks = 0;
});

describe('opening a link that needs a one-time PIN', () => {
  it('emails the PIN without the signer asking for it', async () => {
    seed();
    const res = await validate();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { missing_factors: string[] }).missing_factors).toContain('otp');

    expect(io.emails).toHaveLength(1);
    expect(io.emails[0].to).toBe('thandi@example.test');
    expect(io.emails[0].subject).toBe('Verification Code: Record of advice');
    expect(kvStore.get(`esign:otp:${SIGNER}`)).toBeTruthy();
  });

  it('does not replace a PIN it sent moments ago when the page is reopened', async () => {
    seed();
    await validate();
    const first = kvStore.get(`esign:otp:${SIGNER}`);
    await validate();
    expect(io.emails).toHaveLength(1);
    expect(kvStore.get(`esign:otp:${SIGNER}`)).toEqual(first);
  });

  it('sends nothing to a signer whose turn has not come', async () => {
    seed({ signing_mode: 'sequential' }, { order: 2 });
    kvStore.set(EsignKeys.envelopeSigners(ENV), ['first', SIGNER]);
    kvStore.set(EsignKeys.PREFIX_SIGNER + 'first', {
      id: 'first',
      envelope_id: ENV,
      name: 'First',
      email: 'first@example.test',
      status: 'sent',
      order: 1,
    });
    await validate();
    expect(io.emails).toHaveLength(0);
  });

  it('sends nothing when no PIN is required', async () => {
    seed({}, { requires_otp: false });
    await validate();
    expect(io.emails).toHaveLength(0);
  });
});

describe('downloading the signed copy after submitting', () => {
  it('accepts the download grant once the signing token has been rotated away', async () => {
    seed({ status: 'completed', signed_document_path: 'completed/env-otp/signed_document.pdf' });
    kvStore.delete(EsignKeys.signerToken('tok-live'));
    const grant = await issueSignerDownloadGrant(SIGNER, ENV);

    const res = await app.request(`/signer/download/${grant}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/pdf');
  });

  it("opens from the client's own list in the portal, long after the signature", async () => {
    seed(
      { status: 'completed', signed_document_path: 'signed/mandate.pdf', firm_id: 'navigate' },
      { status: 'signed' },
    );
    kvStore.set(EsignKeys.signerEmailEnvelopes('thandi@example.test'), [ENV]);
    await rotateSignerToken(SIGNER, 'post_submit');

    const listed = await app.request('/clients/client-1/envelopes', {
      headers: { Authorization: 'Bearer client-session' },
    });
    const { envelopes } = (await listed.json()) as {
      envelopes: { signers: { access_token: string }[] }[];
    };
    const res = await app.request(`/signer/download/${envelopes[0].signers[0].access_token}`);
    expect(res.status).toBe(200);
    expect(vi.mocked(downloadDocument)).toHaveBeenCalledWith('signed/mandate.pdf');
  });

  it('opens a document whose name holds a long dash or a curly apostrophe', async () => {
    seed({ status: 'completed', signed_document_path: 'signed/x.pdf', document_id: 'doc' });
    kvStore.set(EsignKeys.PREFIX_DOCUMENT + 'doc', {
      id: 'doc',
      original_filename: 'Thandi’s mandate – 2026.pdf',
    });
    const res = await app.request('/signer/download/tok-live');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toBe(
      `attachment; filename="Thandi's mandate - 2026_signed.pdf"; filename*=UTF-8''Thandi%E2%80%99s%20mandate%20%E2%80%93%202026_signed.pdf`,
    );
  });

  it('asks the client to wait, and restarts the drain, while the copy is being sealed', async () => {
    seed({ status: 'completing' });
    const grant = await issueSignerDownloadGrant(SIGNER, ENV);

    const res = await app.request(`/signer/download/${grant}`);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'preparing', retryable: true });
    expect(io.kicks).toBe(1);
  });

  it('says so when the signed copy cannot be read, and hands over no unsealed one', async () => {
    seed({ status: 'completed', document_id: 'doc', signed_document_path: 'signed.pdf' });
    kvStore.set(EsignKeys.PREFIX_DOCUMENT + 'doc', { storage_path: 'raw.pdf' });
    vi.mocked(downloadDocument).mockResolvedValueOnce(null);
    const res = await app.request('/signer/download/tok-live');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: expect.stringContaining('try again') });
  });

  it('says that others must still sign', async () => {
    seed();
    const pending = await app.request('/signer/download/tok-live');
    expect(pending.status).toBe(409);
    expect(await pending.json()).toMatchObject({ code: 'not_complete', retryable: false });
    expect(io.kicks).toBe(0);
  });

  it('refuses an expired grant', async () => {
    seed({ status: 'completed', signed_document_path: 'p.pdf' });
    const grant = await issueSignerDownloadGrant(SIGNER, ENV);
    const key = EsignKeys.signerDownloadGrant(grant);
    kvStore.set(key, {
      ...(kvStore.get(key) as object),
      expires_at: new Date(Date.now() - 1000).toISOString(),
    });
    expect((await app.request(`/signer/download/${grant}`)).status).toBe(404);
  });

  it('never calls a good link unknown because it could not be looked up', async () => {
    seed({ status: 'completed', signed_document_path: 'p.pdf' });
    const grant = await issueSignerDownloadGrant(SIGNER, ENV);
    const lost = new Error('connection lost');
    vi.mocked(get).mockRejectedValueOnce(lost);
    const opened = await validate();
    vi.mocked(get).mockResolvedValueOnce(null).mockRejectedValueOnce(lost);
    const downloaded = await app.request(`/signer/download/${grant}`);
    for (const res of [opened, downloaded]) {
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: expect.stringContaining('Please try again') });
    }
  });

  it('does not let the grant reopen the signing session', async () => {
    seed();
    const grant = await issueSignerDownloadGrant(SIGNER, ENV);
    expect((await validate(grant)).status).toBe(404);
  });
});

const post = (action: string, body: Record<string, unknown> = {}) =>
  request(app, '/signer/' + action, {
    method: 'POST',
    auth: false,
    body: { access_token: 'tok-live', ...body },
  });
const signerKey = EsignKeys.PREFIX_SIGNER + SIGNER;
const audit = async (action: string) => (await getAuditTrail(ENV)).find((e) => e.action === action);

/** A signer who has given the code, a moment ago. */
const passed = () => ({ otp_verified: true, otp_verified_at: new Date().toISOString() });

/** The next document is for this person. */
const nextFor = (person: { name: string; email?: string }) =>
  kvStore.set(signerKey, { ...(kvStore.get(signerKey) as object), ...person });
/** The signature and initials the signing page starts with. */
const offered = async () => {
  const { saved_signature, saved_initials } = await (await validate('tok-live')).json();
  return [saved_signature, saved_initials];
};

describe('saved signatures and pauses', () => {
  it('offers somebody what they drew before, however their name and address are typed', async () => {
    seed({}, { ...passed(), name: 'Thandi  MADE-UP ', email: ' Thandi@EXAMPLE.TEST ' });
    const save = (data: Record<string, string>) => post('saved-signature', data);
    expect((await save({ signature: 'image' })).status).toBe(200);
    expect(await offered()).toEqual(['image', null]);
    await save({ initials: 'TM' });
    await save({ signature: 'updated' });
    nextFor({ name: 'Thandi Made-Up', email: 'thandi@example.test' });
    expect(await offered()).toEqual(['updated', 'TM']);
  });

  it('never offers the signature of somebody else with the same address', async () => {
    seed({}, { ...passed(), name: 'Thandi Made-Up' });
    // One kept before the name counted: nobody can tell whose it is.
    kvStore.set('esign:signer-profile:thandi@example.test', { signature: 'whose?' });
    expect(await offered()).toEqual([null, null]);
    await post('saved-signature', { signature: 'hers', initials: 'TM' });
    expect(kvStore.has('esign:signer-profile:thandi@example.test')).toBe(false);

    nextFor({ name: 'Sipho Made-Up' });
    expect(await offered()).toEqual([null, null]);
    await post('saved-signature', { signature: 'his' });
    expect(await offered()).toEqual(['his', null]);
    nextFor({ name: 'Thandi Made-Up' });
    expect(await offered()).toEqual(['hers', 'TM']);
  });

  it.each([
    [{ access_token: 42, initials: 'TM' }, 400],
    [{}, 400],
    [{ access_token: 'expired', signature: 'image' }, 404],
    [{ signature: 'x'.repeat(600001) }, 413],
    [{ initials: 'x'.repeat(600001) }, 413],
  ] as const)(
    'rejects invalid signature request %# without replacing the profile',
    async (body, status) => {
      seed({}, passed());
      await post('saved-signature', { signature: 'original' });
      expect((await post('saved-signature', body)).status).toBe(status);
      expect(await offered()).toEqual(['original', null]);
    },
  );

  it('requires a profile email even for a valid token', async () => {
    seed({}, { ...passed(), email: null });
    const res = await post('saved-signature', { initials: 'TM' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Signer email missing' });
    expect([...kvStore.keys()].filter((key) => key.includes('signer-profile'))).toEqual([]);
  });

  it('records only numeric progress and leaves the signer active', async () => {
    seed();
    expect((await post('pause', { access_token: null })).status).toBe(400);
    expect((await post('pause', { access_token: 'expired' })).status).toBe(404);
    expect(await audit('paused')).toBeUndefined();
    await post('pause', { completed_count: 2, required_count: '3' });
    const event = await audit('paused');
    expect(event?.metadata).toMatchObject({ completedCount: 2, signerId: SIGNER });
    expect(event?.metadata).not.toHaveProperty('requiredCount');
    expect(kvStore.get(signerKey)).toMatchObject({ status: 'sent', access_token: 'tok-live' });
  });
});

describe('attachment fields', () => {
  beforeAll(async () => {
    const originalFile = globalThis.File;
    await alignFileGlobal();
    return () => {
      globalThis.File = originalFile;
    };
  });
  const index = EsignKeys.envelopeAttachments(ENV);
  function upload(fieldId = 'proof', token = 'tok-live', withFile = true) {
    const parts = [
      { name: 'access_token', value: token },
      { name: 'field_id', value: fieldId },
    ];
    const file = { name: 'file', value: '%PDF', filename: 'proof.pdf', type: 'application/pdf' };
    return request(app, '/signer/attachment', {
      method: 'POST',
      auth: false,
      form: multipart(withFile ? [...parts, file] : parts),
    });
  }
  function assign(signer_id = SIGNER, type = 'attachment') {
    kvStore.set(EsignKeys.envelopeFields(ENV), ['proof']);
    kvStore.set(EsignKeys.field('proof'), { id: 'proof', signer_id, type });
  }

  it('refuses invalid forms, inactive signers and mismatched fields before upload', async () => {
    seed({}, passed());
    expect((await upload('proof', '')).status).toBe(400);
    expect((await upload('')).status).toBe(400);
    expect((await upload('proof', 'tok-live', false)).status).toBe(400);
    expect((await upload('proof', 'expired')).status).toBe(404);
    expect((await upload()).status).toBe(404);
    assign(SIGNER, 'text');
    expect((await upload()).status).toBe(400);
    assign('other');
    expect((await upload()).status).toBe(403);
    seed({}, { status: 'signed' });
    expect((await upload()).status).toBe(409);
    expect(uploadAttachment).not.toHaveBeenCalled();
  });

  it.each([SIGNER, 'thandi@example.test'])(
    'indexes the file and stamps the field assigned to %s',
    async (owner) => {
      seed({}, passed());
      assign(owner);
      const res = await upload();
      expect(res.status).toBe(200);
      const { attachmentId } = (await res.json()) as { attachmentId: string };
      expect(uploadAttachment).toHaveBeenCalledWith(
        ENV,
        attachmentId,
        'proof.pdf',
        new Uint8Array([37, 80, 68, 70]),
        'application/pdf',
      );
      expect(kvStore.get(index)).toEqual([
        expect.objectContaining({
          id: attachmentId,
          field_id: 'proof',
          signer_id: SIGNER,
          storage_path: 'uploads/proof.pdf',
          hash: 'sha256:test',
        }),
      ]);
      expect(kvStore.get(EsignKeys.field('proof'))).toMatchObject({
        value: 'attachment:' + attachmentId,
      });
      expect((await audit('attachment_uploaded'))?.metadata).toMatchObject({
        attachmentId,
        size: 4,
      });
    },
  );

  it('leaves the field and index untouched on storage failure', async () => {
    seed({}, passed());
    assign();
    vi.mocked(uploadAttachment).mockResolvedValueOnce({ path: '', error: 'File refused' });
    const res = await upload();
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'File refused' });
    expect(kvStore.has(index)).toBe(false);
    expect(kvStore.get(EsignKeys.field('proof'))).not.toHaveProperty('value');
  });
});

const sender = { created_by_user_id: 'sender', firm_id: 'firm' };
const sign = { signature_data: 'data:image/png;base64,QQ==' };
const nextKey = EsignKeys.PREFIX_SIGNER + 'next';
function addPending(order: number) {
  kvStore.set(EsignKeys.envelopeSigners(ENV), ['next', SIGNER]);
  kvStore.set(nextKey, {
    id: 'next',
    name: 'Lee',
    email: 'lee@example.test',
    order,
    status: 'pending',
    access_token: 'next-token',
  });
}
const digests = () =>
  [...kvStore.keys()].filter((k) => k.startsWith('esign:notify:digest:sender:'));

// Signing uses the link up. Whoever opened it once more, usually to find their
// copy, was told that it had expired and to ask for a new one.
describe('opening the link again after signing', () => {
  const signed = {
    signer_status: 'signed',
    envelope_title: 'Record of advice',
    envelope_status: 'partially_signed',
    signer_language: 'af',
  };
  const signNow = async () => {
    seed(sender, { requires_otp: false, language: 'af' });
    addPending(2);
    expect((await post('submit', sign)).status).toBe(200);
  };

  it('says that they have signed, and nothing else about the document', async () => {
    await signNow();
    const again = await validate();
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(signed);
    // The client portal's link is the renewed one.
    const { access_token } = kvStore.get(signerKey) as { access_token: string };
    expect(await (await validate(access_token)).json()).toEqual(signed);
  });

  it('opens nothing with the used link', async () => {
    await signNow();
    for (const action of ['submit', 'reject', 'resend-otp', 'saved-signature'])
      expect((await post(action, { ...sign, signature: 'x', reason: 'x' })).status).toBe(404);
    expect((await app.request('/signer/download/tok-live')).status).toBe(404);
  });

  it.each([
    ['recalled', { status: 'voided' }],
    ['declined by somebody else', { status: 'declined' }],
    ['deleted', { deleted_at: '2026-12-01T08:00:00Z' }],
  ])('does not vouch for a document that was %s since', async (_what, change) => {
    await signNow();
    const key = EsignKeys.envelope(ENV);
    kvStore.set(key, { ...(kvStore.get(key) as object), ...change });
    expect((await validate()).status).toBe(404);
  });

  it('keeps a link that was replaced without a signature dead', async () => {
    seed();
    await rotateSignerToken(SIGNER, 'reminder');
    expect((await validate()).status).toBe(404);
  });

  it('forgets the link when the document is deleted for good', async () => {
    await signNow();
    const used = () => [...kvStore.keys()].filter((k) => k.startsWith('esign:token-used:'));
    kvStore.set('esign:token-used:other', { signer_id: 's', envelope_id: 'another' });
    await hardDeleteEnvelope(ENV);
    expect(used()).toEqual(['esign:token-used:other']);
  });
});

describe('opening the link of a document that cannot be signed any more', () => {
  it.each([
    ['voided', 'The sender has withdrawn this document'],
    ['declined', 'This document was declined'],
    ['expired', 'The last day to sign this document has passed'],
    ['completed', 'This document can no longer be signed'],
  ])('tells the signer of a %s one why', async (status, why) => {
    seed({ status });
    const answer = await validate();
    expect(answer.status).toBe(410);
    expect(((await answer.json()) as { error: string }).error).toContain(why);
  });

  it('says so when the last day has passed and nothing has marked it yet', async () => {
    seed({ expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(await (await validate()).json()).toEqual({
      error: expect.stringContaining('The last day to sign this document has passed'),
    });
  });
});

describe('signer decisions', () => {
  it.each(['submit', 'reject'])(
    'blocks %s until the signer is verified and it is their turn',
    async (action) => {
      seed();
      expect((await post(action, { ...sign, access_token: 'missing' })).status).toBe(404);
      expect((await post(action, sign)).status).toBe(403);
      expect(kvStore.get(signerKey)).toMatchObject({ status: 'sent' });
      seed({ signing_mode: 'sequential' }, { order: 2, requires_otp: false });
      addPending(1);
      const response = await post(action, sign);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining('turn') });
      expect(kvStore.get(signerKey)).toMatchObject({ status: 'sent' });
      kvStore.delete(EsignKeys.envelope(ENV));
      expect((await post(action, sign)).status).toBe(404);
      expect(emitWebhookEvent).not.toHaveBeenCalled();
      expect(io.emails).toEqual([]);
    },
  );

  it.each([true, false])(
    'records sequential invitation delivery truthfully (sent: %s)',
    async (sent) => {
      seed({ ...sender, signing_mode: 'sequential' }, { requires_otp: false });
      addPending(2);
      vi.mocked(sendEmail).mockResolvedValueOnce(sent);
      const evidence = {
        consent_version: 'v2',
        consent_accepted_at: '2026-04-01T15:00:00Z',
        signature_telemetry: { method: 'draw' },
      };
      const response = await post('submit', { ...sign, ...evidence, signing_reason: ' Approved ' });
      expect(await response.json()).toMatchObject({
        signed: true,
        envelope_complete: false,
        download_token: expect.any(String),
      });
      expect(kvStore.get(signerKey)).toMatchObject({
        ...evidence,
        signing_reason: 'Approved',
        status: 'signed',
      });
      expect(kvStore.has(EsignKeys.signerToken('tok-live'))).toBe(false);
      expect(kvStore.get(EsignKeys.envelope(ENV))).toMatchObject({ status: 'partially_signed' });
      expect(kvStore.get(nextKey)).toMatchObject({ status: sent ? 'sent' : 'pending' });
      expect(await audit(sent ? 'invite_sent' : 'invite_send_failed')).toMatchObject({
        email: 'lee@example.test',
      });
      expect(sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'lee@example.test', kind: 'esign_invitation' }),
      );
      expect(io.emails).toMatchObject([
        { to: 'sender@example.test', subject: expect.stringContaining('1/2') },
      ]);
      expect(emitWebhookEvent).toHaveBeenCalledWith(
        expect.objectContaining({ firmId: 'firm', eventType: 'signer.signed' }),
      );
      expect(io.kicks).toBe(0);
    },
  );

  it.each(['digest', 'off'])(
    'respects %s for parallel progress without inviting a second time',
    async (mode) => {
      seed(sender, { requires_otp: false });
      addPending(2);
      kvStore.set('esign:notify:prefs:sender', { mode });
      expect((await post('submit', sign)).status).toBe(200);
      expect(io.emails).toEqual([]);
      if (mode === 'digest')
        expect(kvStore.get(digests()[0])).toMatchObject({
          event: 'signer.signed',
          envelopeId: ENV,
        });
      else expect(digests()).toEqual([]);
      expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ type: 'signer.signed' }));
    },
  );

  it.each(['off', 'digest', 'completion_only'])(
    'records decline while respecting %s notifications',
    async (mode) => {
      seed(sender, { requires_otp: false });
      kvStore.set('esign:notify:prefs:sender', { mode });
      const reason = mode === 'off' ? undefined : 'Incorrect terms';
      const response = await post('reject', { reason });
      expect(await response.json()).toMatchObject({ rejected: true, envelope_id: ENV });
      expect(kvStore.get(signerKey)).toMatchObject({
        status: 'declined',
        decline_reason: reason ?? 'No reason provided',
      });
      expect(kvStore.get(EsignKeys.envelope(ENV))).toMatchObject({ status: 'declined' });
      expect((await audit('declined'))?.actor_id).toBe(SIGNER);
      expect(io.emails.map((m) => m.to)).toEqual(
        mode === 'completion_only' ? ['sender@example.test'] : [],
      );
      expect(digests()).toHaveLength(mode === 'digest' ? 1 : 0);
      expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ type: 'envelope.declined' }));
      expect(emitWebhookEvent).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'signer.declined' }),
      );
    },
  );
});
