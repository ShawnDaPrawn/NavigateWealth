/**
 * Who hears that a document was signed by everybody, and what is said when the
 * email with the signed copy is refused. Refusal is an answer, not an error.
 * And what happens when the work is cut off half way: the next run finishes it,
 * with the same copy and without a second email.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { sendEmail } from '../email-service.ts';
import { enqueue } from '../esign-inapp-notifications.ts';
import { EsignKeys } from '../esign-keys.ts';
import { completeEnvelope } from '../esign-workflow.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(),
  createEmailTemplate: () => '',
  getFooterSettings: async () => ({}),
}));
vi.mock('../esign-notification-prefs.ts', () => ({
  shouldDeliverSenderEvent: async () => ({ deliver: true, digest: false, mode: 'all' }),
}));
vi.mock('../esign-inapp-notifications.ts', () => ({ enqueue: vi.fn(async () => undefined) }));
vi.mock('../webhook-service.ts', () => ({ emitWebhookEvent: vi.fn(async () => undefined) }));
vi.mock('../esign-packet-service.ts', () => ({ advancePacketRunFromCompletion: vi.fn() }));
vi.mock('../esign-postgres-repo.ts', () => ({}));
const pdf = new Uint8Array([37, 80, 68, 70]);
const files = vi.hoisted(() => ({ sealed: 0, reason: '', stored: null as Uint8Array | null }));
vi.mock('../esign-certificates.ts', () => ({
  generateCompletionCertificate: async () => ({ success: true, pdfBuffer: pdf }),
}));
// Like the real one: every seal has its own fingerprint.
vi.mock('../esign-pdf-protect.ts', () => ({
  signAndProtectPdf: async (_pdf: Uint8Array, { reason }: { reason: string }) => {
    files.reason = reason;
    return new Uint8Array([...pdf, ++files.sealed]);
  },
}));
vi.mock('../esign-pdf.service.ts', () => ({
  PDFService: { burnIn: async () => ({ pdfBuffer: pdf }), mergeCertificate: async () => pdf },
}));
vi.mock('../esign-storage.ts', () => ({
  downloadDocument: async (path: string) => (path === 'signed/letter.pdf' ? files.stored : pdf),
  uploadSignedDocument: async (_id: string, sealed: Uint8Array) => {
    files.stored = sealed;
    return { path: 'signed/letter.pdf' };
  },
  calculateHash: async (file: Uint8Array) => `hash-of-seal-${file.at(-1)}`,
}));
const sender = 'adviser@example.com';
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      admin: { getUserById: async () => ({ data: { user: { email: sender } }, error: null }) },
    },
  }),
}));

const id = 'env-1';
const people = ['thandi@example.com', 'sam@example.com'];

const history = (action = 'email_failed') =>
  (kvStore.get(EsignKeys.envelopeAudit(id)) as string[])
    .map((key) => kvStore.get(EsignKeys.PREFIX_AUDIT + key) as { action: string; metadata: object })
    .filter((event) => event.action === action);
const bell = () => vi.mocked(enqueue).mock.calls.at(-1)![0];
const envelope = () => kvStore.get(EsignKeys.envelope(id)) as Record<string, unknown>;
const mailed = () => vi.mocked(sendEmail).mock.calls.map(([mail]) => mail);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  kvStore.clear();
  Object.assign(files, { sealed: 0, stored: null });
  kvStore.set(EsignKeys.envelope(id), {
    id,
    title: 'Letter of appointment',
    document_id: 'doc-1',
    status: 'completing',
    created_by_user_id: 'adviser-1',
  });
  kvStore.set(EsignKeys.PREFIX_DOCUMENT + 'doc-1', {
    id: 'doc-1',
    storage_path: 'originals/letter.pdf',
    original_filename: 'letter.pdf',
  });
  kvStore.set(EsignKeys.envelopeSigners(id), ['signer-0', 'signer-1']);
  people.forEach((email, n) =>
    kvStore.set(`${EsignKeys.PREFIX_SIGNER}signer-${n}`, {
      id: `signer-${n}`,
      envelope_id: id,
      name: `Signer ${n}`,
      email,
      status: 'signed',
      signed_at: '2026-12-20T08:00:00.000Z',
    }),
  );
});

it('sends the signed copy to the sender and to every signer', async () => {
  vi.mocked(sendEmail).mockResolvedValue(true);
  expect(await completeEnvelope(id)).toEqual({ success: true });

  expect(vi.mocked(sendEmail).mock.calls.map(([mail]) => mail.to)).toEqual([sender, ...people]);
  for (const [mail] of vi.mocked(sendEmail).mock.calls) {
    expect(mail.attachments).toMatchObject([{ filename: 'letter_signed.pdf' }]);
  }
  expect(history()).toEqual([]);
  expect(bell()).toMatchObject({
    userId: 'adviser-1',
    body: '"Letter of appointment" was signed by 2 signers.',
  });
  expect(files.reason).toBe('Signed by 2 signers — document sealed');
});

it('does not say that somebody who only gets a copy has signed', async () => {
  const key = `${EsignKeys.PREFIX_SIGNER}signer-1`;
  const copy = { kind: 'cc', status: 'pending', signed_at: undefined };
  kvStore.set(key, { ...(kvStore.get(key) as object), ...copy });
  vi.mocked(sendEmail).mockResolvedValue(true);
  expect(await completeEnvelope(id)).toEqual({ success: true });

  const [toSender, toSigner, toCopy] = mailed();
  expect(toSender.text).toContain('Signer 0 (signed');
  expect(toSender.text + toSender.html).not.toContain('Signer 1');
  expect(toSigner.text).toContain('Your signature was recorded on');
  // They used to read that their signature was recorded, at that very moment.
  expect(toCopy).toMatchObject({ to: people[1], attachments: [{ type: 'application/pdf' }] });
  expect(`${toCopy.text}${toCopy.html}`).not.toMatch(/your signature/i);
  expect(bell()).toMatchObject({
    body: '"Letter of appointment" was signed by 1 signer.',
    metadata: { signer_count: 1 },
  });
  expect(files.reason).toBe('Signed by 1 signer — document sealed');
  expect(history('digital_signature_applied')).toMatchObject([{ metadata: { signerCount: 1 } }]);
});

it('greets the sender by name, or without one, and never as "Sender"', async () => {
  vi.mocked(sendEmail).mockResolvedValue(true);
  await completeEnvelope(id);
  expect(mailed()[0].text).toMatch(/^Hello,\n/);

  vi.clearAllMocks();
  kvStore.set('personnel:profile:adviser-1', { firstName: 'Zanele', lastName: 'Dube' });
  kvStore.set(EsignKeys.envelope(id), { ...envelope(), status: 'completing', copy_sent_to: [] });
  await completeEnvelope(id);
  expect(mailed()[0].text).toMatch(/^Hello Zanele Dube,\n/);
});

it('names whoever could not be emailed, in the history and to the sender', async () => {
  vi.mocked(sendEmail).mockImplementation(async ({ to }) => to !== people[1]);
  expect(await completeEnvelope(id)).toEqual({ success: true });

  expect(history()).toMatchObject([
    { metadata: { event: 'envelope.completed', recipients: [people[1]] } },
  ]);
  expect(bell().body).toContain(`could not be emailed to ${people[1]}. Please send it to them.`);
  expect(kvStore.get(EsignKeys.envelope(id))).toMatchObject({ status: 'completed' });
});

it('does not ask the sender to send themselves a copy', async () => {
  vi.mocked(sendEmail).mockImplementation(async ({ to }) => to !== sender);
  await completeEnvelope(id);
  expect(history()).toMatchObject([{ metadata: { recipients: [sender] } }]);
  expect(bell().body).not.toContain('could not be emailed');
});

it('mails nobody a second time when the job runs again', async () => {
  vi.mocked(sendEmail).mockResolvedValue(false);
  await completeEnvelope(id);
  expect(sendEmail).toHaveBeenCalledTimes(3);
  await completeEnvelope(id);
  expect(sendEmail).toHaveBeenCalledTimes(3);
});

it('finishes a run that was cut off: the same copy, and only for those who have none', async () => {
  vi.mocked(sendEmail).mockImplementation(async ({ to }) => {
    if (to === people[1]) throw new Error('The worker was stopped');
    return true;
  });
  expect(await completeEnvelope(id)).toEqual({ success: false, error: 'The worker was stopped' });
  expect(mailed().map(({ to }) => to)).toEqual([sender, ...people]);
  const first = mailed()[0].attachments;

  vi.mocked(sendEmail).mockReset().mockResolvedValue(true);
  expect(await completeEnvelope(id)).toEqual({ success: true });
  expect(mailed().map(({ to }) => to)).toEqual([people[1]]);
  // A second seal would leave the first two with a copy that /verify does not know.
  expect(mailed()[0].attachments).toEqual(first);
  expect(files.sealed).toBe(1);
  expect(envelope()).toMatchObject({
    signed_document_hash: 'hash-of-seal-1',
    completion_notified_at: expect.any(String),
  });
  expect(history('digital_signature_applied')).toHaveLength(1);
  expect(bell()).toMatchObject({ title: 'Envelope completed' });
});

it('records a seal that was stored just before the run was cut off', async () => {
  vi.mocked(sendEmail).mockResolvedValue(true);
  files.stored = new Uint8Array([...pdf, 9]);
  kvStore.set(EsignKeys.envelope(id), {
    ...envelope(),
    status: 'completed',
    signed_document_path: 'signed/letter.pdf',
    signed_document_hash: 'hash-of-seal-9',
  });
  expect(await completeEnvelope(id)).toEqual({ success: true });
  expect(files.sealed).toBe(0);
  expect(history('digital_signature_applied')).toHaveLength(1);
  expect(kvStore.get(EsignKeys.verifyHashIndex('hash-of-seal-9'))).toEqual({
    envelope_id: id,
    match_type: 'signed',
  });
});

it('tries again later when the stored copy cannot be read, and makes no other', async () => {
  kvStore.set(EsignKeys.envelope(id), {
    ...envelope(),
    status: 'completed',
    signed_document_path: 'signed/letter.pdf',
  });
  expect(await completeEnvelope(id)).toMatchObject({ success: false });
  expect(files.sealed).toBe(0);
  expect(sendEmail).not.toHaveBeenCalled();
});

it('sends a client to their documents, and somebody without an account nowhere', async () => {
  const key = `${EsignKeys.PREFIX_SIGNER}signer-0`;
  kvStore.set(key, { ...(kvStore.get(key) as object), client_id: 'client-1' });
  vi.mocked(sendEmail).mockResolvedValue(true);
  await completeEnvelope(id);
  const [toSender, toClient, toOther] = mailed().map(({ text }) => text);
  expect(toSender).toContain(`/admin?module=esign&envelope=${id}`);
  expect(toClient).toContain('navigatewealth.co/e-signatures');
  expect(toOther).not.toMatch(/portal/i);
});
