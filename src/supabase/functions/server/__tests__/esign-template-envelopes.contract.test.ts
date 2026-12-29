import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { kvStore, request } from './helpers/contract-harness.ts';
import { EsignKeys as keys } from '../esign-keys.ts';
import app from '../esign-templates-routes.ts';

// Keep the template service, document ordering, field mapping and KV records together.
const io = vi.hoisted(() => ({
  pass: () => (_: unknown, next: () => Promise<void>) => next(),
  download: vi.fn(),
  upload: vi.fn(),
  transform: vi.fn(),
  document: vi.fn(),
  create: vi.fn(),
  details: vi.fn(),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAdmin: makeRoleGate(['admin'], 'FORBIDDEN'),
    getAuthContext: async () => ({ userId: 'admin', user: { id: 'admin' } }),
    AuthError: class extends Error {},
  };
});
vi.mock('../esign-rate-limit.ts', () => ({ rateLimit: io.pass }));
vi.mock('../idempotency.ts', () => ({ requireIdempotency: io.pass }));
vi.mock('../esign-route-helpers.ts', () => ({
  ensureStorageBuckets: vi.fn(),
  resolveFirmId: () => 'firm',
}));
vi.mock('../esign-services.ts', () => ({
  createDocument: io.document,
  createEnvelope: io.create,
  getEnvelopeDetails: io.details,
}));
vi.mock('../esign-pdf-transform.ts', async (original) => ({
  ...(await original<typeof import('../esign-pdf-transform.ts')>()),
  applyManifest: io.transform,
}));
vi.mock('../esign-storage.ts', () => ({
  downloadDocument: io.download,
  uploadDocument: io.upload,
  extractPageCount: () => 3,
  calculateHash: async () => 'hash',
  getDocumentUrl: async (path: string) => 'signed/' + path,
}));

const source = { name: 'Mandate', fromEnvelopeId: 'original' };
const sync = '/saved/from-envelope';
const draft = '/saved/materialise-draft';
const first = { document_id: 'a', order: 0, original_filename: 'a.pdf', storage_path: 'source/a' };
const second = { document_id: 'b', order: 1, display_name: 'b.pdf', storage_path: 'source/b' };
const savedDocs = [{ documentId: 's', storagePath: 'saved/s' }];
const saved = { id: 'saved', version: 2, name: 'Consent', documents: savedDocs };
const envelope = keys.envelope('original');
const docs = keys.envelopeDocuments('original');

async function post(path: string, body?: unknown, status = 200) {
  const response = await request(app, '/templates' + path, { method: 'POST', body });
  const data = await response.json();
  expect(response.status, JSON.stringify(data)).toBe(status);
  return data;
}

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  kvStore.set(envelope, { id: 'original', document_id: 'a', status: 'draft' });
  kvStore.set(docs, [first]);
  kvStore.set(keys.template('saved'), saved);
  io.download.mockResolvedValue('original bytes');
  io.transform.mockResolvedValue({ pdfBuffer: 'transformed bytes', placed: {} });
  io.upload.mockImplementation(async (firm, id) => ({ path: firm + '/' + id }));
  io.create.mockResolvedValue({ envelopeId: 'new' });
  io.details.mockResolvedValue({ id: 'new', document: { page_count: 3 } });
});

