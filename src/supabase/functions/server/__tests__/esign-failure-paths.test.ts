/**
 * An envelope while something goes wrong, or while two things happen at once.
 *
 * The round-trip test follows one envelope that nothing interrupts. These
 * cases hold the moments in between: the signer who asks for the signed copy
 * while it is still being sealed, the sender who recalls the document while
 * the last signature is being saved, the send that could not store its fields.
 *
 * Routes, services and the completion queue are real. Only true IO is
 * replaced: KV (in memory), storage, email, auth, the certificate and the seal.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { Hono } from 'npm:hono';
import {
  alignFileGlobal,
  clone,
  kvStore,
  multipartBinary,
  request,
} from './helpers/contract-harness.ts';
import { EsignKeys as keys } from '../esign-keys.ts';
import { calculateHash, downloadDocument, uploadSignedDocument } from '../esign-storage.ts';
import { enqueue as notifySender } from '../esign-inapp-notifications.ts';
import { emitWebhookEvent } from '../webhook-service.ts';
import * as kv from '../kv_store.tsx';

const io = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
  return {
    emails: [] as Array<{ to: string; subject: string; kind?: string }>,
    /** Runs while the seal is being applied. */
    duringSeal: null as null | (() => Promise<void>),
    /** Seal for real. It cannot succeed: no secret here holds a certificate. */
    realSeal: false,
    seals: 0,
    /** Files in storage, by path. */
    files: new Map<string, Uint8Array>(),
    /** Runs right after a row is stored. */
    afterWrite: null as null | ((key: string, value: unknown) => Promise<void> | void),
    /** A key that cannot be read. */
    unreadable: null as string | null,
  };
});

vi.mock('../kv_store.tsx', async () => {
  const kv = (await import('./helpers/contract-harness.ts')).makeKvMock();
  const store = kv.set.getMockImplementation()!;
  kv.set.mockImplementation(async (key, value) => {
    await store(key, value);
    await io.afterWrite?.(key, value);
  });
  const read = kv.get.getMockImplementation()!;
  kv.get.mockImplementation(async (key) => {
    if (key === io.unreadable) throw new Error('Storage is unavailable');
    return read(key);
  });
  const swap = kv.setIfFieldEquals.getMockImplementation()!;
  kv.setIfFieldEquals.mockImplementation(async (key, value, field, equals) => {
    const stored = await swap(key, value, field, equals);
    if (stored) await io.afterWrite?.(key, value);
    return stored;
  });
  return kv;
});
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({
  esignPgRepo: new Proxy({}, { get: () => vi.fn(async () => undefined) }),
  dualWriteEnabled: false,
}));
vi.mock('../esign-storage.ts', async (original) => ({
  ...(await original<typeof import('../esign-storage.ts')>()),
  initializeStorageBuckets: vi.fn(),
  downloadDocument: vi.fn(async (path: string) => io.files.get(path) ?? onePage()),
  getDocumentUrl: vi.fn(async (path: string) => `https://signed.test/${path}`),
  uploadSignedDocument: vi.fn(async (_id: string, pdf: Uint8Array) => {
    io.files.set('signed/sealed.pdf', pdf);
    return { path: 'signed/sealed.pdf' };
  }),
}));
vi.mock('../esign-certificates.ts', () => ({
  generateCompletionCertificate: async () => ({ success: true, pdfBuffer: await onePage() }),
}));
vi.mock('../esign-pdf-protect.ts', async (original) => {
  const { signAndProtectPdf } = await original<typeof import('../esign-pdf-protect.ts')>();
  return {
    signAndProtectPdf: async (pdf: Uint8Array) => {
      await io.duringSeal?.();
      // Never the same bytes twice, like a real seal.
      return io.realSeal ? signAndProtectPdf(pdf) : new Uint8Array([...pdf, io.seals++]);
    },
  };
});
vi.mock('../email-service.ts', async (original) => ({
  ...(await original<typeof import('../email-service.ts')>()),
  sendEmail: vi.fn(async (mail: { to: string; subject: string; kind?: string }) => {
    io.emails.push({ to: mail.to, subject: mail.subject, kind: mail.kind });
    return true;
  }),
  sendSigningReminder: vi.fn(async () => true),
  sendRecallNotification: vi.fn(async () => true),
}));
vi.mock('../sms-service.ts', () => ({ sendInviteSms: vi.fn(), sendOtpSms: vi.fn() }));
vi.mock('../webhook-service.ts', () => ({ emitWebhookEvent: vi.fn(async () => undefined) }));
vi.mock('../esign-inapp-notifications.ts', () => ({ enqueue: vi.fn(async () => undefined) }));
vi.mock('../admin-audit-service.ts', () => ({
  AdminAuditService: { record: vi.fn(async () => undefined) },
}));
vi.mock('../idempotency.ts', () => ({
  requireIdempotency: () => (_: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../esign-rate-limit.ts', () => ({
  rateLimit: () => (_: unknown, next: () => Promise<void>) => next(),
}));
// Drained by hand, so each test decides when the background work runs.
vi.mock('../esign-completion-queue.ts', async (original) => ({
  ...(await original<typeof import('../esign-completion-queue.ts')>()),
  kickCompletionDrain: vi.fn(),
}));
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAdmin: makeRoleGate(['admin'], 'DENIED'),
    requireSuperAdmin: makeRoleGate(['super_admin'], 'DENIED', 'admin'),
    AuthError: class extends Error {},
    getAuthContext: async () => ({ user: { id: 'adviser', app_metadata: { firm_id: 'firm' } } }),
  };
});
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: { email: 'adviser@example.test' } } }),
      },
    },
    rpc: async () => ({
      data: { allowed: true, remaining: 100, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
  }),
}));

