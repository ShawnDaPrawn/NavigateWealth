// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormTemplateRecord } from '../../../../shared/form-prefill/types.ts';
import { kvStore, request, type RequestOptions } from './helpers/contract-harness.ts';
import { fnaAssignments, resetFnaHarness, seedFnaUser } from './helpers/fna-routes-harness.ts';
import app from '../form-template-routes.ts';

// Retain the actual PDF bytes between HTTP requests so the returned form can
// be reopened independently of the route's filledFields summary.
const storage = vi.hoisted(() => ({ upload: vi.fn(), download: vi.fn() }));
vi.mock('../supabase-sdk.ts', async () => {
  const { makeFnaSupabaseMock } = await import('./helpers/fna-routes-harness.ts');
  const { auth } = makeFnaSupabaseMock().createClient();
  return { createClient: () => ({ auth, storage: { from: () => storage } }) };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);

const body = { clientId: 'alice' };
const upload = { name: 'Client details', fileName: 'Details form.pdf', base64Content: '' };
const files = new Map<string, Uint8Array>();

beforeAll(async () => {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage();
  const form = pdf.getForm();
  form.createTextField('full_name').addToPage(page, { y: 600 });
  const resident = form.createCheckBox('resident');
  resident.addToPage(page, { y: 500 });
  resident.check();
  const contact = form.createRadioGroup('contact');
  contact.addOptionToPage('Phone', page, { y: 400 });
  contact.addOptionToPage('Post', page, { y: 350 });
  const currency = form.createDropdown('currency');
  currency.addOptions(['ZAR', 'USD']);
  currency.addToPage(page, { y: 300 });
  upload.base64Content = await pdf.saveAsBase64();
});

beforeEach(() => {
  vi.resetAllMocks();
  files.clear();
  kvStore.clear();
  resetFnaHarness();
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
  seedFnaUser('t', { id: 'adviser', role: 'adviser' });
  fnaAssignments.set(body.clientId, 'adviser');
  kvStore.set('user_profile:alice:personal_info', {
    firstName: 'Alex',
    lastName: 'Lee',
    resident: true,
    contact: 'Phone',
    currency: 'ZAR',
  });
  storage.upload.mockImplementation(async (path: string, bytes: Uint8Array) => {
    files.set(path, bytes.slice());
    return { error: null };
  });
  storage.download.mockImplementation(async (path: string) => {
    const bytes = files.get(path);
    return { data: bytes ? new Blob([bytes.slice()]) : null, error: null };
  });
});

afterEach(() => vi.unstubAllGlobals());

async function call(path: string, options: RequestOptions = {}, status = 200) {
  const res = await request(app, path, options);
  const json = await res.json();
  expect(res.status, json.error).toBe(status);
  expect(json.success).toBe(status === 200);
  return json;
}

async function createTemplate(): Promise<FormTemplateRecord> {
  return (await call('/', { method: 'POST', body: upload })).data;
}

async function mapProfileFields(template: FormTemplateRecord) {
  const fields = template.fields.map((field) => ({
    ...field,
    canonicalKey: field.canonicalKey ?? field.name,
  }));
  return call('/' + template.id + '/mappings', { method: 'PUT', body: { fields } });
}

describe('external form templates', () => {
  it('extracts fields, saves mappings and previews the values of the assigned client', async () => {
    const created = await createTemplate();
    expect(created).toMatchObject({
      createdBy: 'adviser',
      status: 'draft',
      storagePath: 'form-templates/' + created.id + '/Details_form.pdf',
      fields: [
        { name: 'full_name', label: 'full name', canonicalKey: 'derived:full_name' },
        { name: 'resident' },
        { name: 'contact' },
        { name: 'currency' },
      ],
    });
    expect(created.fields[1].canonicalKey).toBeUndefined();
    expect(created).not.toHaveProperty('base64Content');
    const { data: ready } = await mapProfileFields(created);
    expect(ready.status).toBe('ready');
    expect((await call('/')).data).toEqual([ready]);
    const { data: preview } = await call('/' + created.id + '/preview', { method: 'POST', body });
    expect(preview).toMatchObject({
      ...body,
      templateId: created.id,
      unmatchedFormFields: [],
      matches: [
        { formField: 'full_name', proposedValue: 'Alex Lee', confidence: 'derived' },
        { formField: 'resident', proposedValue: true },
        { formField: 'contact', proposedValue: 'Phone' },
        { formField: 'currency', proposedValue: 'ZAR' },
      ],
    });
    expect(storage.download).not.toHaveBeenCalled();
    expect(files.size).toBe(1);
  });

  it('returns a readable filled PDF and stores the identical bytes in the client’s document record on request', async () => {
    const template = await createTemplate();
    await mapProfileFields(template);
    const { data } = await call('/' + template.id + '/fill', {
      method: 'POST',
      body: { ...body, attachToDocuments: true },
    });
    expect(data).toMatchObject({
      fileName: 'filled-Details form.pdf',
      filledFields: ['full_name', 'resident', 'contact', 'currency'],
      unresolvedFields: [],
    });
    const pdf = await PDFDocument.load(data.filledBase64);
    const form = pdf.getForm();
    expect(form.getTextField('full_name').getText()).toBe('Alex Lee');
    expect(form.getCheckBox('resident').isChecked()).toBe(true);
    expect(form.getRadioGroup('contact').getSelected()).toBe('Phone');
    expect(form.getDropdown('currency').getSelected()).toEqual(['ZAR']);
    const { filePath, documentId } = data.attachedDocument;
    expect(filePath).toMatch(/^alice\/\d+_filled-Details_form\.pdf$/);
    const saved = files.get(filePath)!;
    expect(Buffer.from(saved).toString('base64')).toBe(data.filledBase64);
    expect(kvStore.get('document:alice:' + documentId)).toMatchObject({
      id: documentId,
      userId: 'alice',
      uploadedBy: 'adviser',
      filePath,
      fileSize: saved.length,
      fileName: data.fileName,
    });
    expect(Buffer.from(files.get(template.storagePath)!).toString('base64')).toBe(
      upload.base64Content,
    );
  });

  it('uses legacy stored bytes only when enabled and reports every unmapped field without attaching the PDF', async () => {
    const template = await createTemplate();
    const path = '/' + template.id + '/fill';
    files.clear();
    kvStore.set('form_template:' + template.id + ':file', { base64Content: upload.base64Content });
    const { data } = await call(path, { method: 'POST', body });
    expect(data.filledFields).toEqual(['full_name']);
    expect(data.unresolvedFields).toEqual(['resident', 'contact', 'currency']);
    expect(data.attachedDocument).toBeUndefined();
    expect(files.size).toBe(0);
    vi.stubGlobal('Deno', {
      env: {
        get: (name: string) => (name === 'FORM_TEMPLATE_ALLOW_KV_FALLBACK' ? 'false' : undefined),
      },
    });
    const missing = await call(path, { method: 'POST', body }, 404);
    expect(missing.error).toBe('Template file not found');
  });

  it('flags a stale mapping without losing valid fields and unchecks a false value', async () => {
    const template = await createTemplate();
    template.fields.push({
      id: 'obsolete',
      name: 'removed',
      label: 'Removed field',
      type: 'text',
      canonicalKey: 'profile_first_name',
    });
    await mapProfileFields(template);
    kvStore.set('user_profile:alice:personal_info', {
      firstName: 'Sam',
      resident: false,
      contact: 'Post',
      currency: 'USD',
    });
    const { data } = await call('/' + template.id + '/fill', { method: 'POST', body });
    expect(data.unresolvedFields).toEqual(['removed']);
    const pdf = await PDFDocument.load(data.filledBase64);
    const form = pdf.getForm();
    expect(form.getTextField('full_name').getText()).toBe('Sam');
    expect(form.getCheckBox('resident').isChecked()).toBe(false);
    expect(form.getRadioGroup('contact').getSelected()).toBe('Post');
    expect(form.getDropdown('currency').getSelected()).toEqual(['USD']);
  });

  it('leaves a box as the provider made it when the client’s record has nothing for it', async () => {
    const template = await createTemplate();
    await mapProfileFields(template);
    kvStore.set('user_profile:alice:personal_info', { firstName: 'Sam' });
    const { data } = await call('/' + template.id + '/fill', { method: 'POST', body });
    expect(data.filledFields).toEqual(['full_name']);
    expect(data.unresolvedFields).toEqual(['resident', 'contact', 'currency']);
    const form = (await PDFDocument.load(data.filledBase64)).getForm();
    // Ticked in the provider's file, and nothing on the record says otherwise.
    expect(form.getCheckBox('resident').isChecked()).toBe(true);
  });

  it('counts only the boxes that took their value', async () => {
    const template = await createTemplate();
    await mapProfileFields(template);
    kvStore.set('user_profile:alice:personal_info', {
      firstName: 'Sam',
      resident: 'sam@example.test',
      contact: 'By pigeon',
      currency: 'zar',
    });
    const { data } = await call('/' + template.id + '/fill', { method: 'POST', body });
    expect(data.filledFields).toEqual(['full_name', 'currency']);
    expect(data.unresolvedFields).toEqual(['resident', 'contact']);
    const form = (await PDFDocument.load(data.filledBase64)).getForm();
    expect(form.getCheckBox('resident').isChecked()).toBe(true);
    expect(form.getDropdown('currency').getSelected()).toEqual(['ZAR']);
  });

  it('writes answers and amounts as people do, in letters the form can show', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    const names = ['full_name', 'marital_status', 'gross_monthly_income', 'net_income', 'id_no'];
    names.forEach((name, i) => {
      pdf
        .getForm()
        .createTextField(name)
        .addToPage(page, { y: 600 - i * 60 });
    });
    pdf.getForm().getTextField('id_no').setMaxLength(6);
    const marriage = pdf.getForm().createRadioGroup('Marital status');
    marriage.addOptionToPage('Single', page, { y: 100 });
    marriage.addOptionToPage('Life partner', page, { y: 50 });
    const content = { ...upload, base64Content: await pdf.saveAsBase64() };
    const { data: template } = await call('/', { method: 'POST', body: content });
    kvStore.set('user_profile:alice:personal_info', {
      firstName: 'Ṱhilivhali',
      lastName: 'Ṋetshiavha',
      idNumber: '8506155012089',
      maritalStatus: 'life-partner',
      grossMonthlyIncome: 62500.5,
      netMonthlyIncome: 48000,
    });
    const { data: preview } = await call('/' + template.id + '/preview', { method: 'POST', body });
    expect(preview.matches.map((match: { proposedValue: unknown }) => match.proposedValue)).toEqual(
      ['Ṱhilivhali Ṋetshiavha', 'Life Partner', '62500.50', 48000, '8506155012089', 'Life Partner'],
    );
    const { data } = await call('/' + template.id + '/fill', { method: 'POST', body });
    const form = (await PDFDocument.load(data.filledBase64)).getForm();
    expect(names.map((name) => form.getTextField(name).getText())).toEqual([
      'Thilivhali Netshiavha',
      'Life Partner',
      '62500.50',
      '48000',
      undefined,
    ]);
    expect(form.getRadioGroup('Marital status').getSelected()).toBe('Life partner');
    // An ID number does not go into a box of six characters: neither cut, nor counted.
    expect(data.unresolvedFields).toEqual(['id_no']);
  });

  it('gives a passport number to the box that asks for one, and the ID number to no such box', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    ['ID number', 'Passport number'].forEach((name, i) =>
      pdf
        .getForm()
        .createTextField(name)
        .addToPage(page, { y: 600 - i * 60 }),
    );
    const content = { ...upload, base64Content: await pdf.saveAsBase64() };
    const { data: template } = await call('/', { method: 'POST', body: content });
    const written = async (record: Record<string, string>) => {
      kvStore.set('user_profile:alice:personal_info', record);
      const { data } = await call('/' + template.id + '/fill', { method: 'POST', body });
      const form = (await PDFDocument.load(data.filledBase64)).getForm();
      return [form.getTextField('ID number'), form.getTextField('Passport number')].map((box) =>
        box.getText(),
      );
    };
    expect(await written({ idNumber: '8506155012089' })).toEqual(['8506155012089', undefined]);
    // Somebody without an ID number: forms ask for "ID or passport" under either name.
    expect(await written({ passportNumber: 'A1234567' })).toEqual(['A1234567', 'A1234567']);
  });

  it('knows what kind each box is, and lists none that nothing can be written into', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    const form = pdf.getForm();
    form.createTextField('Surname').addToPage(page, { y: 600 });
    form.createButton('Print this form').addToPage('Print', page, { y: 500 });
    form.createCheckBox('Agreed').addToPage(page, { y: 400 });
    form.createOptionList('Funds').addToPage(page, { y: 300 });
    const content = { ...upload, base64Content: await pdf.saveAsBase64() };
    const { data } = await call('/', { method: 'POST', body: content });
    expect(data.fields).toEqual([
      expect.objectContaining({
        name: 'Surname',
        type: 'text',
        canonicalKey: 'profile_last_name',
      }),
      expect.objectContaining({ name: 'Agreed', type: 'checkbox' }),
      expect.objectContaining({ name: 'Funds', type: 'unknown' }),
    ]);
  });

  it('takes no locked form, and says where to unlock it', async () => {
    const locked = readFileSync(
      'src/utils/pdf/__tests__/fixtures/aes-128-restricted.pdf',
      'base64',
    );
    const refused = await call(
      '/',
      { method: 'POST', body: { ...upload, base64Content: locked } },
      400,
    );
    expect(refused.error).toBe(
      'This PDF is locked against changes, so nothing can be filled in on it. Unlock it with the PDF Decryptor (Resources, Tools), and upload the unlocked copy.',
    );
    expect(storage.upload).not.toHaveBeenCalled();

    // One stored before this was asked.
    const template = await createTemplate();
    files.set(template.storagePath, Buffer.from(locked, 'base64'));
    const old = await call('/' + template.id + '/fill', { method: 'POST', body }, 400);
    expect(old.error).toBe(refused.error);
  });

  it.each([
    ['a file that is no PDF', btoa('a letter'), 'This file is not a PDF.'],
    ['a file that arrived broken', '%%%', 'The file did not arrive whole. Upload it again.'],
  ])('takes nothing of %s', async (_, base64Content, words) => {
    const refused = await call('/', { method: 'POST', body: { ...upload, base64Content } }, 400);
    expect(refused.error).toBe(words);
    expect(storage.upload).not.toHaveBeenCalled();
    expect((await call('/')).data).toEqual([]);
  });

  it('rejects missing file data and unknown mappings without creating a record', async () => {
    await call(
      '/',
      { method: 'POST', body: { name: upload.name, fileName: upload.fileName } },
      400,
    );
    await call('/missing/mappings', { method: 'PUT', body: { fields: [] } }, 404);
    expect(storage.upload).not.toHaveBeenCalled();
    expect((await call('/')).data).toEqual([]);
  });

  it('never lists a template whose file upload failed', async () => {
    storage.upload.mockResolvedValueOnce({ error: { message: 'Upload failed' } });
    const result = await call('/', { method: 'POST', body: upload }, 500);
    expect(result.error).toBe('Upload failed');
    expect((await call('/')).data).toEqual([]);
    expect(kvStore.has('form_template:list')).toBe(false);
  });

  it('leaves the client’s document list unchanged if attachment storage fails', async () => {
    const template = await createTemplate();
    storage.upload.mockResolvedValueOnce({ error: { message: 'Attachment failed' } });
    const result = await call(
      '/' + template.id + '/fill',
      { method: 'POST', body: { ...body, attachToDocuments: true } },
      500,
    );
    expect(result.error).toBe('Attachment failed');
    expect([...kvStore.keys()].filter((key) => key.startsWith('document:alice:'))).toEqual([]);
  });
});

