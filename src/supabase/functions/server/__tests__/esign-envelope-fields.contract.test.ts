import { Hono } from 'npm:hono';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { alignFileGlobal, kvStore, multipart, request } from './helpers/contract-harness.ts';
import { EsignKeys as keys } from '../esign-keys.ts';
import { mset } from '../kv_store.tsx';
import fields from '../esign-fields-routes.ts';
import envelopes from '../esign-envelopes-routes.ts';

// Exercise real ownership checks, validation, multipart parsing and record updates.
const io = vi.hoisted(() => ({
  pass: () => (_: unknown, next: () => Promise<void>) => next(),
  getEnvelopeDetails: vi.fn(),
  createEnvelope: vi.fn(),
  createDocument: vi.fn(),
  logAuditEvent: vi.fn(),
  mergeDocuments: vi.fn(),
  analyzeUploadedPdf: vi.fn(),
  uploadDocument: vi.fn(),
  validateDocument: vi.fn(),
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
    requireSuperAdmin: makeRoleGate(['super_admin'], 'FORBIDDEN', 'admin'),
    getAuthContext: () => ({ user: { id: 'sender', app_metadata: { firm_id: 'ours' } } }),
    AuthError: class extends Error {},
  };
});
vi.mock('../idempotency.ts', () => ({ requireIdempotency: io.pass }));
vi.mock('../esign-rate-limit.ts', () => ({ rateLimit: io.pass }));
vi.mock('../api-key-service.ts', () => ({ resolveApiKey: vi.fn() }));
vi.mock('../admin-audit-service.ts', () => ({
  AdminAuditService: { record: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('../esign-services.ts', () => io);
vi.mock('../esign-pdf-analysis.ts', () => io);
vi.mock('../esign-pdf.service.ts', () => ({ PDFService: io }));
vi.mock('../esign-storage.ts', () => ({
  ...io,
  initializeStorageBuckets: vi.fn(),
  getDocumentUrl: (path: string) => 'signed/' + path,
  calculateHash: () => 'file-hash',
  extractPageCount: () => 3,
}));

const app = new Hono().route('/', envelopes).route('/', fields);
const key = keys.envelope('e');
const index = keys.envelopeFields('e');
const draft = { id: 'e', firm_id: 'ours', status: 'draft', title: 'Offer' };
const originalFile = File;
beforeAll(async () => {
  await alignFileGlobal();
});
afterAll(() => {
  globalThis.File = originalFile;
});
beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  kvStore.set(key, draft);
  io.getEnvelopeDetails.mockImplementation((id: string) => kvStore.get(keys.envelope(id)));
  io.createEnvelope.mockResolvedValue({ envelopeId: 'e' });
  io.validateDocument.mockReturnValue({ valid: true });
  io.uploadDocument.mockResolvedValue({ path: 'stored.pdf' });
  io.analyzeUploadedPdf.mockResolvedValue({ candidates: [{ type: 'initials' }] });
});

async function call(method: string, path: string, body?: unknown, status = 200) {
  const res = await request(app, '/envelopes/e/' + path, { method, body });
  const data = await res.json();
  expect(res.status, JSON.stringify(data)).toBe(status);
  return data;
}
const audit = (action: string, metadata: unknown) =>
  expect(io.logAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({ envelopeId: 'e', actorId: 'sender', action, metadata }),
  );

describe('draft settings', () => {
  const patch = (body: unknown, status = 200) => call('PATCH', 'draft-settings', body, status);
  it('normalizes only editable settings, audits actual changes and ignores a duplicate save', async () => {
    const message = 'x'.repeat(1000);
    const values = {
      title: 'Revised',
      signing_mode: 'parallel',
      message,
      expires_at: '2027-04-01T10:00:00.000Z',
    };
    const { changed, envelope } = await patch({
      ...values,
      title: ' Revised ',
      message: ' ' + message + 'x',
      expires_at: '2027-04-01T12:00:00+02:00',
      expiryDays: 1,
      status: 'sent',
      firm_id: 'other',
    });
    expect(changed).toEqual({
      title: { from: 'Offer', to: 'Revised' },
      signing_mode: { from: 'sequential', to: 'parallel' },
      message: { from: null, to: message },
      expires_at: { from: null, to: values.expires_at },
    });
    expect(envelope).toMatchObject({ ...draft, ...values });
    expect(kvStore.get(key)).toEqual(envelope);
    audit('draft_settings_updated', { changed });
    expect(await patch(values)).toEqual({ success: true, changed: {}, envelope });
    expect(io.logAuditEvent).toHaveBeenCalledTimes(1);
    const cleared = await patch({ message: null, expires_at: null, signing_mode: 'invalid' });
    expect(cleared.envelope).toMatchObject({
      message: null,
      expires_at: null,
      signing_mode: 'parallel',
    });
  });

  it.each([
    [-1, 1],
    [3.8, 3],
    [400, 365],
  ])('bounds a relative expiry of %s days', async (expiryDays, days) => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const { envelope } = await patch({ expiryDays });
      expect(envelope.expires_at).toBe(new Date(days * 86400000).toISOString());
    } finally {
      now.mockRestore();
    }
  });

  it('rejects invalid settings before writing, including dates in otherwise valid edits', async () => {
    for (const body of [
      { title: ' x ' },
      { title: 'a'.repeat(201) },
      { title: 'Valid', expires_at: 'invalid' },
    ]) {
      await patch(body, 400);
    }
    expect(kvStore.get(key)).toEqual(draft);
    expect(io.logAuditEvent).not.toHaveBeenCalled();
  });

  it('locks sent envelopes and conceals missing and out-of-scope drafts', async () => {
    const edit = { title: 'Revised' };
    kvStore.set(key, { ...draft, status: 'sent' });
    await patch(edit, 400);
    kvStore.delete(key);
    const missing = await patch(edit, 404);
    for (const firm_id of ['theirs', null]) {
      kvStore.set(key, { ...draft, firm_id });
      expect(await patch(edit, 404)).toEqual(missing);
      expect(kvStore.get(key)).toEqual({ ...draft, firm_id });
    }
    expect(io.logAuditEvent).not.toHaveBeenCalled();
  });
});