const { drainCompletionQueue } = await import('../esign-completion-queue.ts');
const { runExpirySweep } = await import('../esign-expiry-service.ts');
const { getAuditTrail, logAuditEvent } = await import('../esign-services.ts');
const app = new Hono();
for (const routes of [
  await import('../esign-signer-submit-routes.ts'),
  await import('../esign-signer-extras-routes.ts'),
  await import('../esign-signer-access-routes.ts'),
  await import('../esign-sender-lifecycle-routes.ts'),
  await import('../esign-envelopes-routes.ts'),
  await import('../esign-documents-routes.ts'),
  await import('../esign-sender-download-routes.ts'),
]) {
  app.route('/', routes.default);
}

const ENV = 'env';
const SIGNATURE = 'data:image/png;base64,iVBORw0KGgo=';
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

async function onePage() {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  return pdf.save();
}

type Row = Record<string, unknown>;
const envelope = () => clone(kvStore.get(keys.envelope(ENV))) as Row;

/** A sent envelope with the given signers, invited and in signing order. */
function seed(signers: Row[] = [{ id: 'one' }], extra: Row = {}) {
  kvStore.set(keys.envelope(ENV), {
    id: ENV,
    firm_id: 'firm',
    title: 'Investment mandate',
    status: 'sent',
    signing_mode: 'sequential',
    document_id: 'doc',
    created_by_user_id: 'adviser',
    created_at: inDays(-1),
    expires_at: inDays(7),
    ...extra,
  });
  kvStore.set(keys.PREFIX_DOCUMENT + 'doc', {
    id: 'doc',
    storage_path: 'raw/doc.pdf',
    original_filename: 'mandate.pdf',
    page_count: 1,
  });
  kvStore.set(keys.envelopeFields(ENV), []);
  kvStore.set(
    keys.envelopeSigners(ENV),
    signers.map((s) => s.id),
  );
  signers.forEach((s, i) => {
    kvStore.set(keys.PREFIX_SIGNER + s.id, {
      envelope_id: ENV,
      name: `Signer ${s.id}`,
      email: `${s.id}@example.test`,
      order: i + 1,
      status: i === 0 ? 'sent' : 'pending',
      requires_otp: false,
      access_token: `token-${s.id}`,
      ...s,
    });
    kvStore.set(keys.signerToken(`token-${s.id}`), s.id);
  });
}

