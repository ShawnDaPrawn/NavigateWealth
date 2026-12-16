/**
 * `replacePolicyDocumentForPolicy` against writes that land while it runs.
 *
 * Every door that stores a policy's PDF goes through it: the app's upload, the
 * portal worker and the document intake. The upload is the slow part, and the
 * client's policy list is read whole and written whole by every writer, so a
 * change that lands during the upload, or just after the document is
 * attached, must not be lost and must not lose the document. A delete through
 * the app's DELETE /policy-documents is the real route, not a stand-in.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { alignFileGlobal, kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const storage = vi.hoisted(() => ({
  objects: new Set<string>(),
  onUpload: null as null | (() => void),
  refuseRemove: false,
}));

vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    storage: {
      listBuckets: async () => ({ data: [{ name: 'make-91ed8379-policy-documents' }] }),
      createBucket: async () => ({ data: null, error: null }),
      from: () => ({
        upload: async (key: string) => {
          storage.objects.add(key);
          storage.onUpload?.();
          return { data: { path: key }, error: null };
        },
        remove: async (keys: string[]) => {
          if (storage.refuseRemove) return { data: null, error: { message: 'Storage refused' } };
          keys.forEach((key) => storage.objects.delete(key));
          return { data: [], error: null };
        },
        exists: async (key: string) => ({ data: storage.objects.has(key), error: null }),
      }),
    },
  }),
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', () => ({
  requireAuth: async (_c: unknown, next: () => Promise<void>) => next(),
}));
vi.mock('../client-access.ts', () => ({
  requireClientAccess: async () => null,
  requireStaffClientAccess: async () => null,
}));

import * as kv from '../kv_store.tsx';
import { replacePolicyDocumentForPolicy } from '../integrations-document-storage.ts';
import documentRoutes from '../integrations-policy-documents-routes.ts';

const CLIENT = 'client-1';
const POLICY = 'policy-1';
const KEY = `policies:client:${CLIENT}`;
const STABLE_KEY = `${CLIENT}/${POLICY}/policy_schedule.pdf`;

type Policy = Record<string, unknown> & { id: string; data?: Record<string, unknown> };
const policies = () => kvStore.get(KEY) as Policy[];
const policy = () => policies().find((p) => p.id === POLICY);
const policyListWrites = () => vi.mocked(kv.set).mock.calls.filter(([k]) => k === KEY).length;

const store = () =>
  replacePolicyDocumentForPolicy({
    clientId: CLIENT,
    policyId: POLICY,
    file: new File(['%PDF-1.7\n%%EOF\n'], 'schedule.pdf', { type: 'application/pdf' }),
    documentType: 'policy_schedule',
    uploadedBy: 'update-bot',
    stableStorageKey: true,
  });

/** Runs `write` right after the next write of the client's policy list, before it is read back. */
function afterNextPolicyWrite(write: () => unknown) {
  const set = vi.mocked(kv.set);
  const realSet = set.getMockImplementation()!;
  set.mockImplementationOnce(async (key: string, value: unknown) => {
    await realSet(key, value);
    if (key === KEY) await write();
  });
}

/** The app's DELETE /policy-documents for the policy under test. */
const deleteDocument = () =>
  documentRoutes.request('/policy-documents', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ policyId: POLICY, clientId: CLIENT }),
  });

beforeAll(async () => {
  await alignFileGlobal();
});

beforeEach(() => {
  kvStore.clear();
  kvStore.set(KEY, [
    {
      id: POLICY,
      clientId: CLIENT,
      providerName: 'Allan Gray',
      categoryId: 'retirement_pre',
      data: { ret_pre_1: 'AGRA678002', ret_pre_3: '569366.18' },
    },
    { id: 'policy-other', clientId: CLIENT, providerName: 'Sygnia', categoryId: 'investments' },
  ]);
  storage.objects.clear();
  storage.onUpload = null;
  storage.refuseRemove = false;
  // Back to the plain write, with no call counted and nothing queued by a test.
  vi.mocked(kv.set).mockReset();
});