describe('signature field editing', () => {
  const signature = { type: 'signature', page: 0, x: 4, y: 10 };
  const put = (fields: unknown[], status = 200) => call('PUT', 'fields', { fields }, status);
  it('preserves document and signer placement across autosaves and clears the last field', async () => {
    const optional = { ...signature, id: 'note', type: 'note', required: false };
    const note = { ...optional, value: 'Text', metadata: { size: 8 } };
    const placed = { ...signature, document_id: 'pdf2', signer_id: 'client' };
    const saved = await put([placed, note]);
    const first = saved.fields[0];
    expect(first).toMatchObject({
      ...placed,
      required: true,
      value: null,
      metadata: {},
      envelope_id: 'e',
    });
    expect(first.id).toEqual(expect.stringMatching(/^field-/));
    expect(kvStore.get(keys.field('note'))).toMatchObject(note);
    expect(kvStore.get(index)).toEqual([first.id, 'note']);
    audit('fields_updated', { fieldCount: 2 });
    await put([{ ...signature, x: -1 }], 400);
    expect(kvStore.get(index)).toEqual([first.id, 'note']);
    await put([first]);
    expect(kvStore.has(keys.field('note'))).toBe(false);
    const stored = kvStore.get(keys.field(first.id));
    expect(stored).toMatchObject({ ...placed, created_at: first.created_at });
    expect(await put([])).toEqual({ success: true, count: 0, fields: [] });
    expect(kvStore.has(keys.field(first.id))).toBe(false);
    expect(kvStore.get(index)).toEqual([]);
  });

  it('keeps the fields of a draft when a save fails, and those of another document always', async () => {
    const a = { ...signature, id: 'a' };
    await put([a]);
    const before = structuredClone([...kvStore]);
    vi.mocked(mset).mockRejectedValueOnce(new Error('connection lost'));
    await put([{ ...signature, id: 'b' }], 500);
    expect([...kvStore]).toEqual(before);

    kvStore.set(keys.field('theirs'), { ...signature, id: 'theirs', envelope_id: 'other' });
    await put([a, { ...signature, id: 'theirs', x: 99 }], 409);
    expect(kvStore.get(keys.field('theirs'))).toMatchObject({ envelope_id: 'other', x: 4 });
    expect(kvStore.get(index)).toEqual(['a']);
  });

  it.each(['inline', 'indexed'])(
    'moves and deletes one %s field without changing its sibling',
    async (format) => {
      const a = { ...signature, id: 'a' };
      const b = { ...signature, id: 'b' };
      const indexed = format === 'indexed';
      if (indexed) await put([a, b]);
      else kvStore.set(index, [a, b]);
      const path = 'fields/a';
      const { field } = await call('PATCH', path, { x: 9 });
      expect(field).toMatchObject({ ...a, x: 9, updated_at: expect.any(String) });
      if (indexed) expect(kvStore.get(keys.field('a'))).toEqual(field);
      else expect(kvStore.get(index)).toEqual([field, b]);
      expect(await call('DELETE', path)).toEqual({ success: true, deletedFieldId: 'a' });
      expect(kvStore.get(index)).toEqual(indexed ? ['b'] : [b]);
      expect(kvStore.has(keys.field('a'))).toBe(false);
      audit('field_deleted', { fieldId: 'a' });
      await call('PATCH', path, { x: 5 }, 404);
      await call('DELETE', path, undefined, 404);
      expect(kvStore.get(index)).toEqual(indexed ? ['b'] : [b]);
    },
  );

  it('leaves the fields of a sent envelope as they are', async () => {
    // A studio left open in another tab still saves its draft. That used to
    // replace the fields people were signing, with what they had filled in.
    const signed = { ...signature, id: 'a', signer_id: 'client', value: 'Signed' };
    kvStore.set(key, { ...draft, status: 'partially_signed' });
    kvStore.set(index, ['a']);
    kvStore.set(keys.field('a'), signed);
    await put([signature], 409);
    await call('PATCH', 'fields/a', { value: 'Changed' }, 409);
    await call('DELETE', 'fields/a', undefined, 409);
    expect(kvStore.get(index)).toEqual(['a']);
    expect(kvStore.get(keys.field('a'))).toEqual(signed);
  });

  it('lists hydrated fields and reports a missing indexed record without recreating it', async () => {
    expect(await call('GET', 'fields')).toEqual({ fields: [], count: 0 });
    io.getEnvelopeDetails.mockResolvedValueOnce({ ...draft, fields: [signature] });
    expect(await call('GET', 'fields')).toEqual({ fields: [signature], count: 1 });
    await call('PATCH', 'fields/lost', { y: 2 }, 404);
    await call('DELETE', 'fields/lost', undefined, 404);
    kvStore.set(index, ['lost']);
    expect(await call('PATCH', 'fields/lost', { y: 2 }, 404)).toEqual({
      error: 'Field data not found',
    });
    expect(kvStore.has(keys.field('lost'))).toBe(false);
  });

  it.each(['PUT', 'GET', 'PATCH', 'DELETE'])(
    'guards %s before disclosing or changing stored fields',
    async (method) => {
      const path = ['GET', 'PUT'].includes(method) ? 'fields' : 'fields/a';
      const body = method === 'PUT' ? { fields: [] } : method === 'PATCH' ? { x: 1 } : undefined;
      kvStore.set(index, ['a']);
      kvStore.set(keys.field('a'), signature);
      io.getEnvelopeDetails.mockRejectedValueOnce(new Error('Unavailable'));
      expect(await call(method, path, body, 500)).toEqual({ error: 'Unavailable' });
      kvStore.delete(key);
      await call(method, path, body, 404);
      kvStore.set(key, { ...draft, firm_id: 'other' });
      expect(await call(method, path, body, 403)).toEqual({ error: 'Forbidden' });
      expect(kvStore.get(index)).toEqual(['a']);
      expect(kvStore.get(keys.field('a'))).toEqual(signature);
      expect(io.logAuditEvent).not.toHaveBeenCalled();
    },
  );
});