const submit = (id = 'one') =>
  request(app, '/signer/submit', {
    method: 'POST',
    auth: false,
    body: { access_token: `token-${id}`, signature_data: SIGNATURE, field_values: [] },
  });

/** Run `act` once, at the moment a signer's row is stored with `status`. */
function whenSigner(id: string, status: string, act: () => Promise<unknown>) {
  io.afterWrite = async (key, value) => {
    if (key !== keys.PREFIX_SIGNER + id || (value as Row).status !== status) return;
    io.afterWrite = null;
    await act();
  };
}

beforeEach(() => {
  kvStore.clear();
  vi.mocked(notifySender).mockClear();
  vi.mocked(emitWebhookEvent).mockClear();
  vi.mocked(uploadSignedDocument).mockClear();
  io.files.clear();
  io.emails.length = 0;
  io.duringSeal = null;
  io.realSeal = false;
  io.afterWrite = null;
  io.unreadable = null;
});

describe('somebody who only gets a copy', () => {
  const people = [{ id: 'one' }, { id: 'two' }, { id: 'copy', kind: 'cc' }];

  it('is not counted when the sender reads how far a document is', async () => {
    seed(people);
    await submit();
    const progress = 'Progress: Signer one signed "Investment mandate" (1/2)';
    expect(io.emails.map((mail) => mail.subject)).toContain(progress);
  });

  it('is not named as missing when the document expires', async () => {
    seed(people, { expires_at: inDays(-1) });
    kvStore.set(`${keys.PREFIX_SIGNER}one`, {
      ...(kvStore.get(`${keys.PREFIX_SIGNER}one`) as Row),
      status: 'signed',
    });
    await runExpirySweep(false);
    expect(vi.mocked(notifySender).mock.calls[0][0].body).toContain('(1/2)');
    expect(vi.mocked(emitWebhookEvent).mock.calls[0][0].payload).toMatchObject({
      total_signers: 2,
      pending_signers: [{ id: 'two' }],
    });
  });
});

describe('the signed copy', () => {
  it('is not handed over until it carries the seal', async () => {
    seed();
    const { download_token } = (await (await submit()).json()) as { download_token: string };
    const download = () => app.request(`/signer/download/${download_token}`);

    // The signer presses "Download Copy" while the seal is being applied.
    let early: Response | undefined;
    io.duringSeal = async () => {
      early = await download();
    };
    await drainCompletionQueue();

    expect(early?.status).toBe(409);
    expect(await early?.json()).toMatchObject({ code: 'preparing', retryable: true });
    expect(envelope()).toMatchObject({
      status: 'completed',
      signed_document_path: 'signed/sealed.pdf',
      completed_at: expect.any(String),
    });
    expect((await download()).status).toBe(200);
  });

  it('is not made, sent or recorded as sealed when the seal fails, and is tried again', async () => {
    io.realSeal = true;
    seed();
    const { download_token } = (await (await submit()).json()) as { download_token: string };
    await drainCompletionQueue();

    expect(envelope().status).toBe('completing');
    expect(envelope()).not.toHaveProperty('signed_document_path');
    expect(envelope()).not.toHaveProperty('signed_document_hash');
    expect(io.emails).toEqual([]);
    expect((await app.request(`/signer/download/${download_token}`)).status).toBe(409);

    // The history and the sender's notice both say why.
    const why = expect.stringContaining('The digital seal could not be added');
    const history = await getAuditTrail(ENV);
    expect(history.map((event) => event.action)).not.toContain('digital_signature_applied');
    expect(history).toContainEqual(
      expect.objectContaining({ action: 'completion_failed', metadata: { error: why } }),
    );
    expect(notifySender).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ userId: 'adviser', envelopeId: ENV, body: why }),
    );

    // The certificate is put right, and the next sweep finishes the document.
    io.realSeal = false;
    kvStore.set(keys.envelope(ENV), { ...envelope(), updated_at: inDays(-0.25) });
    await runExpirySweep(false);
    await drainCompletionQueue();
    expect(envelope()).toMatchObject({
      status: 'completed',
      signed_document_path: 'signed/sealed.pdf',
    });
    expect(io.emails).not.toEqual([]);
  });

  it('is not sealed without its signatures when the signers cannot be read', async () => {
    seed();
    await submit();
    vi.mocked(downloadDocument).mockImplementationOnce(async () => {
      vi.mocked(kv.get).mockRejectedValueOnce(new Error('Storage is unavailable'));
      return onePage();
    });
    await drainCompletionQueue();
    expect(envelope().status).toBe('completing');
    expect(uploadSignedDocument).not.toHaveBeenCalled();
    await drainCompletionQueue();
    expect(envelope().status).toBe('completed');
  });

  it('is recorded as sealed only once it is stored', async () => {
    // The certificate prints the time of the seal from this event.
    seed();
    vi.mocked(uploadSignedDocument).mockResolvedValueOnce({ path: null, error: 'Unavailable' });
    await submit();
    const seals = async () => {
      await drainCompletionQueue();
      return (await getAuditTrail(ENV)).filter((e) => e.action === 'digital_signature_applied');
    };
    expect(await seals()).toHaveLength(0);
    expect(await seals()).toHaveLength(1);
  });
});

