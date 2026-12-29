/**
 * A record that changes while a file is on its way to or from storage
 * ===================================================================
 *
 * A client's policies are one list, and a will is one record. Both are written
 * whole. A route that reads one, waits for storage and writes back what it read
 * takes back whatever somebody saved while it waited.
 *
 * Real: the routes, the client-access policy, the in-memory KV. Stubbed: the
 * sign-in, storage (where the other person's change happens) and the totals.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key === 'SUPABASE_URL' ? 'https://test.supabase.co' : 'test') },
  };
});

const storage = vi.hoisted(() => ({
  /** What somebody else does while the file is on its way. */
  meanwhile: () => {},
  removed: [] as string[],
}));

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => {
  const answer = async () => {
    storage.meanwhile();
    return { data: {}, error: null };
  };
  return {
    createClient: () => ({
      storage: {
        listBuckets: async () => ({ data: [{ name: 'legal-documents' }], error: null }),
        createBucket: async () => ({ error: null }),
        from: () => ({
          upload: answer,
          remove: async (paths: string[]) => {
            storage.removed.push(...paths);
            return answer();
          },
        }),
      },
    }),
  };
});
vi.mock('../auth-mw.ts', async (importOriginal) => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    ...(await importOriginal<typeof import('../auth-mw.ts')>()),
    requireAuth: makeRoleGate(['client', 'adviser', 'admin'], 'AUTH'),
    requireAdmin: makeRoleGate(['admin'], 'FORBIDDEN_ADMIN'),
  };
});
vi.mock('../fna-auth.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../fna-auth.ts')>()),
  authenticateUser: async () => ({ id: 'staff-1', email: 'staff@example.test', role: 'admin' }),
}));
vi.mock('../fna-intake-adviser-resolver.ts', () => ({
  resolveClientAdviserUserId: async () => null,
}));
vi.mock('../integrations-derive.ts', () => ({ recalculateClientTotals: async () => undefined }));

import { kvStore, multipart, request } from './helpers/contract-harness.ts';
import documents from '../integrations-policy-documents-routes.ts';
import policies from '../integrations-policy-routes.ts';
import wills from '../estate-planning-fna-will-routes.ts';

const POLICIES = 'policies:client:client-1';
const policy = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  clientId: 'client-1',
  categoryId: 'risk_planning',
  data: {},
  ...more,
});
const withFile = (id: string, storageKey = `client-1/${id}/schedule.pdf`) =>
  policy(id, { document: { storageKey, uploadDate: '2026-12-01' } });
const stored = () => kvStore.get(POLICIES) as Array<{ id: string; document?: unknown }>;

beforeEach(() => {
  kvStore.clear();
  storage.meanwhile = () => {};
  storage.removed = [];
});

describe('a policy saved while another one is deleted', () => {
  it('stays, and so does a deletion made at the same time', async () => {
    kvStore.set(POLICIES, [withFile('a'), policy('b')]);
    storage.meanwhile = () => kvStore.set(POLICIES, [withFile('a'), policy('new')]);

    const res = await request(policies, '/policies?id=a&clientId=client-1', {
      as: 'admin',
      method: 'DELETE',
    });
    expect(res.status).toBe(200);
    expect(storage.removed).toEqual(['client-1/a/schedule.pdf']);
    expect(stored().map(({ id }) => id)).toEqual(['new']);
  });
});

describe('a policy saved while the document of one is removed', () => {
  const removeDocument = () =>
    request(documents, '/policy-documents', {
      as: 'admin',
      method: 'DELETE',
      body: { policyId: 'a', clientId: 'client-1' },
    });

  it('stays, and only the document goes', async () => {
    kvStore.set(POLICIES, [withFile('a')]);
    storage.meanwhile = () =>
      kvStore.set(POLICIES, [{ ...withFile('a'), data: { rp_1: '2000' } }, policy('new')]);

    expect((await removeDocument()).status).toBe(200);
    expect(stored()).toEqual([
      expect.objectContaining({ id: 'a', data: { rp_1: '2000' } }),
      policy('new'),
    ]);
    expect(stored()[0].document).toBeUndefined();
  });

  it('keeps a newer document that was attached meanwhile', async () => {
    kvStore.set(POLICIES, [withFile('a')]);
    storage.meanwhile = () => kvStore.set(POLICIES, [withFile('a', 'client-1/a/newer.pdf')]);

    expect((await removeDocument()).status).toBe(200);
    expect(stored()[0].document).toMatchObject({ storageKey: 'client-1/a/newer.pdf' });
  });
});

describe('a will that changes while its signed copy is on the way', () => {
  const WILL = 'client-1-last_will-v1';
  const KEY = `will:client-1:last_will:${WILL}`;
  const will = (more: Record<string, unknown> = {}) => ({
    id: WILL,
    clientId: 'client-1',
    type: 'last_will',
    status: 'finalized',
    data: { executor: 'Lerato' },
    ...more,
  });
  const attach = () =>
    request(wills, `/wills/${WILL}/attach-signed`, {
      as: 'admin',
      method: 'POST',
      form: multipart([
        { name: 'file', value: '%PDF-1.4', filename: 'signed.pdf', type: 'application/pdf' },
      ]),
    });

  it('keeps the change beside the signed copy', async () => {
    kvStore.set(KEY, will());
    storage.meanwhile = () => kvStore.set(KEY, will({ note: 'Original is in the safe' }));

    expect((await attach()).status).toBe(200);
    expect(kvStore.get(KEY)).toMatchObject({
      status: 'signed',
      signedDocumentFileName: 'signed.pdf',
      note: 'Original is in the safe',
    });
  });

  it('stays deleted, and leaves no file behind', async () => {
    kvStore.set(KEY, will());
    storage.meanwhile = () => kvStore.delete(KEY);

    expect((await attach()).status).toBe(404);
    expect(kvStore.has(KEY)).toBe(false);
    expect(storage.removed).toEqual([`signed-wills/client-1/${WILL}.pdf`]);
  });

  it('keeps the change when the signed copy is taken off', async () => {
    const signed = will({ status: 'signed', signedDocumentPath: 'signed-wills/x.pdf' });
    kvStore.set(KEY, signed);
    storage.meanwhile = () => kvStore.set(KEY, { ...signed, note: 'Client signed page 2 again' });

    const res = await request(wills, `/wills/${WILL}/signed-document`, {
      as: 'admin',
      method: 'DELETE',
    });
    expect(res.status).toBe(200);
    expect(kvStore.get(KEY)).toMatchObject({
      status: 'finalized',
      signedDocumentPath: null,
      note: 'Client signed page 2 again',
    });
  });
});
