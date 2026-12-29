/**
 * A sender may turn, move and remove pages before sending. The fields were
 * placed on the pages as they were, so each has to land on the same spot of its
 * page afterwards. Where that spot is, is read from pdf.js, which shows the
 * document to the sender and to the signer.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

// The routes, the documents and their records are real. Files stay in memory, and nothing is sent.
const io = vi.hoisted(() => ({
  pass: () => (_: unknown, next: () => Promise<void>) => next(),
  files: new Map<string, Uint8Array>(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(['admin'], 'NO'),
  getAuthContext: async () => ({ user: { id: 'firm', email: 'adviser@example.org' } }),
  AuthError: class extends Error {},
}));
vi.mock('../esign-rate-limit.ts', () => ({ rateLimit: io.pass }));
vi.mock('../idempotency.ts', () => ({ requireIdempotency: io.pass }));
vi.mock('../esign-postgres-repo.ts', () => ({
  esignPgRepo: new Proxy({}, { get: () => async () => undefined }),
  dualWriteEnabled: false,
}));
vi.mock('../esign-sender.ts', () => ({ documentSender: async () => ({ name: 'Adviser' }) }));
vi.mock('../esign-invitations.ts', () => ({ inviteToSign: async () => true }));
vi.mock('../esign-storage.ts', () => ({
  downloadDocument: async (path: string) => io.files.get(path),
  uploadPreparedPdf: async (kind: string, id: string, pdf: Uint8Array) => {
    io.files.set(`${kind}/${id}`, pdf);
    return `${kind}/${id}`;
  },
  calculateHash: async () => 'hash',
}));

import { applyManifest, moveFields, type RotationDegrees } from '../esign-pdf-transform.ts';
import app from '../esign-documents-routes.ts';
import { getEnvelopeDetails } from '../esign-services.ts';
import { EsignKeys } from '../esign-keys.ts';
import * as kv from '../kv_store.tsx';
import { kvStore, request } from './helpers/contract-harness.ts';

/** A4 upright, a page scanned sideways, and one with a cropped edge. */
async function document() {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  pdf.addPage([595, 842]).setRotation(degrees(90));
  pdf.addPage([700, 900]).setCropBox(50, 40, 595, 842);
  return pdf.save();
}

/** Where a point of the page itself is shown, from the top left corner, and the size shown. */
async function shown(pdf: Uint8Array, page: number, point: [number, number]) {
  const file = await getDocument({ data: pdf.slice(), isEvalSupported: false }).promise;
  const view = (await file.getPage(page)).getViewport({ scale: 1 });
  const [x, y] = view.convertToViewportPoint(...point);
  return { x, y, width: view.width, height: view.height };
}

const SIZE = { width: 180, height: 40 };
const fieldOver = (page: number, spot: Awaited<ReturnType<typeof shown>>) => ({
  id: 'signature',
  page,
  x: ((spot.x - SIZE.width / 2) / spot.width) * 100,
  y: ((spot.y - SIZE.height / 2) / spot.height) * 100,
  ...SIZE,
});

it('stores what the pages share only once', async () => {
  const pdf = await PDFDocument.create();
  const logo = pdf.context.register(
    pdf.context.stream(crypto.getRandomValues(new Uint8Array(30_000)), { Type: 'XObject' }),
  );
  for (let page = 0; page < 10; page++) pdf.addPage().node.newXObject('Logo', logo);
  const source = await pdf.save();
  const { pdfBuffer, pageCount } = await applyManifest(source, {
    version: 1,
    pages: Array.from({ length: 9 }, (_, i) => ({ sourcePage: i + 1, rotation: 90 as const })),
  });
  expect(pageCount).toBe(9);
  expect(pdfBuffer.length).toBeLessThan(source.length * 1.2);
});

