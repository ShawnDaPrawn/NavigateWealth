// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from '@zip.js/zip.js';
import { kvStore, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../documents-email-routes.ts';

// Keep the real attachment writer and CC rules. No client files or mail leave the test.
const io = vi.hoisted(() => ({
  download: vi.fn(),
  send: vi.fn(),
  template: vi.fn(),
  render: vi.fn((body: string) => body),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(
    ['admin', 'super_admin'],
    'FORBIDDEN_ADMIN',
  ),
}));
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({ storage: { from: () => ({ download: io.download }) } }),
}));
vi.mock('../email-service.ts', () => ({
  getEmailTemplate: io.template,
  getFooterSettings: async () => ({}),
  createEmailTemplate: io.render,
  sendEmail: io.send,
}));

const address = 'client@example.test';
const profileKey = 'user_profile:client-a:personal_info';
const profile = { email: address, idNumber: 'current-record', firstName: 'Robin' };
const template = {
  enabled: true,
  name: 'Document notice',
  subject: 'Files for {{ .Name }}',
  greeting: 'Dear {{ .Name }}',
  bodyHtml: '{{ .CustomMessage }}',
};
function add(id: string, fields: Record<string, unknown> = {}) {
  kvStore.set('document:client-a:' + id, {
    id,
    type: 'document',
    filePath: 'client-a/' + id,
    ...fields,
  });
}
beforeEach(() => {
  vi.stubGlobal('Deno', { env: { get: () => 'test' } });
  vi.resetAllMocks();
  kvStore.clear();
  kvStore.set(profileKey, profile);
  add('plan', { subcategory: 'Risk planning', fileName: 'My plan.pdf' });
  io.template.mockResolvedValue(template);
  io.send.mockResolvedValue(true);
  io.download.mockImplementation(async (path: string) => ({ data: new Blob([path]) }));
});
afterEach(() => vi.unstubAllGlobals());

async function send(body: Record<string, unknown> = {}, status = 200) {
  const response = await request(app, '/client-a/email', {
    method: 'POST',
    as: 'admin',
    body: { documentIds: ['plan'], ...body },
  });
  const result = await response.json();
  expect(response.status, JSON.stringify(result)).toBe(status);
  expect(result.success).toBe(status === 200);
  return result;
}
async function readFiles(content: string, password: string) {
  const zip = new ZipReader(new Uint8ArrayReader(Buffer.from(content, 'base64')), {
    useWebWorkers: false,
  });
  try {
    const files: Record<string, string> = {};
    for (const entry of await zip.getEntries()) {
      if (entry.directory) continue;
      expect(entry.encrypted).toBe(true);
      const bytes = await entry.getData(new Uint8ArrayWriter(), { password, checkSignature: true });
      files[entry.filename] = new TextDecoder().decode(bytes);
    }
    return files;
  } finally {
    await zip.close();
  }
}

it.each(['client', 'adviser'])('stops a %s before any document lookup or delivery', async (as) => {
  const result = await request(app, '/client-a/email', {
    method: 'POST',
    as,
    body: { documentIds: ['plan'] },
  });
  expect(result.status).toBe(403);
  expect(kv.get).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
});
it.each([null, 'plan', []])('requires a nonempty document list (%#)', async (documentIds) => {
  expect(await send({ documentIds }, 400)).toMatchObject({ error: 'No documents selected' });
  expect(io.template).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
});
it.each([
  [{}, 'Client email not found'],
  [{ email: address }, 'Client ID number missing'],
] as const)('validates the delivery details before downloading (%#)', async (data, error) => {
  kvStore.set(profileKey, data);
  expect((await send({}, 400)).error).toContain(error);
  expect(io.download).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
});
it('has nothing to send when only links are chosen', async () => {
  add('link', { type: 'link' });
  expect(await send({ documentIds: ['link'] }, 400)).toMatchObject({
    error: 'No valid files found to send',
  });
  expect(io.send).not.toHaveBeenCalled();
});

it.each([
  ['was deleted meanwhile', 'deleted'],
  ['has no file', 'missing'],
  ['belongs to another client', 'other'],
])('sends nothing when a chosen document %s', async (_what, id) => {
  add('missing', { filePath: null });
  kvStore.set('document:client-b:other', { type: 'document', filePath: 'client-b/other' });
  expect(await send({ documentIds: ['plan', id] }, 409)).toMatchObject({
    error: expect.stringContaining('nothing was sent'),
  });
  expect(io.download).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
});