describe('template snapshots', () => {
  it('keeps slot identities distinct for duplicate emails and never stores prior client credentials', async () => {
    const person = { email: 'a@example.org', accessCode: 'private', name: 'Client name' };
    const witness = { ...person, recipientKey: 'w', order: 2, role: ' Witness ' };
    kvStore.set(envelope, {
      id: 'original',
      status: 'draft',
      firm_id: 'firm',
      signing_mode: 'parallel',
      message: 'Please sign',
      created_at: '2025-01-01',
      expires_at: '2025-01-15',
      draft_signers: [
        { ...witness, kind: 'witness', otpRequired: true },
        { ...person, recipientKey: 'c', order: 1, role: 'Client' },
      ],
    });
    kvStore.set(docs, [second, first]);
    kvStore.set(keys.envelopeDocumentManifest('original', 'b'), { pages: [2, 1] });
    const legacy = { id: 'legacy', signer_id: person.email };
    kvStore.set(keys.envelopeFields('original'), ['sig', null, 'absent', legacy]);
    const sig = { id: 'sig', document_id: 'b', signer_id: 'w', required: false };
    kvStore.set(keys.field('sig'), sig);
    const { template } = await post('', source);
    expect(template).toMatchObject({
      signingMode: 'parallel',
      defaultMessage: 'Please sign',
      defaultExpiryDays: 14,
    });
    expect(template.recipients).toEqual([
      { name: 'Client', role: 'Client', email: '', order: 1, otpRequired: false },
      { name: 'Witness', role: 'Witness', email: '', order: 2, otpRequired: true, kind: 'witness' },
    ]);
    const [a, b] = template.documents;
    expect(template.fields).toMatchObject([
      { key: 'sig', recipientIndex: 1, documentId: b.documentId, required: false },
      { key: 'legacy', recipientIndex: 0, documentId: a.documentId, required: true },
    ]);
    expect(io.upload).toHaveBeenCalledWith(
      'firm',
      b.documentId,
      'transformed bytes',
      'b.pdf',
      'application/pdf',
    );
    expect(kvStore.get(keys.template(template.id))).toEqual(template);
    const { documents, documentMap, envelope: newEnvelope } = await materialise(template.id);
    expect(kvStore.get(keys.envelopeDocuments('new'))).toEqual(documents);
    expect(documentMap).toEqual({
      [a.documentId]: documents[0].document_id,
      [b.documentId]: documents[1].document_id,
    });
    expect(newEnvelope.document.url).toBe('signed/' + documents[0].storage_path);
  });

  it('rebuilds from persisted signer IDs and pins the previous template version', async () => {
    kvStore.set(keys.envelopeSigners('original'), ['w', 'c']);
    const witness = { id: 'w', order: 2, role: 'Witness', requires_otp: true };
    kvStore.set(keys.PREFIX_SIGNER + 'w', witness);
    kvStore.set(keys.PREFIX_SIGNER + 'c', { id: 'c' });
    kvStore.set(keys.envelopeFields('original'), [{ id: 'a', signer_id: 'w' }, { id: 'b' }]);
    kvStore.set(keys.envelopeDocumentManifest('original', 'a'), { pages: [1] });
    const envelopeId = 'original';
    const changes = { envelopeId, name: ' Updated ', description: ' New ', category: ' Forms ' };
    const { template } = await post(sync, changes);
    const labels = { name: 'Updated', description: 'New', category: 'Forms' };
    expect(template).toMatchObject({
      version: 3,
      ...labels,
      defaultExpiryDays: 30,
      recipients: [
        { name: '', order: 1 },
        { name: 'Witness', otpRequired: true },
      ],
      fields: [{ recipientIndex: 1 }, { recipientIndex: 0 }],
    });
    expect(io.transform).toHaveBeenCalledWith('original bytes', { pages: [1] });
    expect(kvStore.get(keys.templateVersion('saved', 2))).toMatchObject(saved);
    kvStore.set(keys.envelopeFields('original'), 'legacy');
    const { template: again } = await post(sync, { envelopeId });
    expect(again).toMatchObject({ ...labels, fields: [], version: 4 });
  });

  it.each([sync, draft])('blocks client access to %s before touching storage', async (path) => {
    const res = await request(app, '/templates' + path, {
      method: 'POST',
      as: 'client',
      body: { envelopeId: 'original' },
    });
    expect(res.status).toBe(403);
    expect(io.download).not.toHaveBeenCalled();
  });

  it('rejects malformed syncs and missing records before upload', async () => {
    await post(sync, undefined, 400);
    await post(sync, {}, 400);
    await post('/missing/from-envelope', { envelopeId: 'original' }, 404);
    await post(sync, { envelopeId: 'missing' }, 404);
    expect(io.upload).not.toHaveBeenCalled();
    expect(kvStore.get(keys.template('saved'))).toEqual(saved);
  });

  it.each([
    ['no documents', 409, 'This document has no file yet, so it cannot be saved as a template.'],
    [
      'missing path',
      409,
      'The file "template.pdf" is no longer in storage, so the template was not saved.',
    ],
    [
      'download failure',
      500,
      'The file "a.pdf" could not be read, so the template was not saved. Please try again.',
    ],
    [
      'upload failure',
      500,
      'The file "a.pdf" could not be copied, so the template was not saved. Please try again.',
    ],
  ])('says why on %s, and leaves the template index untouched', async (failure, status, error) => {
    if (failure === 'no documents') kvStore.set(docs, []);
    if (failure === 'missing path') kvStore.set(docs, [{ document_id: 'a' }]);
    if (failure === 'download failure') io.download.mockResolvedValueOnce(null);
    if (failure === 'upload failure') io.upload.mockResolvedValueOnce({ error: 'full' });
    expect(await post('', source, status)).toEqual({ error });
    expect(kvStore.has(keys.templatesList())).toBe(false);
    expect(io.document).not.toHaveBeenCalled();
  });

  it('says so when the document the template should come from is gone', async () => {
    kvStore.delete(envelope);
    expect(await post('', source, 404)).toEqual({
      error: 'This document no longer exists, so it cannot be saved as a template.',
    });
  });
});