describe('fields on changed pages', () => {
  const turns: RotationDegrees[] = [0, 90, 180, 270];
  it.each([1, 2, 3].flatMap((page) => turns.map((turn) => [page, turn] as const)))(
    'keeps a field of page %i on its spot when the page is turned by %i degrees',
    async (page, rotation) => {
      const source = await document();
      const signatureLine: [number, number] = [330, 300];
      const field = fieldOver(page, await shown(source, page, signatureLine));

      const pages = [1, 2, 3].map((sourcePage) => ({ sourcePage, rotation: 0 as const }));
      const changed = pages.map((p) => (p.sourcePage === page ? { ...p, rotation } : p));
      const result = await applyManifest(source, { version: 1, pages: changed });
      const [moved] = moveFields([field], result);

      const line = await shown(result.pdfBuffer, page, signatureLine);
      expect((moved.x / 100) * line.width + SIZE.width / 2).toBeCloseTo(line.x, 3);
      expect((moved.y / 100) * line.height + SIZE.height / 2).toBeCloseTo(line.y, 3);
      expect(moved).toMatchObject({ id: 'signature', page, ...SIZE });
    },
  );

  it('moves a field with its page, and leaves out the fields of a removed page', async () => {
    const result = await applyManifest(await document(), {
      version: 1,
      pages: [
        { sourcePage: 3, rotation: 0 },
        { sourcePage: 1, rotation: 0 },
      ],
    });
    const place = { x: 10, y: 20, ...SIZE };
    expect(
      moveFields(
        [
          { id: 'a', page: 1, ...place },
          { id: 'b', page: 2, ...place },
          { id: 'c', page: 3, ...place },
          { id: 'no page yet' },
        ],
        result,
      ),
    ).toEqual([
      { id: 'a', page: 2, ...place },
      { id: 'c', page: 1, ...place },
      { id: 'no page yet' },
    ]);
  });

  it('keeps a field inside the page that was turned', async () => {
    const source = await document();
    // Along the left edge of the upright page: turned, that edge is the top.
    const field = { page: 1, x: 0, y: 45, width: 300, height: 30 };
    const result = await applyManifest(source, {
      version: 1,
      pages: [{ sourcePage: 1, rotation: 90 }],
    });
    const wide = { page: 1, x: 0, y: 0, width: 900, height: 30 };
    const [moved, tooWide] = moveFields([field, wide], result);
    expect(moved.x).toBeGreaterThanOrEqual(0);
    expect((moved.x / 100) * 842 + 300).toBeLessThanOrEqual(842);
    expect((moved.y / 100) * 595 + 30).toBeLessThanOrEqual(595);
    expect(tooWide.x).toBe(0);
  });
});

describe('sending a draft whose pages were changed', () => {
  const signature = { type: 'signature', signerIndex: 0, page: 1, x: 10, y: 30, ...SIZE };
  const send = (...fields: object[]) =>
    request(app, '/envelopes/draft/invites', {
      method: 'POST',
      body: { signers: [{ name: 'A Client', email: 'client@example.org' }], fields },
    });
  const changesTo = (id: string) => EsignKeys.envelopeDocumentManifest('draft', id);
  const turned = (sourcePage: number) => ({ version: 1, pages: [{ sourcePage, rotation: 90 }] });

  beforeEach(async () => {
    kvStore.clear();
    io.files.clear();
    kvStore.set(EsignKeys.envelope('draft'), {
      id: 'draft',
      firm_id: 'firm',
      status: 'draft',
      document_id: 'mandate',
    });
    for (const id of ['mandate', 'annexure']) {
      io.files.set(id, await document());
      kvStore.set(EsignKeys.PREFIX_DOCUMENT + id, { id, storage_path: id, page_count: 3 });
    }
  });

  it('puts the fields of every document on its changed pages', async () => {
    kvStore.set(
      EsignKeys.envelopeDocuments('draft'),
      ['mandate', 'annexure'].map((id, order) => ({ document_id: id, order, storage_path: id })),
    );
    // Of the second document, only page 3 is left, and turned.
    kvStore.set(changesTo('annexure'), turned(3));
    const inSecond = { ...signature, document_id: 'annexure' };
    const reply = await send(signature, inSecond, { ...inSecond, page: 3 });
    expect(reply.status, await reply.clone().text()).toBe(200);

    const [first, second, ...more] = (await getEnvelopeDetails('draft'))!.fields!;
    expect(more).toEqual([]);
    expect(first).toMatchObject({ page: 1, x: 10, y: 30 });
    // The middle of the box was 149.5 points from the left and 272.6 from the top.
    expect(second.page).toBe(4);
    expect((second.x / 100) * 842 + SIZE.width / 2).toBeCloseTo(842 - 272.6, 3);
    expect((second.y / 100) * 595 + SIZE.height / 2).toBeCloseTo(149.5, 3);
  });

  it('leaves the draft as it was when the sending fails after that', async () => {
    const drawn = { id: 'drawn', envelope_id: 'draft', ...signature };
    kvStore.set(EsignKeys.field('drawn'), drawn);
    kvStore.set(EsignKeys.envelopeFields('draft'), ['drawn']);
    kvStore.set(changesTo('mandate'), turned(1));
    const uploaded = kvStore.get(EsignKeys.PREFIX_DOCUMENT + 'mandate');

    // Everything is prepared, and then the envelope cannot be marked as sent.
    vi.mocked(kv.setIfFieldEquals).mockRejectedValueOnce(new Error('No answer'));
    expect((await send(signature)).status).toBe(500);
    expect(io.files.has('signing/draft')).toBe(true);
    expect(await getEnvelopeDetails('draft')).toMatchObject({
      status: 'draft',
      document: uploaded,
      fields: [drawn],
    });
    expect([...kvStore.keys()].filter((key) => key.startsWith('esign:field:'))).toEqual([
      EsignKeys.field('drawn'),
    ]);

    // Sent again, the page is turned once.
    expect((await send(signature)).status).toBe(200);
    const sent = await PDFDocument.load(io.files.get('signing/draft')!);
    expect(sent.getPages().map((page) => page.getRotation().angle)).toEqual([90]);
  });
});
