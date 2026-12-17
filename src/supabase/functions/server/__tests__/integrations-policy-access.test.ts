/**
 * Policy documents and policy extraction — who may reach another client's data.
 * ===========================================================================
 *
 * Both routers took a `clientId` from the caller (query, body or form field)
 * behind nothing but `requireAuth`, which any self-registered client passes.
 * The sibling `/policies` CRUD checked ownership; these two did not, so a
 * client could fetch a signed URL to any other client's policy schedule,
 * replace or delete it, read the AI-extracted policy data, or spend the firm's
 * AI budget on a provider-wide re-extraction.
 *
 *   - Policy DOCUMENTS are downloaded from the client's own service pages as
 *     well as the admin panel, so the download uses the shared client-access
 *     policy: self, platform admin, or the client's assigned adviser. Upload
 *     and delete change what the practice holds, so they are staff-only.
 *   - Policy RECORDS are read by the client but changed only by staff
 *     (platform admin or assigned adviser). A client asks for a change
 *     through the portal instead.
 *   - Policy EXTRACTION is only ever called from the admin panel, so every
 *     route is admin-only. That is pinned by walking the router's own route
 *     table, so a route added later without the guard fails here too.
 *
 * Real: route wiring, the client-access policy, the in-memory KV. Stubbed: the
 * auth guards (role-aware stand-ins), storage, and the adviser lookup.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

const storage = vi.hoisted(() => ({
  replacePolicyDocumentForPolicy: vi.fn(async () => ({ storageKey: 'new-key' })),
  remove: vi.fn(async () => ({ error: null })),
  createSignedUrl: vi.fn(async () => ({
    data: { signedUrl: 'https://signed/doc.pdf' },
    error: null,
  })),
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
    // requireAuth admits ANY signed-in role — so a route still on it lets a
    // client through, which is exactly what these tests must catch.
    requireAuth: makeRoleGate(['client', 'adviser', 'admin', 'super_admin'], 'AUTH', 'client'),
    requireAdmin: makeRoleGate(['admin', 'super_admin', 'super-admin'], 'FORBIDDEN_ADMIN'),
  };
});
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  chargeAiUsage: async () => null,
}));
vi.mock('../fna-intake-adviser-resolver.ts', () => ({
  resolveClientAdviserUserId: vi.fn(async (clientId: string) =>
    clientId === 'client-a' ? 'adviser-of-a' : null,
  ),
}));
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ like: () => ({ data: [], error: null }) }) }),
    storage: {
      from: () => ({ createSignedUrl: storage.createSignedUrl, remove: storage.remove }),
    },
  }),
}));
vi.mock('../integrations-document-storage.ts', () => ({
  POLICY_DOC_BUCKET: 'policy-documents',
  ensurePolicyDocBucket: vi.fn(async () => undefined),
  replacePolicyDocumentForPolicy: storage.replacePolicyDocumentForPolicy,
}));
vi.mock('../policy-extraction-service.ts', () => ({
  extractPolicyDocument: vi.fn(async () => ({ success: true })),
  getProviderTerminology: vi.fn(async () => null),
  saveProviderTerminology: vi.fn(async () => undefined),
  getAllProviderTerminologies: vi.fn(async () => []),
  buildHistoryEntry: vi.fn(() => ({})),
}));
vi.mock('../integrations-derive.ts', () => ({ recalculateClientTotals: vi.fn(async () => {}) }));

const { kvStore, request, multipart, routeRegistrations } =
  await import('./helpers/contract-harness.ts');
const documents = (await import('../integrations-policy-documents-routes.ts')).default;
const extraction = (await import('../integrations-policy-extraction-routes.ts')).default;
const policyRoutes = (await import('../integrations-policy-routes.ts')).default;

const POLICIES_A = 'policies:client:client-a';
const seedPolicyOfA = () =>
  kvStore.set(POLICIES_A, [
    { id: 'p1', clientId: 'client-a', document: { storageKey: 'client-a/p1.pdf' } },
  ]);

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  seedPolicyOfA();
});

describe('policy documents — download', () => {
  const download = (as: string, user: string) =>
    request(documents, '/policy-documents/download?policyId=p1&clientId=client-a', { as, user });

  it('refuses another client, and mints no signed URL', async () => {
    const res = await download('client', 'client-b');
    expect(res.status).toBe(403);
    expect(storage.createSignedUrl).not.toHaveBeenCalled();
  });

  it('refuses an adviser who is not assigned to the client', async () => {
    const res = await download('adviser', 'some-other-adviser');
    expect(res.status).toBe(403);
    expect(storage.createSignedUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['the client themself', 'client', 'client-a'],
    ['their assigned adviser', 'adviser', 'adviser-of-a'],
    ['an admin', 'admin', 'admin-1'],
  ])('allows %s', async (_label, as, user) => {
    const res = await download(as, user);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ url: 'https://signed/doc.pdf' });
  });
});

describe('policy documents — changes', () => {
  it("refuses another client replacing a client's document", async () => {
    const form = multipart([
      { name: 'file', value: '%PDF-1.4', filename: 'x.pdf', type: 'application/pdf' },
      { name: 'policyId', value: 'p1' },
      { name: 'clientId', value: 'client-a' },
      { name: 'uploadedBy', value: 'client-b' },
    ]);
    const res = await request(documents, '/policy-documents/upload', {
      as: 'client',
      user: 'client-b',
      method: 'POST',
      form,
    });
    expect(res.status).toBe(403);
    expect(storage.replacePolicyDocumentForPolicy).not.toHaveBeenCalled();
  });

  it("refuses another client deleting a client's document, and leaves it in place", async () => {
    const res = await request(documents, '/policy-documents', {
      as: 'client',
      user: 'client-b',
      method: 'DELETE',
      body: { policyId: 'p1', clientId: 'client-a' },
    });
    expect(res.status).toBe(403);
    expect(storage.remove).not.toHaveBeenCalled();
    expect((kvStore.get(POLICIES_A) as Array<{ document?: unknown }>)[0].document).toBeDefined();
  });

  it('refuses the client removing their own document, and leaves it in place', async () => {
    const res = await request(documents, '/policy-documents', {
      as: 'client',
      user: 'client-a',
      method: 'DELETE',
      body: { policyId: 'p1', clientId: 'client-a' },
    });
    expect(res.status).toBe(403);
    expect(storage.remove).not.toHaveBeenCalled();
    expect((kvStore.get(POLICIES_A) as Array<{ document?: unknown }>)[0].document).toBeDefined();
  });

  it('refuses the client replacing their own document', async () => {
    const form = multipart([
      { name: 'file', value: '%PDF-1.4', filename: 'x.pdf', type: 'application/pdf' },
      { name: 'policyId', value: 'p1' },
      { name: 'clientId', value: 'client-a' },
      { name: 'uploadedBy', value: 'client-a' },
    ]);
    const res = await request(documents, '/policy-documents/upload', {
      as: 'client',
      user: 'client-a',
      method: 'POST',
      form,
    });
    expect(res.status).toBe(403);
    expect(storage.replacePolicyDocumentForPolicy).not.toHaveBeenCalled();
  });

  it.each([
    ['their assigned adviser', 'adviser', 'adviser-of-a'],
    ['an admin', 'admin', 'admin-1'],
  ])('lets %s remove the document', async (_label, as, user) => {
    const res = await request(documents, '/policy-documents', {
      as,
      user,
      method: 'DELETE',
      body: { policyId: 'p1', clientId: 'client-a' },
    });
    expect(res.status).toBe(200);
    expect(storage.remove).toHaveBeenCalledWith(['client-a/p1.pdf']);
    expect((kvStore.get(POLICIES_A) as Array<{ document?: unknown }>)[0].document).toBeUndefined();
  });

  it('keeps the document attached when storage will not remove the file', async () => {
    storage.remove.mockResolvedValueOnce({ error: { message: 'Storage refused' } } as never);
    const res = await request(documents, '/policy-documents', {
      as: 'admin',
      user: 'admin-1',
      method: 'DELETE',
      body: { policyId: 'p1', clientId: 'client-a' },
    });
    expect(res.status).toBe(502);
    expect((kvStore.get(POLICIES_A) as Array<{ document?: unknown }>)[0].document).toBeDefined();
  });
});

describe('policy delete — the document file goes first', () => {
  const deletePolicy = () =>
    request(policyRoutes, '/policies?id=p1&clientId=client-a', {
      as: 'admin',
      user: 'admin-1',
      method: 'DELETE',
    });

  it('removes the policy once its document file is gone', async () => {
    const res = await deletePolicy();
    expect(res.status).toBe(200);
    expect(storage.remove).toHaveBeenCalledWith(['client-a/p1.pdf']);
    expect(kvStore.get(POLICIES_A)).toEqual([]);
  });

  // Deleting the policy anyway left its PDF stored with nothing pointing at it.
  it('keeps the policy when storage will not remove its document', async () => {
    storage.remove.mockResolvedValueOnce({ error: { message: 'Storage refused' } } as never);
    const res = await deletePolicy();
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/was not deleted/) });
    expect(kvStore.get(POLICIES_A)).toHaveLength(1);
  });
});

describe('policy records — the client reads, only staff change', () => {
  const writes: Array<[string, string, string, Record<string, unknown>]> = [
    [
      'create',
      'POST',
      '/policies',
      { clientId: 'client-a', categoryId: 'risk', providerId: 'prov-1', data: {} },
    ],
    ['update', 'PUT', '/policies', { id: 'p1', clientId: 'client-a', data: { cover: 1 } }],
    ['delete', 'DELETE', '/policies?id=p1&clientId=client-a', { id: 'p1', clientId: 'client-a' }],
    ['archive', 'POST', '/policies/archive', { id: 'p1', clientId: 'client-a', reason: 'x' }],
    ['reinstate', 'POST', '/policies/reinstate', { id: 'p1', clientId: 'client-a' }],
    ['recalculate totals', 'POST', '/recalculate-totals', { clientId: 'client-a' }],
  ];

  it.each(writes)('refuses the client: %s on their own policy', async (_l, method, path, body) => {
    const before = JSON.stringify(kvStore.get(POLICIES_A));
    const res = await request(policyRoutes, path, { as: 'client', user: 'client-a', method, body });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'FORBIDDEN_STAFF_ONLY' });
    expect(JSON.stringify(kvStore.get(POLICIES_A))).toBe(before);
  });

  it.each(writes)(
    'refuses an adviser not assigned to the client: %s',
    async (_l, method, path, body) => {
      const res = await request(policyRoutes, path, {
        as: 'adviser',
        user: 'other-adviser',
        method,
        body,
      });
      expect(res.status).toBe(403);
    },
  );

  it.each(writes)('lets the assigned adviser through: %s', async (_l, method, path, body) => {
    const res = await request(policyRoutes, path, {
      as: 'adviser',
      user: 'adviser-of-a',
      method,
      body,
    });
    expect(res.status).not.toBe(403);
  });

  it.each(writes)('lets an admin through: %s', async (_l, method, path, body) => {
    const res = await request(policyRoutes, path, { as: 'admin', user: 'admin-1', method, body });
    expect(res.status).not.toBe(403);
  });

  it('still lets the client read their own policies', async () => {
    const res = await request(policyRoutes, '/policies?clientId=client-a', {
      as: 'client',
      user: 'client-a',
    });
    expect(res.status).toBe(200);
  });

  it('covers every route that changes a policy, so a new one must be added above', () => {
    const changing = routeRegistrations(policyRoutes)
      .filter((r) => r.method !== 'GET' && r.method !== 'ALL')
      .map((r) => `${r.method} ${r.path}`);
    expect(new Set(changing)).toEqual(
      new Set([
        'POST /policies/archive',
        'POST /policies/reinstate',
        'POST /policies',
        'PUT /policies',
        'DELETE /policies',
        'POST /recalculate-totals',
      ]),
    );
  });
});

describe('policy extraction — admin only', () => {
  const routes = routeRegistrations(extraction)
    .filter((r) => r.method !== 'ALL')
    .map((r) => [r.method, r.path] as const)
    .filter(([m, p], i, all) => all.findIndex(([m2, p2]) => m2 === m && p2 === p) === i);

  it('walks every route the router registers', () => {
    expect(routes.length).toBeGreaterThanOrEqual(10);
  });

  it.each(routes)('refuses a signed-in client: %s %s', async (method, path) => {
    const res = await request(
      extraction,
      `${path}?policyId=p1&clientId=client-a&leftId=l&rightId=r&providerId=x`,
      {
        as: 'client',
        user: 'client-a',
        method,
        ...(method === 'GET' ? {} : { body: { policyId: 'p1', clientId: 'client-a' } }),
      },
    );
    expect(res.status).toBe(403);
  });

  it('still serves an admin', async () => {
    const res = await request(extraction, '/provider-terminology', { as: 'admin' });
    expect(res.status).toBe(200);
  });
});