describe('a template saved from a document whose pages were changed', () => {
  // Page 3 comes first, page 1 follows on its side, page 2 is removed.
  const manifest = {
    version: 1,
    pages: [
      { sourcePage: 3, rotation: 0 },
      { sourcePage: 1, rotation: 90 },
    ],
  };
  const box = { type: 'signature', signer_id: 'w', x: 10, y: 80, width: 200, height: 50 };
  const placed = [1, 2, 3].map((page) => ({ ...box, id: 'on-' + page, page }));

  beforeEach(async () => {
    const pdf = await PDFDocument.create();
    for (let page = 0; page < 3; page++) pdf.addPage([600, 800]);
    io.download.mockResolvedValue(await pdf.save());
    const real = await vi.importActual<typeof import('../esign-pdf-transform.ts')>(
      '../esign-pdf-transform.ts',
    );
    io.transform.mockImplementation(real.applyManifest);
    kvStore.set(keys.envelopeDocumentManifest('original', 'a'), manifest);
    kvStore.set(keys.envelopeFields('original'), placed);
  });

  it('has its fields on the pages they were placed on', async () => {
    const { template } = await post('', source);
    expect(template.fields).toEqual([
      // The middle of the box, 160 and 665 points into the page, is 135 and 160 into it now.
      expect.objectContaining({ key: 'on-1', page: 2, x: (35 / 800) * 100, y: (135 / 600) * 100 }),
      expect.objectContaining({ key: 'on-3', page: 1, x: 10, y: 80 }),
    ]);
  });

  it('starts from the uploaded file when a sending that failed left a prepared copy', async () => {
    kvStore.set(keys.PREFIX_DOCUMENT + 'a', {
      storage_path: 'signing/a',
      original_storage_path: 'source/a',
    });
    await post('', source);
    expect(io.download.mock.calls).toEqual([['source/a']]);
  });

  it('takes a sent document as it was sent', async () => {
    kvStore.set(envelope, { id: 'original', document_id: 'a', status: 'sent' });
    kvStore.set(keys.PREFIX_DOCUMENT + 'a', {
      storage_path: 'signing/a',
      original_storage_path: 'source/a',
    });
    const { template } = await post('', source);
    expect(io.download.mock.calls).toEqual([['signing/a']]);
    expect(io.transform).not.toHaveBeenCalled();
    expect(template.fields.map((field: { page: number }) => field.page)).toEqual([1, 2, 3]);
  });
});

async function materialise(id: string) {
  const packet = { campaignId: 'c', packetRunId: 'r', packetStepIndex: 0 };
  const options = { title: ' Custom ', clientId: ' x ', message: 'Hi', expiryDays: -1, ...packet };
  const result = await post('/' + id + '/materialise-draft', options);
  expect(io.create).toHaveBeenCalledWith(
    expect.objectContaining({
      ...options,
      title: 'Custom',
      clientId: 'x',
      expiryDays: 1,
      documentId: result.documents[0].document_id,
      templateId: id,
      templateVersion: 1,
      signers: [],
    }),
  );
  return result;
}

describe('draft materialisation', () => {
  it('uses defaults for a legacy document without page metadata', async () => {
    io.details.mockResolvedValueOnce({ id: 'new' });
    const { documents } = await post(draft);
    expect(documents).toMatchObject([
      { original_filename: 'template.pdf', page_count: 3, added_by_user_id: 'admin' },
    ]);
    expect(io.create).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Consent',
        expiryDays: 30,
        clientId: 'standalone',
        templateVersion: 2,
      }),
    );
    expect(kvStore.has(keys.envelopeDocuments('new'))).toBe(false);
  });

  it('stops before starting a draft if a document is unavailable', async () => {
    await post('/missing/materialise-draft', {}, 404);
    kvStore.set(keys.template('empty'), { id: 'empty' });
    await post('/empty/materialise-draft', {}, 400);
    io.download.mockResolvedValueOnce(null);
    expect(await post(draft, {}, 500)).toEqual({
      error: 'The template\'s file "template.pdf" could not be read. Please try again.',
    });
    io.upload.mockResolvedValueOnce({ error: 'storage unavailable' });
    expect(await post(draft, {}, 500)).toEqual({
      error: 'The template\'s file "template.pdf" could not be copied. Please try again.',
    });
    expect(io.create).not.toHaveBeenCalled();
  });

  it('reports creation and lookup failures instead of returning an incomplete draft', async () => {
    io.create.mockResolvedValueOnce({ error: 'unavailable' }).mockResolvedValueOnce({});
    expect((await post(draft, {}, 500)).error).toBe('unavailable');
    expect((await post(draft, {}, 500)).error).toBe('Failed to create envelope from template');
    expect(io.details).not.toHaveBeenCalled();
    io.details.mockResolvedValueOnce(null);
    expect((await post(draft, {}, 500)).error).toBe('Draft envelope could not be loaded');
  });
});