describe('replacePolicyDocumentForPolicy while the policy list changes', () => {
  it('keeps a policy update and a new policy that land while the PDF uploads', async () => {
    storage.onUpload = () => {
      kvStore.set(KEY, [
        ...policies().map((p) =>
          p.id === POLICY ? { ...p, data: { ...p.data, ret_pre_3: '600000.00' } } : p,
        ),
        { id: 'policy-added', clientId: CLIENT, providerName: 'Ninety One' },
      ]);
    };

    await store();

    expect(policy()).toMatchObject({
      data: { ret_pre_1: 'AGRA678002', ret_pre_3: '600000.00' },
      document: { storageKey: STABLE_KEY, uploadedBy: 'update-bot' },
    });
    expect(policies().map((p) => p.id)).toEqual([POLICY, 'policy-other', 'policy-added']);
  });

  it('does not bring back a policy removed while the PDF uploads, and removes the new file', async () => {
    const remaining = [policies()[1]];
    storage.onUpload = () => kvStore.set(KEY, remaining);

    await expect(store()).rejects.toThrow('Policy not found');

    expect(policies()).toEqual(remaining);
    expect(storage.objects.has(STABLE_KEY)).toBe(false);
  });

  it('attaches the document again when a write from an older read drops it', async () => {
    // Read before the document was attached, written just after it: the
    // document is gone from the list, and that write's value change must stay.
    const olderRead = policies().map((p) =>
      p.id === POLICY ? { ...p, data: { ...p.data, ret_pre_3: '600000.00' } } : p,
    );
    afterNextPolicyWrite(() => kvStore.set(KEY, olderRead));

    await store();

    expect(policyListWrites()).toBe(2);
    expect(policy()).toMatchObject({
      data: { ret_pre_3: '600000.00' },
      document: { storageKey: STABLE_KEY },
    });
  });

  it('tells its document from the previous one at the same storage key', async () => {
    // The portal worker and the intake replace in place, so the document an
    // older write brings back has the same storage key as the new one.
    const previous = { storageKey: STABLE_KEY, uploadDate: '2026-10-01T09:00:00.000Z' };
    kvStore.set(
      KEY,
      policies().map((p) => (p.id === POLICY ? { ...p, document: previous } : p)),
    );
    const olderRead = policies();
    afterNextPolicyWrite(() => kvStore.set(KEY, olderRead));

    const stored = await store();

    expect(policyListWrites()).toBe(2);
    expect(policy()?.document).toEqual(stored);
    expect(stored.uploadDate).not.toBe(previous.uploadDate);
  });

  it('writes once when a later update keeps the document it attached', async () => {
    // Read after the document was attached: it keeps the document and moves
    // the policy's updatedAt on, which is no reason to write again.
    afterNextPolicyWrite(() =>
      kvStore.set(
        KEY,
        policies().map((p) =>
          p.id === POLICY
            ? {
                ...p,
                data: { ...p.data, ret_pre_3: '610000.00' },
                updatedAt: '2099-01-01T00:00:00.000Z',
              }
            : p,
        ),
      ),
    );

    await store();

    expect(policyListWrites()).toBe(1);
    expect(policy()).toMatchObject({
      data: { ret_pre_3: '610000.00' },
      updatedAt: '2099-01-01T00:00:00.000Z',
      document: { storageKey: STABLE_KEY },
    });
  });

  it('leaves a delete that lands just after the document is attached', async () => {
    // The delete route removes the file, then clears the record. It read the
    // list with our document on it, so the document is gone on purpose.
    let deleted: Response | undefined;
    afterNextPolicyWrite(async () => (deleted = await deleteDocument()));

    await store();

    expect(deleted?.status).toBe(200);
    expect(policyListWrites()).toBe(2);
    expect(policy()?.document).toBeUndefined();
    expect(storage.objects.has(STABLE_KEY)).toBe(false);
  });

  it('refuses a delete whose file storage will not remove, so the upload cannot undo it', async () => {
    // Cleared anyway, the record would have no document while the file is
    // still stored. That is what a write from an older read leaves, so the
    // upload would attach the document again after the delete said it was gone.
    storage.refuseRemove = true;
    let deleted: Response | undefined;
    afterNextPolicyWrite(async () => (deleted = await deleteDocument()));

    const stored = await store();

    expect(deleted?.status).toBe(502);
    expect(await deleted?.json()).toMatchObject({ error: expect.stringMatching(/still attached/) });
    expect(policyListWrites()).toBe(1);
    expect(policy()?.document).toEqual(stored);
    expect(storage.objects.has(STABLE_KEY)).toBe(true);
  });

  it('leaves a newer upload that lands just after the document is attached', async () => {
    const newer = { storageKey: STABLE_KEY, uploadDate: '2099-01-01T00:00:00.000Z' };
    afterNextPolicyWrite(() =>
      kvStore.set(
        KEY,
        policies().map((p) => (p.id === POLICY ? { ...p, document: newer } : p)),
      ),
    );

    await store();

    expect(policyListWrites()).toBe(1);
    expect(policy()?.document).toEqual(newer);
  });

  it('gives up after three passes rather than writing forever', async () => {
    const olderRead = policies();
    for (let i = 0; i < 3; i++) afterNextPolicyWrite(() => kvStore.set(KEY, olderRead));

    await expect(store()).rejects.toThrow('Policy changed while its document was being saved');
    expect(policyListWrites()).toBe(3);
  });
});
