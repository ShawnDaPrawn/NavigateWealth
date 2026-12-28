/**
 * retirement-fna-routes.ts — Route Contract Tests
 * ================================================
 *
 * Eight routes, 142 statements uncovered. Same family and same harness as the
 * risk and tax suites; `client-access.ts` runs for real and only the
 * adviser-assignment lookup is stubbed.
 *
 * This file exists as much to cover the version fix as to cover the routes.
 * `getNextVersionNumber` here prefix-scanned `retirement_fna:${clientId}:`,
 * which holds the `:latest` and `:list` bookkeeping keys and never a session —
 * records live at `retirement_fna:${fnaId}` with a uuid id. The number an
 * adviser saw was therefore a function of which bookkeeping keys existed, not
 * of how many retirement analyses the client had.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
const logged = vi.hoisted(() => [] as unknown[]);
vi.mock('../stderr-logger.ts', () => {
  const write = (...line: unknown[]) => void logged.push(line);
  const log = { info: write, warn: write, error: write, debug: write, success: write };
  return { logger: log, createModuleLogger: () => log };
});
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);
vi.mock('../auth-mw.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAuthMwMockForFna(),
);

const prefill = vi.hoisted(() => ({
  retirementAutoPopulateFromResolver: vi.fn(async () => ({ currentAge: 41, retirementAge: 65 })),
}));
vi.mock('../form-prefill-auto-populate.ts', () => prefill);

import { kvStore } from './helpers/contract-harness.ts';
import { resetFnaHarness, seedFnaUser, fnaAssignments } from './helpers/fna-routes-harness.ts';
import { calculateRetirement } from '../../../../shared/fna-calculations/retirement.ts';

const app = (await import('../retirement-fna-routes.ts')).default;

const CLIENT_A = '11111111-2222-4333-8444-555555555555';
const CLIENT_B = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ADVISER_A = 'adviser-of-a';
const ADVISER_B = 'adviser-of-b';

const TOKENS: Record<string, { id: string; email: string; role?: string }> = {
  admin: { id: 'admin-1', email: 'admin@navigatewealth.co', role: 'admin' },
  adviserA: { id: ADVISER_A, email: 'a@navigatewealth.co', role: 'adviser' },
  adviserB: { id: ADVISER_B, email: 'b@navigatewealth.co', role: 'adviser' },
  clientA: { id: CLIENT_A, email: 'clienta@example.com', role: 'client' },
  paraplanner: { id: 'para-1', email: 'para@navigatewealth.co', role: 'paraplanner' },
};

function req(
  path: string,
  {
    as = 'admin',
    method = 'GET',
    body,
    auth = true,
  }: {
    as?: keyof typeof TOKENS | null;
    method?: string;
    body?: unknown;
    auth?: boolean;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (auth) headers.Authorization = `Bearer ${as ?? 'unknown-token'}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return app.request(path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const json = async (res: Response) => (await res.json()) as Record<string, never>;

async function create(clientId = CLIENT_A, as: keyof typeof TOKENS = 'admin') {
  const res = await req('/create', { method: 'POST', as, body: { clientId } });
  expect(res.status).toBe(200);
  return ((await json(res)) as unknown as { data: Record<string, never> }).data;
}

const record = (fnaId: string) =>
  kvStore.get(`retirement_fna:${fnaId}`) as Record<string, never> | undefined;
const latest = (clientId: string) =>
  kvStore.get(`retirement_fna:${clientId}:latest`) as Record<string, never> | undefined;
const list = (clientId: string) =>
  (kvStore.get(`retirement_fna:${clientId}:list`) as string[] | undefined) ?? [];

/** Enough for `performCalculations` to produce real numbers. */
const INPUTS = {
  currentAge: 41,
  retirementAge: 65,
  currentMonthlyIncome: 68_000,
  currentRetirementSavings: 1_250_000,
  currentMonthlyContribution: 11_500,
  yearsInRetirement: 25,
  inflationRate: 6,
  preRetirementReturn: 11,
  postRetirementReturn: 8,
  salaryEscalation: 6,
};

/** A session as it stands before the wizard's last step. */
async function calculated() {
  const fna = await create();
  await req(`/${fna.id}/inputs`, { method: 'PUT', body: INPUTS });
  await req(`/${fna.id}/calculate`, { method: 'POST' });
  return fna;
}

beforeEach(() => {
  kvStore.clear();
  logged.length = 0;
  resetFnaHarness();
  for (const [token, user] of Object.entries(TOKENS)) seedFnaUser(token, user);
  fnaAssignments.set(CLIENT_A, ADVISER_A);
  fnaAssignments.set(CLIENT_B, ADVISER_B);
  prefill.retirementAutoPopulateFromResolver.mockClear();
});