describe('a completed envelope whose signed copy was never stored', () => {
  const download = () => request(app, `/envelopes/${ENV}/download`);
  const actions = async () => (await getAuditTrail(ENV)).map((event) => event.action);
  const completedAt = inDays(-30);
  const seedCompleted = (extra: Row = {}) =>
    seed([{ id: 'one', status: 'signed', signed_at: completedAt }], {
      status: 'completed',
      completed_at: completedAt,
      updated_at: completedAt,
      ...extra,
    });

  it('gets one when its sender downloads it, and nothing else changes', async () => {
    seedCompleted();
    const before = envelope();
    const signer = clone(kvStore.get(keys.PREFIX_SIGNER + 'one'));

    // Two people press Download at once. One copy is made; the other person is
    // asked to try again, and then gets that same copy.
    const pressed = await Promise.all([download(), download()]);
    expect(pressed.map((res) => res.status).sort()).toEqual([200, 503]);
    const copy = await pressed.find((res) => res.status === 200)!.arrayBuffer();
    expect(await (await download()).arrayBuffer()).toEqual(copy);
    expect(uploadSignedDocument).toHaveBeenCalledTimes(1);

    const hash = await calculateHash(new Uint8Array(copy));
    const check = { method: 'POST', auth: false, body: { hash } };
    expect(await (await request(app, '/verify-hash', check)).json()).toMatchObject({
      verified: true,
      sealed: true,
      envelope: { status: 'completed', completedAt },
    });
    expect(envelope()).toEqual({
      ...before,
      signed_document_path: 'signed/sealed.pdf',
      signed_document_hash: hash,
    });
    expect(kvStore.get(keys.PREFIX_SIGNER + 'one')).toEqual(signer);
    expect([io.emails, vi.mocked(notifySender).mock.calls]).toEqual([[], []]);
    expect(emitWebhookEvent).not.toHaveBeenCalled();

    // The history says who had it made, and when.
    expect(await actions()).toEqual(
      expect.arrayContaining(['digital_signature_applied', 'signed_copy_made_later']),
    );
    expect(await actions()).toHaveLength(2);
    expect(await getAuditTrail(ENV)).toContainEqual(
      expect.objectContaining({
        action: 'signed_copy_made_later',
        actor_id: 'adviser',
        at: expect.stringContaining(new Date().toISOString().slice(0, 10)),
      }),
    );
  });

  it('stays without one when the seal fails, and can be tried again', async () => {
    io.realSeal = true;
    seedCompleted();
    const before = envelope();
    const res = await download();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: expect.stringContaining('is not ready') });
    expect(envelope()).toEqual(before);
    expect(await actions()).toEqual([]);

    io.realSeal = false;
    expect((await download()).status).toBe(200);
  });

  it('is never given a second one when the stored file cannot be read', async () => {
    seedCompleted({ signed_document_path: 'signed/lost.pdf', signed_document_hash: 'first' });
    const before = envelope();
    vi.mocked(downloadDocument).mockResolvedValueOnce(null);
    expect((await download()).status).toBe(503);
    expect(uploadSignedDocument).not.toHaveBeenCalled();
    expect(envelope()).toEqual(before);
  });
});