describe('template permissions and quotas', () => {
  it.each([
    ['GET', '/'],
    ['POST', '/'],
    ['PUT', '/item/mappings'],
    ['POST', '/item/preview'],
    ['POST', '/item/fill'],
  ])('rejects missing credentials and client roles on %s %s', async (method, path) => {
    const options = { method, body: method === 'GET' ? undefined : body };
    await call(path, { ...options, auth: false }, 401);
    seedFnaUser('t', { id: 'alice', role: 'client' });
    await call(path, options, 403);
    expect(storage.download).not.toHaveBeenCalled();
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it.each(['preview', 'fill'])(
    'checks assignment and client ID before looking up a template for %s',
    async (action) => {
      const path = '/missing/' + action;
      await call(path, { method: 'POST', body: {} }, 400);
      await call(path, { method: 'POST', body: { clientId: 'bob' } }, 403);
      expect((await call(path, { method: 'POST', body }, 404)).error).toBe('Template not found');
      expect(storage.download).not.toHaveBeenCalled();
    },
  );

  it('limits uploads per adviser within one hour, aging out old attempts', async () => {
    const key = 'rate_limit:form-prefill:template-upload:adviser';
    const now = Date.now();
    kvStore.set(key, { uses: Array(20).fill([now, 1]) });
    await call('/', { method: 'POST', body: upload }, 429);
    expect(storage.upload).not.toHaveBeenCalled();
    kvStore.set(key, { uses: [[now - 3_600_000, 1], ...Array(19).fill([now, 1])] });
    await createTemplate();
    expect(storage.upload).toHaveBeenCalledOnce();
  });
});