it('groups selected files by category and uses the current profile for each protected attachment', async () => {
  add('note', { subcategory: 'Risk planning', fileName: '_notes' });
  add('other');
  add('excluded');
  const result = await send({
    documentIds: ['plan', 'note', 'other'],
    idNumber: 'stale',
    ccAdmin: true,
    cc: ['CLIENT@example.test', 'Info@navigatewealth.co', '  reviewer@example.test '],
  });
  expect(result.cc).toEqual(['info@navigatewealth.co', 'reviewer@example.test']);
  expect(result).not.toHaveProperty('ccWarning');
  expect(io.send).toHaveBeenCalledOnce();
  const message = io.send.mock.calls[0][0];
  expect(message).toMatchObject({
    kind: 'documents_sent',
    to: address,
    subject: 'Files for Robin',
    cc: result.cc,
  });
  expect(message.html).toContain('New documents have been uploaded');
  expect(message.text).not.toContain(profile.idNumber);
  expect(message.attachments).toMatchObject([
    { type: 'application/zip', filename: 'Risk_planning.zip', disposition: 'attachment' },
    { type: 'application/zip', filename: 'Documents.zip' },
  ]);
  const [risk, loose] = message.attachments;
  expect(await readFiles(risk.content, profile.idNumber)).toEqual({
    'Risk planning/My_plan.pdf': 'client-a/plan',
    'Risk planning/doc__notes': 'client-a/note',
  });
  expect(await readFiles(loose.content, profile.idNumber)).toEqual({
    'Documents/document_other.pdf': 'client-a/other',
  });
  expect(io.download).toHaveBeenCalledTimes(3);
});

it('blocks a disabled automatic template but honors a manually composed message', async () => {
  io.template.mockResolvedValue({ ...template, enabled: false });
  await send({ emailType: 'resend' }, 409);
  expect(io.template).toHaveBeenCalledWith('resend_documents_notification');
  expect(io.download).not.toHaveBeenCalled();
  expect(io.send).not.toHaveBeenCalled();
  const result = await send({
    source: 'communication_tab',
    subject: 'Your plan',
    isHtml: true,
    customMessage: '<p>First</p><div>Second</div>',
    cc: ['broken', address],
  });
  expect(result.ccWarning).toBe('broken (not a valid email address)');
  expect(io.render).toHaveBeenCalledWith(
    expect.stringContaining('<p style='),
    expect.objectContaining({ greeting: '' }),
  );
  expect(io.send).toHaveBeenCalledWith(
    expect.objectContaining({
      subject: 'Your plan',
      html: expect.stringContaining('<div style='),
      text: expect.stringContaining('First Second'),
      cc: undefined,
    }),
  );
});

it('writes a typed name and a typed message as text in the email', async () => {
  kvStore.set(profileKey, { ...profile, firstName: '<b>Robin</b>' });
  await send({ customMessage: 'Cover < R1m\nSecond' });
  const message = io.send.mock.calls[0][0];
  expect(message.html).toBe('<p>Cover &lt; R1m<br/>Second</p>');
  expect(io.render).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ greeting: 'Dear &lt;b&gt;Robin&lt;/b&gt;' }),
  );
  expect(message.subject).toBe('Files for <b>Robin</b>');
  expect(message.text).toContain('Dear <b>Robin</b>');
});

it('uses the supplied contact details if the profile lookup is unavailable', async () => {
  vi.mocked(kv.get).mockRejectedValueOnce(new Error('unavailable'));
  await send({ email: address, idNumber: 'fallback', customMessage: 'First\nSecond' });
  const message = io.send.mock.calls[0][0];
  expect(message).toMatchObject({
    to: address,
    subject: 'Files for Client',
    html: '<p>First<br/>Second</p>',
  });
  expect(await readFiles(message.attachments[0].content, 'fallback')).toEqual({
    'Risk planning/My_plan.pdf': 'client-a/plan',
  });
});

it('resends to the address the admin has in hand, in the words of a resend', async () => {
  await send({ emailType: 'resend', email: 'updated@example.test' });
  const message = io.send.mock.calls[0][0];
  expect(message.to).toBe('updated@example.test');
  for (const body of [message.text, message.html])
    expect(body).toContain('documents you requested');
});

it('packs files that share a name once it is shortened, each under its own', async () => {
  const name = 'Record of advice on the retirement annuity at Example Life';
  add('first', { subcategory: 'Advice', fileName: `${name} part 1.pdf` });
  add('second', { subcategory: 'Advice', fileName: `${name} part 2.pdf` });
  await send({ documentIds: ['first', 'second'] });
  const [pack] = io.send.mock.calls[0][0].attachments;
  const packed = 'Advice/Record_of_advice_on_the_retirement_annuity_at_Exam';
  expect(await readFiles(pack.content, profile.idNumber)).toEqual({
    [`${packed}.pdf`]: 'client-a/first',
    [`${packed}_2.pdf`]: 'client-a/second',
  });
});

it('sends nothing when a chosen file cannot be read, and names it', async () => {
  add('tax', { subcategory: 'Tax', fileName: 'Tax certificate.pdf' });
  io.download.mockResolvedValueOnce({ error: 'missing' });
  const { error } = await send({ documentIds: ['tax', 'plan'] }, 500);
  expect(error).toContain('Tax certificate.pdf could not be read, so nothing was sent.');
  expect(io.send).not.toHaveBeenCalled();
});
it('reports delivery failure when the mail provider declines or throws', async () => {
  io.send.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('Provider unavailable'));
  expect(await send({}, 500)).toMatchObject({ error: 'Failed to send email' });
  expect(await send({}, 500)).toMatchObject({ error: 'Provider unavailable' });
  expect(io.send).toHaveBeenCalledTimes(2);
});
