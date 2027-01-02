// @vitest-environment node
/**
 * A finished record through the real code of the e-signature module: what the
 * page sends goes to its invite and sign routes, the record reads back how far
 * it is, and the decision is printed in the real PDF. Replaced are only the
 * key-value table, file storage, email and sign-in (docs/INCIDENTS.md, 2026-11-17:
 * two of our own parts that were each tested against a stand-in for the other).
 */
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: (key: string) => `test-${key}` } });
  return { emails: [] as string[], pdf: new Uint8Array() };
});
vi.mock('../../server/kv_store.tsx', async () =>
  (await import('../../server/__tests__/helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../../server/stderr-logger.ts', async () =>
  (await import('../../server/__tests__/helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../../server/esign-postgres-repo.ts', () => ({
  esignPgRepo: new Proxy({}, { get: () => async () => undefined }),
  dualWriteEnabled: false,
}));
vi.mock('../../server/esign-storage.ts', () => ({
  downloadDocument: async () => h.pdf,
  uploadPreparedPdf: async () => 'prepared.pdf',
  uploadDocument: async () => ({ path: 'document.pdf' }),
  getDocumentUrl: async () => 'https://files.example.invalid/document.pdf',
  calculateHash: async () => 'sha256:test',
  extractPageCount: async () => 9,
}));
vi.mock('../../server/email-service.ts', async (original) => ({
  ...(await original<object>()),
  sendEmail: async ({ to }: { to: string }) => h.emails.push(to) > 0,
}));
vi.mock('../../server/sms-service.ts', () => ({ sendInviteSms: async () => true }));
vi.mock('../../server/esign-completion-queue.ts', async (original) => ({
  ...(await original<object>()),
  ...{ enqueueCompletion: async () => undefined, kickCompletionDrain: () => undefined },
}));
vi.mock('../../server/webhook-service.ts', () => ({ emitWebhookEvent: async () => undefined }));
vi.mock('../../server/esign-inapp-notifications.ts', () => ({ enqueue: async () => undefined }));
vi.mock('../../server/supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: {
          user: {
            ...{ id: 'adviser', email: 'avery@example.invalid', user_metadata: {} },
            app_metadata: { role: 'admin' },
          },
        },
        error: null,
      }),
      admin: { getUserById: async () => ({ data: { user: null }, error: null }) },
    },
    rpc: async () => ({
      data: { allowed: true, remaining: 100, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
  }),
}));
vi.mock('../../server/auth-mw.ts', async (original) => ({
  ...(await original<object>()),
  enforceAccountSecurity: async () => undefined,
}));

import { Hono } from 'npm:hono';
import { adviceDocument } from '../../../../shared/advice-records/document.ts';
import {
  signersOf,
  signingRequest,
  type SigningPerson,
} from '../../../../shared/advice-records/signing.ts';
import {
  person,
  sampleContent,
  sampleRecord,
} from '../../../../shared/advice-records/__tests__/sampleRecord.ts';
import { readPdfTexts } from '../../../../test/pdfText.ts';
import { kvStore } from '../../server/__tests__/helpers/contract-harness.ts';
import { EsignKeys } from '../../server/esign-keys.ts';
import type { EsignField, EsignSigner } from '../../server/esign-types.ts';
import { renderRecordPdf } from '../record-pdf.ts';
import { envelopes } from '../signing.ts';

const { getEnvelopeDetails, updateEnvelopeStatus } = await import('../../server/esign-services.ts');
const { PDFService } = await import('../../server/esign-pdf.service.ts');
const app = new Hono();
app.route('/', (await import('../../server/esign-documents-routes.ts')).default);
app.route('/', (await import('../../server/esign-signer-submit-routes.ts')).default);

const ENVELOPE = 'envelope-1';
const SIGNATURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAABCAYAAAD5PA/NAAAAEElEQVR4nGNgYGD4z4AEAAkAAf9V1WN6AAAAAElFTkSuQmCC';
const reached = (name: string) => ({
  ...{ name: `${name} Example`, firstName: name, clientId: name.toLowerCase() },
  identity: [{ label: 'Email', value: `${name.toLowerCase()}@example.com` }],
});