// ============================================================================
// AUTHORIZATION
// ============================================================================

describe('authorization', () => {
  const CLIENT_SCOPED: Array<[string, string]> = [
    ['GET', `/client/${CLIENT_A}`],
    ['GET', `/client/${CLIENT_A}/latest-published`],
    ['GET', `/client/${CLIENT_A}/auto-populate`],
  ];

  it.each(CLIENT_SCOPED)('%s %s needs a token', async (method, path) => {
    expect((await req(path, { method, auth: false })).status).toBe(401);
  });

  it.each(CLIENT_SCOPED)("%s %s denies the other client's adviser", async (method, path) => {
    expect((await req(path, { method, as: 'adviserB' })).status).toBe(403);
  });

  it.each(CLIENT_SCOPED)('%s %s denies a paraplanner', async (method, path) => {
    expect((await req(path, { method, as: 'paraplanner' })).status).toBe(403);
  });

  it('POST /create denies an adviser who does not hold the client', async () => {
    const res = await req('/create', {
      method: 'POST',
      as: 'adviserB',
      body: { clientId: CLIENT_A },
    });
    expect(res.status).toBe(403);
    expect(list(CLIENT_A)).toEqual([]);
  });

  const RECORD_SCOPED: Array<[string, (id: string) => string, unknown?]> = [
    ['GET', (id: string) => `/${id}`, undefined],
    ['PUT', (id: string) => `/${id}/inputs`, { currentAge: 50 }],
    ['POST', (id: string) => `/${id}/calculate`, undefined],
    ['PUT', (id: string) => `/${id}/publish`, undefined],
    ['PUT', (id: string) => `/${id}/unpublish`, undefined],
    ['PUT', (id: string) => `/${id}/draft`, undefined],
    ['PUT', (id: string) => `/${id}/archive`, undefined],
    ['DELETE', (id: string) => `/${id}`, undefined],
  ];

  it.each(RECORD_SCOPED)(
    "%s on a record denies another client's adviser",
    async (method, path, body) => {
      const fna = await create(CLIENT_A, 'adviserA');
      const res = await req(path(String(fna.id)), { method, as: 'adviserB', body });
      expect(res.status).toBe(403);
    },
  );

  it.each(RECORD_SCOPED)('%s on an unknown record is a 404', async (method, path, body) => {
    expect((await req(path('retirement-fna-nope'), { method, body })).status).toBe(404);
  });

  it('shows the client none of the drafts of their own analysis', async () => {
    expect((await req(`/client/${CLIENT_A}`, { as: 'clientA' })).status).toBe(403);
  });
});

// ============================================================================
// AFTER PUBLISH — unpublish, draft, archive, delete
// ============================================================================
//
// The SPA called all four and the server had none of them, so "Delete" in the
// FNA view dialog answered 404 for every Retirement FNA.

