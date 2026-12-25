import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TEST_USER, kvStore, multipart, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import app from '../product-management-routes.ts';
import { ProductManagementService } from '../product-management-service.ts';

const audit = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../admin-audit-service.ts', () => ({ AdminAuditService: { record: audit } }));
vi.mock('../quality-issues-runtime-server.ts', () => ({ scheduleRuntimeServerIssue: vi.fn() }));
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
    requireAuth: makeRoleGate(['admin', 'client'], 'FORBIDDEN'),
  };
});

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
});

async function call(method: string, path: string, body?: unknown, status = 200) {
  const res = await request(app, path, { method, body });
  const result = await res.json();
  expect(res.status, JSON.stringify(result)).toBe(status);
  return result;
}

describe('product management', () => {
  it.each(['/providers', '/products', '/integrations'])(
    'gates %s before reads and writes',
    async (path) => {
      expect((await request(app, path, { auth: false })).status).toBe(401);
      const res = await request(app, path, { as: 'client' });
      expect(res.status).toBe(path === '/integrations' ? 403 : 200);
      if (res.ok) expect(await res.json()).toEqual({ [path.slice(1)]: [] });
      const denied = await request(app, path, { method: 'POST', as: 'client', body: {} });
      expect(denied.status).toBe(403);
      expect(await call('POST', path, {}, 400)).toMatchObject({ error: 'Validation failed' });
      expect(kvStore.size).toBe(0);
      expect(audit).not.toHaveBeenCalled();
    },
  );

  it.each(['providers', 'products'])('rejects malformed edits and missing %s', async (kind) => {
    const path = '/' + kind + '/absent';
    await call('PUT', path, { name: '' }, 400);
    expect(await call('PUT', path, { name: 'New' }, 404)).toMatchObject({ code: 'NOT_FOUND' });
    expect(kvStore.size).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it('normalises mixed provider records and removes stale keys on edit', async () => {
    const legacy = {
      categoryIds: ['life'],
      logoUrl: 'old.png',
      contactEmail: 'a@example.org',
      contactPhone: '123',
      isActive: false,
    };
    const canonical = {
      category_ids: ['life'],
      logo_url: 'old.png',
      contact_email: 'a@example.org',
      contact_phone: '123',
      is_active: false,
    };
    kvStore.set('provider:b', { id: 'b', name: 'Beta', ...legacy, createdAt: '2020-01-01' });
    kvStore.set('provider:c', { id: 'c' });
    const stale = { isActive: true, logoUrl: 'stale.png' };
    kvStore.set('provider:a', { id: 'a', name: 'Alpha', ...canonical, ...stale });
    expect((await call('GET', '/providers')).providers).toMatchObject([
      { id: 'c', category_ids: [], is_active: true },
      { id: 'a', ...canonical },
      { id: 'b', ...canonical },
    ]);
    for (const id of ['a', 'b', 'c']) {
      const { provider } = await call('PUT', '/providers/' + id, { name: 'Edited' });
      expect(provider).toMatchObject(
        id === 'c' ? { category_ids: [], is_active: true, type: 'other' } : canonical,
      );
      expect(kvStore.get('provider:' + id)).toEqual(provider);
      for (const key of Object.keys(legacy)) expect(provider).not.toHaveProperty(key);
    }
    expect(kvStore.get('provider:b')).toMatchObject({ created_at: '2020-01-01', name: 'Edited' });
  });

  it('records provider events and tolerates audit delivery failure', async () => {
    audit.mockRejectedValueOnce(new Error('unavailable'));
    const { provider } = await call('POST', '/providers', { name: 'Alpha' }, 201);
    expect(provider).toMatchObject({ type: 'insurance', is_active: true, category_ids: [] });
    const path = '/providers/' + provider.id;
    const { provider: updated } = await call('PUT', path, { is_active: false });
    expect(updated).toMatchObject({
      ...provider,
      updated_at: expect.any(String),
      is_active: false,
    });
    await call('DELETE', path);
    expect(kvStore.has('provider:' + provider.id)).toBe(false);
    for (const action of ['provider_created', 'provider_updated', 'provider_deleted']) {
      expect(audit).toHaveBeenCalledWith(
        expect.objectContaining({ action, entityId: provider.id, actorId: DEFAULT_TEST_USER }),
      );
    }
  });

  it('preserves legacy mappings, reports partial failures and skips previous imports', async () => {
    const migrate = () => call('POST', '/providers/migrate');
    expect((await migrate()).errors).toEqual(['No legacy providers found']);
    const legacy = [{ id: 'retry' }, { id: 'life', categoryIds: ['risk'] }, { id: 'other' }];
    kvStore.set('config:providers_list', legacy);
    vi.mocked(kv.set).mockRejectedValueOnce(new Error('offline'));
    expect(await migrate()).toEqual({
      migrated: 2,
      skipped: 0,
      errors: ['Failed to migrate retry: offline'],
    });
    expect(kvStore.has('provider:retry')).toBe(false);
    const mapped = { id: 'life', code: 'life', category_ids: ['risk'] };
    expect(kvStore.get('provider:life')).toMatchObject(mapped);
    expect(kvStore.get('provider:other')).toMatchObject({ category_ids: [] });
    expect(await migrate()).toEqual({ migrated: 1, skipped: 2, errors: [] });
  });

  it('filters and sorts active products, persists edits and audits removal', async () => {
    const base = { providerId: 'p', category: 'life' };
    const { product } = await call('POST', '/products', { ...base, name: 'Beta' }, 201);
    const path = '/products/' + product.id;
    const defaults = { features: [], metadata: {}, is_active: true };
    expect(product).toMatchObject({ ...defaults, provider_id: 'p' });
    expect(await call('GET', path)).toEqual({ product });
    const active = { name: 'Other', is_active: true, provider_id: 'p', category: 'life' };
    kvStore.set('product:other', { ...active, provider_id: 'q' });
    kvStore.set('product:outside', { ...active, category: 'risk' });
    const extras = { name: 'Alpha', features: ['cover'], metadata: { tier: 1 } };
    const { product: first } = await call('POST', '/products', { ...base, ...extras }, 201);
    expect(first).toMatchObject(extras);
    const filter = '/products?providerId=p&category=life&active=';
    expect((await call('GET', filter + 'true')).products).toEqual([first, product]);
    const { product: edited } = await call('PUT', path, { is_active: false });
    expect(edited.is_active).toBe(false);
    expect((await call('GET', filter + 'false')).products).toEqual([edited]);
    expect(await new ProductManagementService().getAllProducts()).toHaveLength(4);
    await call('DELETE', path);
    await call('GET', path, undefined, 404);
    expect(audit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'product_deleted',
        entityId: product.id,
        severity: 'warning',
      }),
    );
  });

  it('uses the validated provider for new products and moves them between provider lists on update', async () => {
    const { product } = await call(
      'POST',
      '/products',
      { name: 'Basic', providerId: 'p', provider_id: 'stale' },
      201,
    );
    const productsFor = async (id: string) =>
      (await call('GET', '/products?active=true&providerId=' + id)).products;
    expect(await productsFor('p')).toEqual([product]);
    const path = '/products/' + product.id;
    await call('PUT', path, { providerId: 'q' });
    expect(await productsFor('p')).toEqual([]);
    expect(await productsFor('q')).toMatchObject([{ id: product.id, provider_id: 'q' }]);
    expect((await call('GET', path)).product).not.toHaveProperty('providerId');
  });

  it('rejects legacy sync without stamping a success or changing either integration', async () => {
    const list = async () => (await call('GET', '/integrations')).integrations;
    expect(await list()).toEqual([]);
    const create = async (name: string, config?: object) =>
      (await call('POST', '/integrations', { name, providerId: 'p', config }, 201)).integration;
    const config = { source: 'csv' };
    const beta = await create('Beta', config);
    const alpha = await create('Alpha');
    expect(alpha).toMatchObject({ provider_id: 'p', config: {}, last_sync: null });
    await call('POST', '/integrations/missing/sync', undefined, 404);
    expect(beta).toMatchObject({ config, last_sync: null });
    const unavailable = await call('POST', '/integrations/' + beta.id + '/sync', undefined, 501);
    expect(unavailable).toMatchObject({
      code: 'SYNC_UNAVAILABLE',
      error: 'Legacy sync is unavailable. Use Product Management > Integrations.',
    });
    expect(unavailable).not.toHaveProperty('success');
    expect(await list()).toEqual([alpha, beta]);
    expect(kv.set).toHaveBeenCalledTimes(2);
  });

  it('validates missing files and rejects legacy uploads without reporting a product count', async () => {
    const upload = (name: string) =>
      request(app, '/upload', {
        method: 'POST',
        form: multipart([{ name, filename: 'records.csv', value: 'name\r\n' }]),
      });
    const missing = await upload('wrong');
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      error: 'File is required',
    });
    const uploaded = await upload('file');
    expect(uploaded.status).toBe(501);
    const unavailable = await uploaded.json();
    expect(unavailable).toMatchObject({
      code: 'IMPORT_UNAVAILABLE',
      error: 'Legacy import is unavailable. Use Product Management > Integrations.',
    });
    expect(unavailable).not.toHaveProperty('count');
    expect(unavailable).not.toHaveProperty('success');
    expect(audit).not.toHaveBeenCalled();
    expect(kvStore.size).toBe(0);
  });
});
