// @vitest-environment node
/**
 * A packet through its routes, in the order a colleague's browser calls them:
 * one document per step, the start, the list, the cancel.
 *
 * `esign-packet-service.contract.test.ts` holds the chain from one envelope to
 * the next. Here the routes are asked, with the real storage, envelope and
 * template services behind them. Stand-ins: the key-value store, the file
 * bucket, the Postgres mirror, the sign-in service and the email provider.
 */
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  vi.stubGlobal('Deno', { env: { get: (key: string) => `test-${key}` } });
  return {
    files: new Map<string, Uint8Array>(),
    bucketSays: null as { message: string } | null,
    mail: [] as string[],
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../esign-postgres-repo.ts', () => ({
  esignPgRepo: { insertAudit: vi.fn(), upsertEnvelope: vi.fn(), upsertSigner: vi.fn() },
}));
vi.mock('../email-service.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../email-service.ts')>()),
  sendEmail: vi.fn(async ({ to }: { to: string }) => h.mail.push(to) > 0),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (role: string) => ({
        data: {
          user: {
            ...{ id: 'colleague-1', email: 'colleague@example.test', user_metadata: {} },
            app_metadata: { role },
          },
        },
        error: null,
      }),
      admin: { getUserById: async () => ({ data: { user: null }, error: { status: 404 } }) },
    },
    rpc: async () => ({
      data: { allowed: true, remaining: 9, resetAt: 4_000_000_000_000, blocked: false },
      error: null,
    }),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: Uint8Array) => {
          if (h.bucketSays) return { data: null, error: h.bucketSays };
          h.files.set(`${bucket}/${path}`, new Uint8Array(body));
          return { data: { path }, error: null };
        },
      }),
    },
  }),
}));

import { kvStore } from './helpers/contract-harness.ts';
import { EsignKeys } from '../esign-keys.ts';

const app = (await import('../esign-campaigns-routes.ts')).default;

