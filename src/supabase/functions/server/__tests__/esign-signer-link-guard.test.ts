/**
 * What a signing link can still do once its document can no longer be signed.
 *
 * Signing and declining were refused after a recall, a refusal or the last day
 * to sign. The other routes that a link opens were not: a right code put a
 * signer who had declined back to "viewed", and a file, a "saved signature" or
 * an identity check was taken from anybody who had the link, without its code.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  downloadDocument: vi.fn(),
  getDocumentUrl: vi.fn(),
  calculateHash: vi.fn(async () => 'sha256:test'),
}));
vi.mock('../email-service.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../email-service.ts')>()),
  sendEmail: vi.fn(async () => true),
}));
vi.mock('../sms-service.ts', () => ({ sendOtpSms: vi.fn(), sendInviteSms: vi.fn() }));
vi.mock('../esign-completion-queue.ts', () => ({ kickCompletionDrain: vi.fn() }));
vi.mock('../kba-service.ts', () => ({
  getKbaStatus: vi.fn(),
  runKbaCheck: vi.fn(async () => ({ provider: 'test', status: 'passed', reference: 'ref-1' })),
}));
vi.mock('../esign-rate-limit.ts', () => ({
  rateLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    rpc: async () => ({
      data: { allowed: true, remaining: 9, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
  }),
}));

import { Hono } from 'npm:hono';
import { sendEmail } from '../email-service.ts';
import { uploadAttachment } from '../esign-storage.ts';
import { runKbaCheck } from '../kba-service.ts';
import { EsignKeys } from '../esign-keys.ts';
import { storeOTP } from '../esign-otp.ts';
import { alignFileGlobal, kvStore, multipart, request } from './helpers/contract-harness.ts';

const app = new Hono();
for (const name of ['signer-otp', 'signer-extras', 'sender-kba']) {
  app.route('/', (await import(`../esign-${name}-routes.ts`)).default);
}

const SIGNER = EsignKeys.PREFIX_SIGNER + 'signer-1';
const soon = () => new Date(Date.now() + 86_400_000).toISOString();

function seed(envelope: Record<string, unknown> = {}, signer: Record<string, unknown> = {}) {
  kvStore.clear();
  kvStore.set(EsignKeys.envelope('env-1'), {
    id: 'env-1',
    title: 'Record of advice',
    status: 'sent',
    signing_mode: 'parallel',
    expires_at: soon(),
    ...envelope,
  });
  kvStore.set(EsignKeys.envelopeSigners('env-1'), ['signer-1']);
  kvStore.set(EsignKeys.envelopeFields('env-1'), ['proof']);
  kvStore.set(EsignKeys.field('proof'), {
    id: 'proof',
    envelope_id: 'env-1',
    signer_id: 'signer-1',
    type: 'attachment',
  });
  kvStore.set(SIGNER, {
    id: 'signer-1',
    envelope_id: 'env-1',
    name: 'Ann Example',
    email: 'ann@example.test',
    status: 'sent',
    order: 1,
    requires_otp: true,
    otp_verified: true,
    otp_verified_at: new Date().toISOString(),
    ...signer,
  });
  kvStore.set(EsignKeys.signerToken('tok-1'), 'signer-1');
}

const post = (path: string, body: Record<string, unknown> = {}) =>
  request(app, path, {
    method: 'POST',
    auth: false,
    body: { access_token: 'tok-1', ...body },
  });
const upload = () =>
  request(app, '/signer/attachment', {
    method: 'POST',
    auth: false,
    form: multipart([
      { name: 'access_token', value: 'tok-1' },
      { name: 'field_id', value: 'proof' },
      { name: 'file', value: 'x', filename: 'proof.pdf', type: 'application/pdf' },
    ]),
  });

/** Everything a link opens besides the document, signing and declining. */
const routes: Array<[string, () => Promise<Response>]> = [
  ['a code', () => post('/signer/verify-otp', { otp: '123456' })],
  ['another code', () => post('/signer/resend-otp')],
  ['a signature to keep', () => post('/signer/saved-signature', { signature: 'data:image/png' })],
  ['a file', upload],
  ['a pause', () => post('/signer/pause')],
  ['an identity check', () => post('/signer/kba', { id_number: '1' })],
];

