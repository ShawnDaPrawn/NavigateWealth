/**
 * POST /signer/submit and the fields a rule kept from the signer. Whatever a
 * field holds is printed on the signed document, so a block that was never
 * shown ("only when the box is ticked") must hold nothing afterwards, also
 * when an older signing page, still open somewhere, sends values for it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'npm:hono';
import { kvStore, request } from './helpers/contract-harness.ts';
import { EsignKeys as keys } from '../esign-keys.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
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
vi.mock('../supabase-sdk.ts', () => ({ createClient: vi.fn() }));
vi.mock('../email-service.ts', () => ({ sendEmail: vi.fn(async () => true) }));
vi.mock('../webhook-service.ts', () => ({ emitWebhookEvent: vi.fn(async () => undefined) }));
vi.mock('../esign-inapp-notifications.ts', () => ({ enqueue: vi.fn(async () => undefined) }));
vi.mock('../esign-completion-queue.ts', () => ({
  enqueueCompletion: vi.fn(async () => true),
  kickCompletionDrain: vi.fn(),
}));
vi.mock('../idempotency.ts', () => ({
  requireIdempotency: () => (_: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../esign-rate-limit.ts', () => ({
  rateLimit: () => (_: unknown, next: () => Promise<void>) => next(),
}));

const app = new Hono();
app.route('/', (await import('../esign-signer-submit-routes.ts')).default);

const SIGNATURE = 'data:image/png;base64,U0lHTkFUVVJF';
const ifMarried = {
  conditional: { rules: [{ sourceFieldId: 'married', operator: 'is_checked' }] },
};
/** The signer's own fields: a signature, a tick box and a block for the spouse. */
const FIELDS: Record<string, object> = {
  signature: { type: 'signature' },
  married: { type: 'checkbox', required: false },
  spouseName: {
    type: 'text',
    value: 'Bob Example',
    metadata: { ...ifMarried, prefill: { token: 'client.name', locked: true } },
  },
  regime: { type: 'text', value: 'In community', metadata: ifMarried },
  spouseSignature: { type: 'signature', metadata: ifMarried },
  spouseDate: { type: 'auto_date', metadata: ifMarried },
};

beforeEach(() => {
  kvStore.clear();
  kvStore.set(keys.envelope('env'), {
    id: 'env',
    title: 'Consent',
    status: 'sent',
    signing_mode: 'sequential',
    expires_at: new Date(Date.now() + 86_400_000).toISOString(),
  });
  kvStore.set(keys.envelopeSigners('env'), ['ann']);
  kvStore.set(keys.PREFIX_SIGNER + 'ann', {
    id: 'ann',
    envelope_id: 'env',
    name: 'Ann Example',
    email: 'ann@example.com',
    order: 1,
    status: 'sent',
    requires_otp: false,
    access_token: 'token-ann',
  });
  kvStore.set(keys.signerToken('token-ann'), 'ann');
  setFields(FIELDS);
});

function setFields(fields: Record<string, object>) {
  kvStore.set(keys.envelopeFields('env'), Object.keys(fields));
  for (const [id, field] of Object.entries(fields)) {
    kvStore.set(keys.field(id), {
      id,
      envelope_id: 'env',
      signer_id: 'ann',
      page: 1,
      required: true,
      ...field,
    });
  }
}

/** Submits the values and answers with what every field holds afterwards. */
async function submit(values: Record<string, string>) {
  const entries = Object.entries(values).map(([field_id, value]) => ({ field_id, value }));
  const res = await request(app, '/signer/submit', {
    method: 'POST',
    auth: false,
    body: { access_token: 'token-ann', signature_data: entries, field_values: entries },
  });
  expect(res.status).toBe(200);
  return Object.fromEntries(
    (kvStore.get(keys.envelopeFields('env')) as string[]).map((id) => [
      id,
      (kvStore.get(keys.field(id)) as { value?: string }).value,
    ]),
  );
}

describe('a block shown only when a box is ticked', () => {
  it('holds nothing when the box was not ticked, whatever was sent for it', async () => {
    const stored = await submit({ signature: SIGNATURE, spouseSignature: SIGNATURE });
    expect(stored).toEqual({
      signature: SIGNATURE,
      married: undefined,
      spouseName: '',
      regime: '',
      spouseSignature: '',
      spouseDate: undefined,
    });
  });

  it('keeps its details, the answers and the date when the box was ticked', async () => {
    const stored = await submit({
      signature: SIGNATURE,
      married: 'true',
      // The page cannot change a detail the sender locked.
      spouseName: 'Somebody Else',
      regime: 'Out of community',
      spouseSignature: SIGNATURE,
    });
    expect(stored).toMatchObject({
      married: 'true',
      spouseName: 'Bob Example',
      regime: 'Out of community',
      spouseSignature: SIGNATURE,
      spouseDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });
});

describe('a rule about a date or a computed field', () => {
  // On the page the date is there from the start, and a field that a formula
  // fills counts as empty. Read otherwise here, an answer the signer gave
  // would be thrown away.
  it('hides on the server what it hid on the page, and nothing else', async () => {
    const shownIf = (sourceFieldId: string, operator: string) => ({
      type: 'text',
      value: 'From the sender',
      metadata: { conditional: { rules: [{ sourceFieldId, operator }] } },
    });
    setFields({
      signedOn: { type: 'auto_date' },
      total: { type: 'text', metadata: { calculated: { formula: '1 + 1' } } },
      withDate: shownIf('signedOn', 'is_filled'),
      withoutDate: shownIf('signedOn', 'is_empty'),
      withTotal: shownIf('total', 'is_filled'),
      withoutTotal: shownIf('total', 'is_empty'),
    });
    const stored = await submit({ total: '2.00', withDate: 'Mine', withoutTotal: 'Mine too' });
    expect(stored).toEqual({
      signedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      total: '2.00',
      withDate: 'Mine',
      withoutDate: '',
      withTotal: '',
      withoutTotal: 'Mine too',
    });
  });
});