const post = (path: string, body: object) =>
  app.request(path, {
    method: 'POST',
    headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
const details = async () =>
  (await getEnvelopeDetails(ENVELOPE)) as unknown as {
    signers: EsignSigner[];
    fields: EsignField[];
  };

beforeEach(() => {
  kvStore.clear();
  h.emails.length = 0;
  kvStore.set(EsignKeys.envelope(ENVELOPE), {
    ...{ id: ENVELOPE, firm_id: 'adviser', title: 'Record of Advice', status: 'draft' },
    ...{ document_id: 'd1', client_id: 'cedar', created_by_user_id: 'adviser' },
    ...{ created_at: new Date().toISOString(), expires_at: new Date().toISOString() },
  });
  kvStore.set(EsignKeys.PREFIX_DOCUMENT + 'd1', {
    ...{ id: 'd1', file_name: 'record.pdf', storage_path: 'record.pdf', page_count: 9 },
  });
});

it('goes out, is signed in turn, and carries what the client chose', async () => {
  const content = {
    ...sampleContent(),
    people: [person(reached('Cedar')), person(reached('Maple'))],
  };
  const { bytes, places } = renderRecordPdf(
    adviceDocument(sampleRecord({ content, status: 'final' }), new Date()),
  );
  h.pdf = bytes;
  const standing = async () => (await envelopes.get(ENVELOPE))!.signing;
  const states = ({ people }: { people: SigningPerson[] }) => people.map(({ state }) => state);
  expect((await standing()).state).toBeNull();

  const answer = await post(
    `/envelopes/${ENVELOPE}/invites`,
    signingRequest(places, signersOf(content)),
  );
  expect(answer.status, await answer.clone().text()).toBe(200);
  expect(await standing()).toMatchObject({ state: 'waiting', decision: '' });
  expect(h.emails).toEqual(['cedar@example.com']);

  const decision = places.find(({ kind }) => kind === 'choice')!.options![1];
  const values = { radio: decision, signature: SIGNATURE, auto_date: '' } as Record<string, string>;
  const names = ['Cedar Example', 'Maple Example', content.adviser.name];
  for (const [at, name] of names.entries()) {
    const { signers, fields } = await details();
    const signer = signers.find((one) => one.name === name)!;
    const own = fields.filter((field) => field.signer_id === signer.id);
    expect(own.map(({ type }) => type)).toEqual([
      ...(at === 0 ? ['radio'] : []),
      ...['signature', 'auto_date'],
    ]);
    // Everybody confirms a code first; that step has its own tests.
    kvStore.set(EsignKeys.PREFIX_SIGNER + signer.id, {
      ...{ ...signer, otp_verified: true, otp_verified_at: new Date().toISOString() },
    });
    const filled = own.map(({ id, type }) => ({ field_id: id, type, value: values[type] }));
    const signed = await post('/signer/submit', {
      ...{ access_token: signer.access_token, signature_data: filled, field_values: filled },
    });
    expect(signed.status, await signed.clone().text()).toBe(200);
    expect(states(await standing()).filter((state) => state === 'signed')).toHaveLength(at + 1);
  }
  // It counts as signed once there is a signed copy to hand out.
  expect(await standing()).toMatchObject({ state: 'waiting', decision });
  await updateEnvelopeStatus(ENVELOPE, 'completed');
  expect(await standing()).toMatchObject({ state: 'signed', decision });
  expect(h.emails.slice(0, 2)).toEqual(['cedar@example.com', 'maple@example.com']);

  // The choice is printed on the line of "We choose", which the record left empty.
  const { signers, fields } = await details();
  const { pdfBuffer } = await PDFService.burnIn(bytes, fields, signers);
  const page = (await readPdfTexts(pdfBuffer.slice().buffer)).at(-1)!;
  const heading = page.find(({ text }) => text === 'We choose')!;
  const chosen = page.filter(({ text }) => text === decision);
  expect(chosen).toHaveLength(2);
  expect(chosen.some(({ base }) => Math.abs(base - heading.base) < 4)).toBe(true);
});