async function ask(path: string, sent: { method?: string; body?: unknown; key?: string } = {}) {
  const form = sent.body instanceof FormData;
  const response = await app.request(path, {
    method: sent.method ?? (sent.body === undefined ? 'GET' : 'POST'),
    headers: {
      Authorization: 'Bearer admin',
      ...(sent.body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
      ...(sent.key ? { 'Idempotency-Key': sent.key } : {}),
    },
    body: form ? (sent.body as FormData) : sent.body && JSON.stringify(sent.body),
  } as RequestInit);
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

async function pdf(pages: number, change: (made: PDFDocument) => void = () => undefined) {
  const made = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) made.addPage().drawText(`Page ${i + 1}. `.repeat(40));
  change(made);
  return made.save({ useObjectStreams: false });
}

function upload(bytes: Uint8Array | null, name = 'mandate.pdf') {
  const body = new FormData();
  if (bytes) body.set('file', new File([bytes as BlobPart], name, { type: 'application/pdf' }));
  return ask('/documents/upload', { body });
}

const template = (id: string, name: string) =>
  kvStore.set(EsignKeys.template(id), {
    ...{ id, name, version: 1, documents: [], recipients: [], fields: [] },
    signingMode: 'sequential',
  });

const THANDI = { name: 'Thandi Made-Up', email: 'thandi@example.test', role: 'Client', order: 1 };

/** Two templates, the packet made of them, and one stored document for each step. */
async function readyToStart() {
  template('t-1', 'Mandate');
  template('t-2', 'Risk disclosure');
  const steps = [{ templateId: 't-1' }, { templateId: 't-2' }];
  const { packet } = (await ask('/packets', { body: { name: 'New client', steps } })).body;
  const documentIdsByStep: string[] = [];
  for (const pages of [1, 2]) {
    documentIdsByStep.push((await upload(await pdf(pages))).body.documentId);
  }
  return { packetId: packet.id as string, recipients: [THANDI], documentIdsByStep };
}

beforeEach(() => {
  kvStore.clear();
  h.files.clear();
  h.bucketSays = null;
  h.mail = [];
});

describe('the document of a step', () => {
  it('is stored as it was given, with its pages counted', async () => {
    const bytes = await pdf(3);
    const { status, body } = await upload(bytes, 'Mandate 2027.pdf');

    expect(status).toBe(200);
    expect(body.pageCount).toBe(3);
    const stored = kvStore.get(EsignKeys.PREFIX_DOCUMENT + body.documentId) as any;
    expect(stored).toMatchObject({ original_filename: 'Mandate 2027.pdf', hash: body.hash });
    const [[address, file]] = [...h.files];
    expect(address.endsWith(stored.storage_path)).toBe(true);
    expect(Buffer.from(file).equals(Buffer.from(bytes))).toBe(true);
  });

  it.each([
    ['nothing at all', async () => upload(null), /^file required$/],
    ['a Word file', async () => upload(await pdf(1), 'mandate.docx'), /^Only a PDF can be sent/],
    ['a text named .pdf', async () => upload(Buffer.alloc(2000, 'x')), /Missing PDF header/],
    [
      'a PDF locked against changes',
      async () =>
        upload(
          await pdf(1, (made) => {
            const lock = made.context.obj({ Filter: 'Standard', V: 2, R: 3, P: -44 });
            made.context.trailerInfo.Encrypt = made.context.register(lock);
          }),
        ),
      /^This PDF is locked against changes/,
    ],
  ])('is refused when it is %s, and nothing is stored', async (_what, send, reason) => {
    const { status, body } = await send();

    expect(status).toBe(400);
    expect(body.error).toMatch(reason);
    expect(h.files.size).toBe(0);
  });

  it('says in a sentence that it could not be stored, and keeps no record of it', async () => {
    h.bucketSays = { message: 'new row violates row-level security policy' };
    const { status, body } = await upload(await pdf(1));

    expect(status).toBe(500);
    expect(body.error).toBe('The file could not be stored. Please try again in a moment.');
    expect([...kvStore.keys()].filter((k) => k.startsWith(EsignKeys.PREFIX_DOCUMENT))).toEqual([]);
  });
});

describe('a packet that is started', () => {
  it('sends the first document, is on the list, and leaves the rest unsent when cancelled', async () => {
    const started = await ask('/packet-runs', { body: await readyToStart() });

    expect(started.status).toBe(200);
    expect(started.body.warning).toBeUndefined();
    expect(started.body.run.steps[0].envelope_id).toBe(started.body.firstEnvelopeId);
    expect(h.mail).toEqual(['thandi@example.test']);

    const { id } = started.body.run;
    expect((await ask('/packet-runs')).body.runs.map((run: any) => run.id)).toEqual([id]);
    expect((await ask(`/packet-runs/${id}`)).body.run).toMatchObject({ id, status: 'running' });

    const { body } = await ask(`/packet-runs/${id}/cancel`, { method: 'POST' });
    expect(body.run.status).toBe('cancelled');
    expect(body.run.steps[1].status).toBe('skipped');
  });

  it('is started once when the browser asks twice', async () => {
    const body = await readyToStart();
    const first = await ask('/packet-runs', { body, key: 'pressed-start-once' });
    const again = await ask('/packet-runs', { body, key: 'pressed-start-once' });

    expect(again.body.run.id).toBe(first.body.run.id);
    expect((await ask('/packet-runs')).body.runs).toHaveLength(1);
    expect(h.mail).toHaveLength(1);
  });

  it('says why when its first document cannot be sent', async () => {
    const body = await readyToStart();
    kvStore.delete(EsignKeys.template('t-1'));
    const started = await ask('/packet-runs', { body });

    expect(started.body.warning).toMatch(/not found/);
    expect(started.body.run.status).toBe('failed');
    expect(h.mail).toEqual([]);
  });

  it.each([
    ['no packet', { packetId: '' }, /packetId required/],
    ['a packet that is gone', { packetId: 'gone' }, /^Packet not found$/],
    ['nobody to sign', { recipients: [] }, /At least one recipient/],
    ['no documents', { documentIdsByStep: [] }, /one per step/],
    ['a document too few', { documentIdsByStep: ['one'] }, /^Expected 2 document/],
  ])('is refused with %s, and sends nothing', async (_what, wrong, reason) => {
    const { status, body } = await ask('/packet-runs', {
      body: { ...(await readyToStart()), ...wrong },
    });

    expect(status).toBe(400);
    expect(body.error).toMatch(reason);
    expect((await ask('/packet-runs')).body.runs).toEqual([]);
    expect(h.mail).toEqual([]);
  });

  it('cannot be cancelled once it is finished', async () => {
    const { run } = (await ask('/packet-runs', { body: await readyToStart() })).body;
    kvStore.set(EsignKeys.packetRun(run.id), { ...run, status: 'completed' });

    const { status, body } = await ask(`/packet-runs/${run.id}/cancel`, { method: 'POST' });
    expect(status).toBeGreaterThanOrEqual(400);
    expect(body.error).toBe('Run already completed');
  });
});
