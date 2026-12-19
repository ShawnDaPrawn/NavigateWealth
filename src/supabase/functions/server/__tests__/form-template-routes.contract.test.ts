/**
 * The uploaded forms' routes the forms page uses: the PDF as uploaded, a
 * rename or archive, and delete (a super admin only, as for a built form).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';

vi.stubGlobal('Deno', { env: { get: () => undefined } });

const authenticateUser = vi.fn();
const loadTemplatePdfBytes = vi.fn();
const removeTemplatePdf = vi.fn();

vi.mock('../fna-auth.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../fna-auth.ts')>();
  return {
    ...actual,
    authenticateUser: (...args: unknown[]) => authenticateUser(...args),
  };
});

vi.mock('../form-template-document.ts', () => ({
  attachFilledPdfToClientDocuments: vi.fn(),
  loadTemplatePdfBytes: (...args: unknown[]) => loadTemplatePdfBytes(...args),
  removeTemplatePdf: (...args: unknown[]) => removeTemplatePdf(...args),
  storeTemplatePdfBytes: vi.fn(),
}));

vi.mock('../form-prefill-rate-limit.ts', () => ({
  assertPrefillResolveRateLimit: vi.fn(),
  assertTemplateUploadRateLimit: vi.fn(),
}));

const store = new Map<string, unknown>();
vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async (key: string) => store.get(key) ?? null),
  set: vi.fn(async (key: string, value: unknown) => {
    store.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    store.delete(key);
  }),
  getByPrefix: vi.fn(),
}));

import routes from '../form-template-routes.ts';

const app = new Hono();
app.route('/', routes);

const auth = { Authorization: 'Bearer test-token' };
const json = { ...auth, 'Content-Type': 'application/json' };

const template = {
  id: 't-1',
  name: 'Allan Gray application',
  fileName: 'allan-gray.pdf',
  mimeType: 'application/pdf',
  storagePath: 'form-templates/t-1/allan-gray.pdf',
  status: 'draft',
  fields: [],
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const as = (role: string) =>
  authenticateUser.mockResolvedValue({ id: `${role}-1`, email: `${role}@test.com`, role });

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();
  store.set('form_template:t-1', { ...template });
  store.set('form_template:list', ['t-0', 't-1']);
  loadTemplatePdfBytes.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
  as('adviser');
});

describe('GET /:id/file', () => {
  it('returns the PDF as uploaded', async () => {
    const res = await app.request('/t-1/file', { headers: auth });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toEqual({ base64Content: btoa('%PDF'), fileName: 'allan-gray.pdf' });
    expect(loadTemplatePdfBytes).toHaveBeenCalledWith('t-1', template.storagePath);
  });

  it('falls back to the copy an older upload kept in the store', async () => {
    loadTemplatePdfBytes.mockResolvedValue(null);
    store.set('form_template:t-1:file', { base64Content: btoa('%PDF-old') });
    const res = await app.request('/t-1/file', { headers: auth });
    expect((await res.json()).data.base64Content).toBe(btoa('%PDF-old'));
  });

  it('says so when the form or its file is missing', async () => {
    expect((await app.request('/nope/file', { headers: auth })).status).toBe(404);
    loadTemplatePdfBytes.mockResolvedValue(null);
    expect((await app.request('/t-1/file', { headers: auth })).status).toBe(404);
  });

  it('is for advisers and admins only', async () => {
    authenticateUser.mockRejectedValue(new Error('Unauthorized'));
    expect((await app.request('/t-1/file')).status).toBe(401);
    as('client');
    expect((await app.request('/t-1/file', { headers: auth })).status).toBe(403);
  });
});

describe('PATCH /:id', () => {
  const patch = (body: unknown, id = 't-1') =>
    app.request(`/${id}`, { method: 'PATCH', headers: json, body: JSON.stringify(body) });

  it('renames a form and archives it', async () => {
    const res = await patch({ name: '  Allan Gray: new business  ', archived: true });
    expect(res.status).toBe(200);
    const saved = store.get('form_template:t-1') as typeof template & { archived: boolean };
    expect(saved.name).toBe('Allan Gray: new business');
    expect(saved.archived).toBe(true);
    expect(saved.fields).toEqual([]);
    expect(saved.updatedAt).not.toBe(template.updatedAt);
    expect((await res.json()).data).toEqual(saved);
  });

  it('restores an archived form without touching its name', async () => {
    store.set('form_template:t-1', { ...template, archived: true });
    await patch({ archived: false });
    expect(store.get('form_template:t-1')).toMatchObject({
      name: template.name,
      archived: false,
    });
  });

  it('refuses a blank name, a long one, and an archive that is not true or false', async () => {
    expect((await patch({ name: '   ' })).status).toBe(400);
    expect((await patch({ name: 'x'.repeat(201) })).status).toBe(400);
    expect((await patch({ archived: 'yes' })).status).toBe(400);
    expect((await patch({ description: 7 })).status).toBe(400);
    expect(store.get('form_template:t-1')).toEqual(template);
  });

  it('says so when the form is missing', async () => {
    expect((await patch({ archived: true }, 'nope')).status).toBe(404);
  });

  it('is for advisers and admins only', async () => {
    as('client');
    expect((await patch({ archived: true })).status).toBe(403);
    expect(store.get('form_template:t-1')).toEqual(template);
  });
});

describe('DELETE /:id', () => {
  const remove = (id = 't-1') => app.request(`/${id}`, { method: 'DELETE', headers: auth });

  it('lets a super admin delete the form, its stored copy and its file', async () => {
    as('super_admin');
    store.set('form_template:t-1:file', { base64Content: 'x' });
    const res = await remove();
    expect(res.status).toBe(200);
    expect(store.has('form_template:t-1')).toBe(false);
    expect(store.has('form_template:t-1:file')).toBe(false);
    expect(store.get('form_template:list')).toEqual(['t-0']);
    expect(removeTemplatePdf).toHaveBeenCalledWith('t-1', template.storagePath);
  });

  it('refuses an adviser or an admin, and deletes nothing', async () => {
    for (const role of ['adviser', 'admin']) {
      as(role);
      expect((await remove()).status).toBe(403);
    }
    expect(store.get('form_template:t-1')).toEqual(template);
    expect(store.get('form_template:list')).toEqual(['t-0', 't-1']);
    expect(removeTemplatePdf).not.toHaveBeenCalled();
  });

  it('says so when the form is missing', async () => {
    as('super_admin');
    expect((await remove('nope')).status).toBe(404);
  });
});