describe('an envelope that is closed while someone is signing', () => {
  const recall = () =>
    request(app, `/envelopes/${ENV}/recall`, { method: 'POST', body: { reason: 'Wrong version' } });

  it.each([
    ['an earlier', ['one', 'two']],
    ['the last', ['one']],
  ])('stays recalled when %s signature is being saved', async (_, ids) => {
    seed(ids.map((id) => ({ id })));
    whenSigner('one', 'signed', async () => expect((await recall()).status).toBe(200));

    const res = await submit();
    await drainCompletionQueue();

    expect(envelope().status).toBe('voided');
    // Nobody else is invited, and nobody is told that it was completed.
    expect(io.emails).toEqual([]);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: expect.stringContaining('was not used') });
  });

  it('is not sealed as complete when the other signer declines at that moment', async () => {
    seed([{ id: 'one' }, { id: 'two', status: 'sent' }], { signing_mode: 'parallel' });
    const decline = () =>
      request(app, '/signer/reject', {
        method: 'POST',
        auth: false,
        body: { access_token: 'token-two', reason: 'The amount is wrong' },
      });
    whenSigner('one', 'signed', async () => expect((await decline()).status).toBe(200));

    await submit();
    await drainCompletionQueue();

    expect(envelope()).toMatchObject({ status: 'declined' });
    expect(envelope()).not.toHaveProperty('signed_document_path');
    expect(io.emails.map((mail) => mail.subject)).toEqual([expect.stringMatching(/^Declined: /)]);
  });

  it('can no longer be recalled once the last signature is in', async () => {
    seed([{ id: 'one', status: 'signed' }], { status: 'completing' });
    // The recall read the envelope a moment before that signature landed.
    vi.mocked(kv.get).mockResolvedValueOnce({ ...envelope(), status: 'partially_signed' });
    expect((await recall()).status).toBe(409);
    expect(envelope().status).toBe('completing');
  });

  it('is left alone by an expiry sweep that read it before it was recalled', async () => {
    // The sweep handles this one first, and the recall lands meanwhile.
    const earlier = keys.envelope('earlier');
    kvStore.set(earlier, null);
    seed([{ id: 'one' }], { expires_at: inDays(-1) });
    kvStore.set(earlier, { ...envelope(), id: 'earlier' });
    io.afterWrite = async (key) => {
      if (key !== earlier) return;
      io.afterWrite = null;
      await recall();
    };

    expect(await runExpirySweep(false)).toMatchObject({ expiredCount: 1, skippedCount: 1 });
    expect(envelope().status).toBe('voided');
  });
});

describe('an upload that could never be completed', () => {
  it('is refused before anything is stored, naming the file', async () => {
    const originalFile = globalThis.File;
    await alignFileGlobal();
    const pdf = await PDFDocument.create();
    for (let page = 0; page < 40; page += 1) pdf.addPage();
    const open = await pdf.save({ useObjectStreams: false });
    pdf.context.trailerInfo.Encrypt = pdf.context.obj({ Filter: 'Standard' });
    const locked = await pdf.save({ useObjectStreams: false });

    const file = { name: 'files', type: 'application/pdf' };
    const { body, contentType } = multipartBinary([
      { ...file, filename: 'cover.pdf', value: open },
      { ...file, filename: 'switch-form.pdf', value: locked },
      { name: 'context', value: JSON.stringify({ title: 'Investment mandate' }) },
    ]);
    const res = await app.request('/envelopes/upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'Content-Type': contentType },
      body: body as unknown as BodyInit,
    });
    globalThis.File = originalFile;

    expect(await res.json()).toEqual({
      error: expect.stringMatching(/^switch-form\.pdf: This PDF is locked against changes/),
    });
    expect(res.status).toBe(400);
    expect(kvStore.size).toBe(0);
  });
});

