/**
 * Who hears that a document was signed by everybody, and what is said when the
 * email with the signed copy is refused. Refusal is an answer, not an error.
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
vi.mock('../esign-certificates.ts', () => ({
  generateCompletionCertificate: async () => ({ success: true, pdfBuffer: pdf }),
}));
vi.mock('../esign-pdf-protect.ts', () => ({ signAndProtectPdf: async () => pdf }));
vi.mock('../esign-pdf.service.ts', () => ({
  PDFService: { burnIn: async () => ({ pdfBuffer: pdf }), mergeCertificate: async () => pdf },
}));
vi.mock('../esign-storage.ts', () => ({
  downloadDocument: async () => pdf,
  uploadSignedDocument: async () => ({ path: 'signed/letter.pdf' }),
  calculateHash: async () => 'a'.repeat(64),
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

const history = () =>
  (kvStore.get(EsignKeys.envelopeAudit(id)) as string[])
    .map((key) => kvStore.get(EsignKeys.PREFIX_AUDIT + key) as { action: string; metadata: object })
    .filter((event) => event.action === 'email_failed');
const bell = () => vi.mocked(enqueue).mock.calls.at(-1)![0];

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  kvStore.clear();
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
    body: '"Letter of appointment" was signed by all 2 recipient(s).',
  });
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