describe('after publish', () => {
  async function published() {
    const fna = await calculated();
    await req(`/${fna.id}/publish`, { method: 'PUT' });
    return fna;
  }

  it('unpublish returns the FNA to a draft and stops :latest serving it', async () => {
    const fna = await published();
    const res = await req(`/${fna.id}/unpublish`, { method: 'PUT' });
    expect(res.status).toBe(200);
    expect(record(fna.id)?.status).toBe('draft');
    expect(record(fna.id)?.publishedAt).toBeUndefined();
    expect(record(fna.id)?.publishedBy).toBeUndefined();
    expect(list(CLIENT_A)).toContain(fna.id);
    expect(latest(CLIENT_A)).toBeUndefined();
    const after = await req(`/client/${CLIENT_A}/latest-published`);
    expect(await json(after)).toEqual({ success: true, data: null });
  });

  it('unpublish refuses an FNA that is not published', async () => {
    const fna = await create();
    expect((await req(`/${fna.id}/unpublish`, { method: 'PUT' })).status).toBe(400);
  });

  it('unpublish leaves :latest alone when it points at another FNA', async () => {
    const first = await published();
    const second = await published();
    await req(`/${first.id}/unpublish`, { method: 'PUT' });
    expect((latest(CLIENT_A) as unknown as { id: string }).id).toBe(second.id);
  });

  it('draft clears a leftover publication stamp on a record that is already a draft', async () => {
    // A draft save used to change only `status`, so a draft could keep
    // `publishedAt` and the list still said "Published". Saving it again has
    // to clear that stamp, drop a `:latest` pointer at it, and leave it listed.
    const fna = await create();
    kvStore.set(`retirement_fna:${fna.id}`, {
      ...record(String(fna.id)),
      status: 'draft',
      publishedAt: '2020-01-01T00:00:00.000Z',
      publishedBy: 'admin-1',
    });
    kvStore.set(`retirement_fna:${CLIENT_A}:latest`, {
      id: fna.id,
      clientId: CLIENT_A,
      status: 'draft',
      publishedAt: '2020-01-01T00:00:00.000Z',
    });

    expect((await req(`/${fna.id}/draft`, { method: 'PUT' })).status).toBe(200);
    expect(record(String(fna.id))?.status).toBe('draft');
    expect(record(String(fna.id))?.publishedAt).toBeUndefined();
    expect(record(String(fna.id))?.publishedBy).toBeUndefined();
    expect(latest(CLIENT_A)).toBeUndefined();
    expect(list(CLIENT_A)).toContain(fna.id);
  });

  it('unpublish of the current FNA keeps an older published FNA as :latest', async () => {
    // Batch status (client portal and the adviser overview) reads only this
    // pointer. Deleting it when a newer plan is withdrawn hid the older plan
    // that was still published, and offered the client a fresh discovery.
    const older = await published();
    const newer = await published();
    expect((latest(CLIENT_A) as unknown as { id: string }).id).toBe(newer.id);

    const res = await req(`/${newer.id}/unpublish`, { method: 'PUT' });
    expect(res.status).toBe(200);
    expect(record(newer.id)?.status).toBe('draft');
    expect((latest(CLIENT_A) as unknown as { id: string; status: string }).id).toBe(older.id);
    expect((latest(CLIENT_A) as unknown as { status: string }).status).toBe('published');

    const after = await req(`/client/${CLIENT_A}/latest-published`);
    expect(((await json(after)) as unknown as { data: { id: string } }).data.id).toBe(older.id);
  });

  it('delete of the current FNA keeps an older published FNA as :latest', async () => {
    const older = await published();
    const newer = await published();
    const res = await req(`/${newer.id}`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(record(newer.id)).toBeUndefined();
    expect(list(CLIENT_A)).toEqual([older.id]);
    expect((latest(CLIENT_A) as unknown as { id: string }).id).toBe(older.id);
  });

  it('draft returns a published FNA to a draft, publication stamp included', async () => {
    const fna = await published();
    expect(record(fna.id)?.publishedAt).toBeTruthy();
    expect((await req(`/${fna.id}/draft`, { method: 'PUT' })).status).toBe(200);
    expect(record(fna.id)?.status).toBe('draft');
    expect(record(fna.id)?.publishedAt).toBeUndefined();
    expect(record(fna.id)?.publishedBy).toBeUndefined();
    expect(latest(CLIENT_A)).toBeUndefined();
  });

  it('archive keeps the record but takes it off the list and the pointer', async () => {
    const fna = await published();
    expect((await req(`/${fna.id}/archive`, { method: 'PUT' })).status).toBe(200);
    expect(record(fna.id)?.status).toBe('archived');
    expect(list(CLIENT_A)).not.toContain(fna.id);
    expect(latest(CLIENT_A)).toBeUndefined();
  });

  it('delete removes the record, its list entry and the pointer', async () => {
    const keep = await create();
    const fna = await published();
    const res = await req(`/${fna.id}`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(record(fna.id)).toBeUndefined();
    expect(list(CLIENT_A)).toEqual([keep.id]);
    expect(latest(CLIENT_A)).toBeUndefined();
  });
});

// ============================================================================
// CREATE + VERSIONING
// ============================================================================

describe('POST /create', () => {
  it('stores a draft and appends its id to the client list', async () => {
    const fna = await create();
    expect(fna.status).toBe('draft');
    expect(fna.results).toBeNull();
    expect(record(String(fna.id))).toBeTruthy();
    expect(list(CLIENT_A)).toEqual([fna.id]);
  });

  it('rejects a non-uuid clientId', async () => {
    const res = await req('/create', { method: 'POST', body: { clientId: 'nope' } });
    expect(res.status).toBe(400);
  });

  it('numbers versions from the client’s OWN sessions, one per create', async () => {
    // The regression: the old prefix scan matched only `:latest` and `:list`,
    // so this came out 1, then 2 for every create after the first, then 3 once
    // anything was published.
    const a = await calculated();
    const b = await create();
    const c = await create();
    expect([a.version, b.version, c.version]).toEqual([1, 2, 3]);

    await req(`/${a.id}/publish`, { method: 'PUT' });
    const d = await create();
    expect(d.version).toBe(4);
  });

  it('counts each client separately', async () => {
    await create(CLIENT_A, 'adviserA');
    await create(CLIENT_A, 'adviserA');
    expect((await create(CLIENT_B, 'adviserB')).version).toBe(1);
  });

  it('tolerates a list entry whose record has gone missing', async () => {
    // `mget` returns null for a dangling id. A version read must not throw on
    // one, or a single orphaned list entry would block every future create.
    const a = await create();
    kvStore.delete(`retirement_fna:${a.id}`);
    expect(list(CLIENT_A)).toEqual([a.id]);

    const b = await create();
    expect(b.version).toBe(1);
  });
});

// ============================================================================
// LIFECYCLE
// ============================================================================

describe('lifecycle', () => {
  it('merges input updates rather than replacing the inputs wholesale', async () => {
    const fna = await create();
    await req(`/${fna.id}/inputs`, { method: 'PUT', body: { currentAge: 41 } });
    await req(`/${fna.id}/inputs`, { method: 'PUT', body: { retirementAge: 65 } });

    const stored = record(String(fna.id))!;
    expect(stored.inputs).toEqual({ currentAge: 41, retirementAge: 65 });
  });

  it('rejects an empty input update', async () => {
    const fna = await create();
    expect((await req(`/${fna.id}/inputs`, { method: 'PUT', body: {} })).status).toBe(400);
  });

  it('calculates from the stored inputs and persists the result', async () => {
    const fna = await create();
    await req(`/${fna.id}/inputs`, { method: 'PUT', body: INPUTS });

    const res = await req(`/${fna.id}/calculate`, { method: 'POST' });
    expect(res.status).toBe(200);

    const stored = record(String(fna.id))!;
    expect(stored.results).toBeTruthy();
    expect(stored.results).not.toBeNull();
  });

  it('keeps the client’s income and savings out of the server log', async () => {
    const fna = await calculated();
    await req(`/${fna.id}/publish`, { method: 'PUT' });

    const text = JSON.stringify(logged);
    expect(text).toContain(fna.id);
    for (const figure of [
      INPUTS.currentMonthlyIncome,
      INPUTS.currentRetirementSavings,
      INPUTS.currentMonthlyContribution,
    ]) {
      expect(text).not.toContain(String(figure));
    }
  });

  it('refuses to calculate without an age rather than assuming one', async () => {
    const fna = await create();
    const { currentAge: _omit, ...noAge } = INPUTS;
    await req(`/${fna.id}/inputs`, { method: 'PUT', body: noAge });

    const res = await req(`/${fna.id}/calculate`, { method: 'POST' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/current age is required/);
    expect(record(String(fna.id))!.results).toBeNull();
  });

  it('stores exactly what the shared engine (the wizard preview) produces', async () => {
    const fna = await create();
    // As the wizard saves them: inputs and adjustments merged, fractions for rates.
    const saved = {
      currentAge: 45,
      retirementAge: 65,
      currentMonthlyIncome: 52_000,
      currentGrossMonthlyIncome: 75_000,
      currentMonthlyContribution: 9_000,
      currentRetirementSavings: 1_400_000,
      otherRetirementCapital: 250_000,
      otherMonthlyRetirementIncome: 6_000,
      inflationRate: 0.055,
      preRetirementReturn: 0.105,
      salaryEscalation: 0.065,
      adviserNotes: 'ignored by the engine',
    };
    await req(`/${fna.id}/inputs`, { method: 'PUT', body: saved });
    await req(`/${fna.id}/calculate`, { method: 'POST' });

    expect(record(String(fna.id))!.results).toEqual(
      calculateRetirement(saved, {
        inflationRate: 0.055,
        preRetirementReturn: 0.105,
        salaryEscalation: 0.065,
      }),
    );
  });

  it('parses stored string values the same way', async () => {
    const fna = await create();
    await req(`/${fna.id}/inputs`, {
      method: 'PUT',
      body: { currentAge: '50', retirementAge: '65', currentGrossMonthlyIncome: '60000' },
    });
    await req(`/${fna.id}/calculate`, { method: 'POST' });

    const results = record(String(fna.id))!.results as unknown as Record<string, unknown>;
    expect(results.yearsToRetirement).toBe(15);
    expect(results.incomeBasis).toBe('gross');
  });

  it.each([
    ['PUT', 'inputs', { currentAge: 60 }],
    ['POST', 'calculate', undefined],
  ])('refuses %s /:id/%s once published, until it is unpublished', async (method, action, body) => {
    // What was published is the record the client was given. An edit also left
    // the client's copy (`:latest`) and the adviser's saying different things.
    const { id } = await calculated();
    await req(`/${id}/publish`, { method: 'PUT' });
    const published = structuredClone(record(id));

    const refused = await req(`/${id}/${action}`, { method, body });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatch(/published.*Unpublish it first/);
    expect(record(id)).toEqual(published);

    await req(`/${id}/unpublish`, { method: 'PUT' });
    expect((await req(`/${id}/${action}`, { method, body })).status).toBe(200);
  });

  it('refuses to publish a session nobody has calculated', async () => {
    const fna = await create();
    const res = await req(`/${fna.id}/publish`, { method: 'PUT' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/not been calculated yet/);
    expect(record(String(fna.id))!.status).toBe('draft');
    expect(latest(CLIENT_A)).toBeUndefined();
  });

  it('publishing stamps the record and points :latest at it', async () => {
    const fna = await calculated();
    const res = await req(`/${fna.id}/publish`, { method: 'PUT' });
    expect(res.status).toBe(200);

    const stored = record(String(fna.id))!;
    expect(stored.status).toBe('published');
    expect(stored.publishedBy).toBe('admin-1');
    expect(latest(CLIENT_A)!.id).toBe(fna.id);
  });

  it('publishing a second session moves the pointer', async () => {
    const first = await calculated();
    const second = await calculated();
    await req(`/${first.id}/publish`, { method: 'PUT' });
    await req(`/${second.id}/publish`, { method: 'PUT' });
    expect(latest(CLIENT_A)!.id).toBe(second.id);
  });
});

// ============================================================================
// READS
// ============================================================================

describe('reads', () => {
  it('GET /client/:clientId returns the client’s sessions, newest update first', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.parse('2026-03-01T09:00:00.000Z'));
      const older = await create();
      vi.setSystemTime(Date.parse('2026-03-01T09:05:00.000Z'));
      const newer = await create();

      const res = await req(`/client/${CLIENT_A}`);
      const { data } = (await json(res)) as unknown as { data: Array<{ id: string }> };
      expect(data.map((s) => s.id)).toEqual([newer.id, older.id]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('GET /client/:clientId does not leak another client’s sessions', async () => {
    await create(CLIENT_B, 'adviserB');
    const res = await req(`/client/${CLIENT_A}`, { as: 'adviserA' });
    expect(((await json(res)) as unknown as { data: unknown[] }).data).toEqual([]);
  });

  it('GET /:fnaId authorizes on the OWNER stored on the record', async () => {
    const fna = await create(CLIENT_B, 'adviserB');
    expect((await req(`/${fna.id}`, { as: 'adviserB' })).status).toBe(200);
    expect((await req(`/${fna.id}`, { as: 'adviserA' })).status).toBe(403);
  });

  it('GET /client/:clientId/latest-published returns the pointer once published', async () => {
    const fna = await calculated();
    await req(`/${fna.id}/publish`, { method: 'PUT' });

    const res = await req(`/client/${CLIENT_A}/latest-published`);
    const { data } = (await json(res)) as unknown as { data: { id: string } };
    expect(data.id).toBe(fna.id);
  });

  it('GET /client/:clientId/latest-published falls back to the list when the pointer is gone', async () => {
    const fna = await calculated();
    await req(`/${fna.id}/publish`, { method: 'PUT' });
    kvStore.delete(`retirement_fna:${CLIENT_A}:latest`);

    const res = await req(`/client/${CLIENT_A}/latest-published`);
    const { data } = (await json(res)) as unknown as { data: { id: string } | null };
    expect(data?.id).toBe(fna.id);
  });

  it('GET /client/:clientId/latest-published never returns a draft held in the pointer', async () => {
    // An intake hand-off used to write its draft into `:latest`, and the card
    // then showed that draft as the client's current Retirement FNA.
    const published = await calculated();
    await req(`/${published.id}/publish`, { method: 'PUT' });
    kvStore.set(`retirement_fna:${CLIENT_A}:latest`, {
      id: 'intake-draft',
      clientId: CLIENT_A,
      status: 'draft',
    });

    const res = await req(`/client/${CLIENT_A}/latest-published`);
    const { data } = (await json(res)) as unknown as { data: { id: string } | null };
    expect(data?.id).toBe(published.id);
  });

  it('GET /client/:clientId/latest-published returns null when nothing is published', async () => {
    await create();
    const res = await req(`/client/${CLIENT_A}/latest-published`);
    expect(await json(res)).toEqual({ success: true, data: null });
  });

  it('GET /client/:clientId/auto-populate returns the resolver output', async () => {
    const res = await req(`/client/${CLIENT_A}/auto-populate`);
    expect(res.status).toBe(200);
    expect(prefill.retirementAutoPopulateFromResolver).toHaveBeenCalledWith(CLIENT_A);
  });
});