describe('multipart envelope upload', () => {
  const file = { name: 'file', filename: 'offer.pdf', value: 'A' };
  const first = Uint8Array.of(65);
  const context = { name: 'context', value: JSON.stringify({ title: 'Offer' }) };
  const upload = (...parts: Parameters<typeof multipart>[0]) =>
    request(app, '/envelopes/upload', { method: 'POST', form: multipart(parts) });

  it('stores a standalone PDF in the sender firm and returns placement suggestions', async () => {
    const res = await upload(file, context);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      envelope: { id: 'e', document: { url: 'signed/stored.pdf' } },
      field_candidates: [{ type: 'initials' }],
    });
    const { id } = io.createDocument.mock.calls[0][0];
    expect(io.uploadDocument).toHaveBeenCalledWith(
      'ours',
      id,
      first,
      file.filename,
      'application/pdf',
    );
    expect(io.createEnvelope).toHaveBeenCalledWith(
      expect.objectContaining({
        firmId: 'ours',
        clientId: 'standalone',
        signingMode: 'sequential',
        documentId: id,
        createdByUserId: 'sender',
        signers: [],
      }),
    );
    audit('document_uploaded', {
      filename: 'offer.pdf',
      pageCount: 3,
      hash: 'file-hash',
      fileCount: 1,
    });
  });

  it('merges PDFs in request order and keeps the draft if optional analysis fails', async () => {
    const files = { ...file, name: 'files' };
    const settings = {
      title: 'Cover & terms',
      clientId: 'c',
      signingMode: 'parallel',
      templateId: 't',
      templateVersion: 2,
    };
    io.mergeDocuments.mockResolvedValueOnce(Uint8Array.of(1, 2));
    io.analyzeUploadedPdf.mockRejectedValueOnce(new Error('Unsupported form'));
    const res = await upload(
      files,
      { ...files, value: 'B' },
      { name: 'context', value: JSON.stringify(settings) },
      context,
    );
    expect(await res.json()).toMatchObject({ field_candidates: [], envelope: { id: 'e' } });
    expect(io.mergeDocuments).toHaveBeenCalledWith([first, Uint8Array.of(66)]);
    expect(io.validateDocument).toHaveBeenCalledWith(first, 'offer.pdf');
    expect(io.createEnvelope).toHaveBeenCalledWith(expect.objectContaining(settings));
  });

  it('rejects missing files, missing titles and invalid PDFs before storage', async () => {
    for (const parts of [[context], [file], [file, { ...context, value: '{}' }]]) {
      expect((await upload(...parts)).status).toBe(400);
    }
    io.validateDocument.mockReturnValueOnce({ valid: false, error: 'Invalid PDF' });
    expect(await (await upload(file, context)).json()).toEqual({ error: 'Invalid PDF' });
    expect(io.uploadDocument).not.toHaveBeenCalled();
  });

  it('stops before document creation on storage failure and never audits a failed envelope', async () => {
    io.uploadDocument.mockResolvedValueOnce({ error: 'Offline' }).mockResolvedValueOnce({});
    for (const error of ['Offline', 'Upload failed']) {
      const res = await upload(file, context);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error });
    }
    expect(io.createDocument).not.toHaveBeenCalled();
    io.createEnvelope.mockResolvedValueOnce({ error: 'Unavailable' }).mockResolvedValueOnce({});
    for (const error of ['Unavailable', 'Failed to create envelope']) {
      const res = await upload(file, context);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error });
    }
    expect(io.logAuditEvent).not.toHaveBeenCalled();
  });
});