describe('sending', () => {
  it('invites nobody when the fields could not be stored, and can be tried again', async () => {
    seed([], { status: 'draft' });
    const field = { type: 'signature', page: 1, x: 10, y: 10, width: 20, height: 5 };
    const send = () =>
      request(app, `/envelopes/${ENV}/invites`, {
        method: 'POST',
        body: {
          signers: [{ name: 'Signer one', email: 'one@example.test' }],
          fields: [{ ...field, required: true, signerIndex: 0 }],
        },
      });
    io.afterWrite = (key) => {
      if (key.startsWith(keys.PREFIX_FIELD)) throw new Error('Storage is unavailable');
    };

    expect((await send()).status).toBe(500);
    expect(envelope().status).toBe('draft');
    expect(io.emails).toEqual([]);

    // Nor when the people it was meant for could not be read back.
    io.afterWrite = (key) => {
      if (!key.startsWith(keys.PREFIX_FIELD)) return;
      io.unreadable = keys.envelopeSigners(ENV);
    };
    expect((await send()).status).toBe(500);
    expect(envelope().status).toBe('draft');
    expect(io.emails).toEqual([]);

    io.unreadable = null;
    io.afterWrite = null;
    expect((await send()).status).toBe(200);
    expect(kvStore.get(keys.envelopeFields(ENV))).toHaveLength(1);
    expect(io.emails.map((mail) => mail.to)).toEqual(['one@example.test']);
  });
});

describe('the audit trail', () => {
  const record = (action: string) =>
    logAuditEvent({ envelopeId: ENV, actorType: 'system', action });

  it('keeps both events when two are recorded at the same moment', async () => {
    await Promise.all([record('signed'), record('reminder_sent')]);
    const trail = await getAuditTrail(ENV);
    expect(trail.map((event) => event.action).sort()).toEqual(['reminder_sent', 'signed']);
  });

  it('is an error when it cannot be read, so no certificate is sealed without it', async () => {
    await record('signed');
    vi.mocked(kv.get).mockRejectedValueOnce(new Error('Storage is unavailable'));
    await expect(getAuditTrail(ENV)).rejects.toThrow('Storage is unavailable');
  });
});

describe('a document everyone has signed, whose signed copy was never made', () => {
  const signed = { id: 'one', status: 'signed', signed_at: inDays(-2) };

  it.each(['completing', 'partially_signed'])(
    'is finished by the sweep when it was left as %s, and never expires',
    async (status) => {
      seed([signed], { status, expires_at: inDays(-1), updated_at: inDays(-2) });
      expect(await runExpirySweep(false)).toMatchObject({ expiredCount: 0 });
      await drainCompletionQueue();
      expect(envelope()).toMatchObject({
        status: 'completed',
        signed_document_path: 'signed/sealed.pdf',
      });
    },
  );

  it('is reported to the sender once a round, and after three rounds tried once a day', async () => {
    vi.mocked(downloadDocument).mockResolvedValue(null);
    seed([signed], { status: 'partially_signed', expires_at: inDays(-1) });
    /** Sweep a document that nothing touched for this long. Answers the notices so far. */
    const sweepAfter = async (hours: number) => {
      kvStore.set(keys.envelope(ENV), { ...envelope(), updated_at: inDays(-hours / 24) });
      await runExpirySweep(false);
      for (let attempt = 0; attempt < 3; attempt += 1) await drainCompletionQueue();
      return vi.mocked(notifySender).mock.calls.length;
    };
    const notices: number[] = [];
    for (const hours of [6, 6, 6, 6, 25, 6]) notices.push(await sweepAfter(hours));
    vi.mocked(downloadDocument).mockImplementation(async () => onePage());

    expect(notices).toEqual([1, 2, 3, 3, 4, 4]);
    expect(envelope().status).toBe('partially_signed');
    expect(vi.mocked(notifySender).mock.calls[0][0]).toMatchObject({
      userId: 'adviser',
      envelopeId: ENV,
    });
  });
});