beforeAll(async () => {
  await alignFileGlobal();
});
beforeEach(() => {
  vi.clearAllMocks();
});

describe('a signing link', () => {
  it.each(routes)('takes %s while the document can be signed', async (_what, send) => {
    seed();
    await storeOTP('signer-1', '123456');
    expect((await send()).status).toBe(200);
  });

  describe.each([
    ['was recalled', { status: 'voided' }, {}],
    ['is complete', { status: 'completed' }, { status: 'signed' }],
    ['was declined by this signer', {}, { status: 'declined' }],
    ['passed its last day', { expires_at: '2026-01-01T00:00:00Z' }, {}],
  ])('whose document %s', (_state, envelope, signer) => {
    it.each(routes)('does not take %s', async (_what, send) => {
      seed(envelope, signer);
      await storeOTP('signer-1', '123456');
      const before = structuredClone([...kvStore.entries()]);
      const res = await send();
      expect(res.status).toBeGreaterThanOrEqual(403);
      expect(res.status).toBeLessThan(500);
      // Nothing stored, sent, uploaded, looked up or added to the audit trail.
      expect([...kvStore.entries()]).toEqual(before);
      for (const work of [sendEmail, uploadAttachment, runKbaCheck]) {
        expect(work).not.toHaveBeenCalled();
      }
    });
  });

  it.each([
    ['a signature to keep', routes[2][1]],
    ['a file', routes[3][1]],
  ])('does not take %s before the code, or once it no longer counts', async (_what, send) => {
    for (const signer of [
      { otp_verified: false, otp_verified_at: null },
      { otp_verified_at: new Date(Date.now() - 31 * 60_000).toISOString() },
    ]) {
      seed({}, signer);
      const res = await send();
      expect(res.status).toBe(403);
      // The signing page asks for a new code when it reads these words.
      expect(((await res.json()) as { error: string }).error).toBe(
        'Required verification incomplete: otp',
      );
      expect(uploadAttachment).not.toHaveBeenCalled();
      expect([...kvStore.keys()].some((key) => key.startsWith('esign:signer-profile:'))).toBe(
        false,
      );
    }
  });

  it('does not take a file from a signer whose turn has not come', async () => {
    seed({ signing_mode: 'sequential' }, { order: 2 });
    kvStore.set(EsignKeys.envelopeSigners('env-1'), ['first', 'signer-1']);
    kvStore.set(EsignKeys.PREFIX_SIGNER + 'first', {
      id: 'first',
      envelope_id: 'env-1',
      status: 'sent',
      order: 1,
    });
    expect((await upload()).status).toBe(403);
    expect(uploadAttachment).not.toHaveBeenCalled();
  });
});

it('is checked by every route that takes one', () => {
  const folder = join(process.cwd(), 'src/supabase/functions/server');
  const open: string[] = [];
  for (const file of readdirSync(folder).filter((name) => /^esign-.*routes\.ts$/.test(name))) {
    const source = readFileSync(join(folder, file), 'utf8');
    for (const handler of source.split(/\n(?=app\.(?:get|post|put|patch|delete)\()/).slice(1)) {
      if (!handler.includes('getSignerByToken(')) continue;
      const path = handler.match(/'([^']+)'/)?.[1];
      // The signed copy is for after signing: that route asks for "completed".
      if (path === '/signer/download/:token') continue;
      if (!/signingRefusal\(|assertActiveSigningState\(/.test(handler))
        open.push(`${file} ${path}`);
    }
  }
  expect(open).toEqual([]);
});
