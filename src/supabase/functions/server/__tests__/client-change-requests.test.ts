/**
 * Asking for a change to a policy from the client portal.
 * =======================================================
 *
 * "Make a Change" used to post to the public POST /submissions with the anon
 * key, carrying a client id the browser chose. Anyone could file a change
 * request against any client. Now:
 *
 *   - POST /client-portal/change-requests takes the client from the session,
 *     and only for one of the client's own active policies;
 *   - the public POST /submissions refuses a change request, or anything that
 *     claims the client portal as its channel.
 *
 * Real: route wiring, validation, the in-memory KV, the submissions service.
 * Stubbed: the auth guard (role-aware stand-in) and the logger.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});

// The atomic Postgres limiter, as a counter that reserves on every call.
const limiter = vi.hoisted(() => {
  const attempts = new Map<string, number>();
  let failing = false;
  return {
    attempts,
    fail: (value: boolean) => {
      failing = value;
    },
    checkRateLimit: async (id: string, action: string, config: { maxAttempts: number }) => {
      const key = `${action}:${id}`;
      const count = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, count);
      const allowed = !failing && count <= config.maxAttempts;
      return { allowed, remaining: 0, resetAt: new Date(), blocked: !allowed };
    },
  };
});
vi.mock('../rateLimiter.ts', () => ({ checkRateLimit: limiter.checkRateLimit }));

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAuth: makeRoleGate(['client', 'adviser', 'admin', 'super_admin'], 'AUTH', 'client'),
    requireAdmin: makeRoleGate(['admin', 'super_admin', 'super-admin'], 'FORBIDDEN_ADMIN'),
  };
});

const { kvStore, request } = await import('./helpers/contract-harness.ts');
const portal = (await import('../client-portal-routes.ts')).default;
const { CHANGE_REQUESTS_PER_HOUR, changeRequestIndexKey } =
  await import('../client-portal-routes.ts');
const submissions = (await import('../submissions-routes.ts')).default;

const submissionsStored = () =>
  [...kvStore.entries()]
    .filter(([k]) => k.startsWith('submission:'))
    .map(
      ([, v]) =>
        v as {
          type: string;
          sourceChannel: string;
          payload: Record<string, unknown>;
          submitterEmail?: string;
        },
    );

const body = (over: Record<string, unknown> = {}) => ({
  holdingId: 'p1',
  clientName: 'Thandi Mokoena',
  service: 'retirement-planning',
  serviceLabel: 'Retirement Planning',
  provider: 'Allan Gray',
  productName: 'Retirement Annuity',
  policyNumber: 'AGRA-1',
  currentStatus: 'active',
  changeType: 'bank_account_change',
  changeTypeLabel: 'Bank account change',
  changeSummary: 'Change the bank account.',
  additionalNotes: 'New account from March.',
  ...over,
});

const send = (user: string, payload: unknown, as = 'client') =>
  request(portal, '/change-requests', { as, user, method: 'POST', body: payload });

beforeEach(() => {
  kvStore.clear();
  limiter.attempts.clear();
  limiter.fail(false);
  kvStore.set('policies:client:client-a', [
    { id: 'p1', clientId: 'client-a' },
    { id: 'p-old', clientId: 'client-a', archived: true },
  ]);
  kvStore.set('policies:client:client-b', [{ id: 'pb', clientId: 'client-b' }]);
});

describe('POST /client-portal/change-requests', () => {
  it('needs a session', async () => {
    const res = await request(portal, '/change-requests', {
      method: 'POST',
      body: body(),
      auth: false,
    });
    expect(res.status).toBe(401);
    expect(submissionsStored()).toHaveLength(0);
  });

  it("files a change request for the client's own policy, with the client from the session", async () => {
    const res = await send('client-a', body({ clientId: 'client-b' }));
    expect(res.status).toBe(201);
    const [saved] = submissionsStored();
    expect(saved).toMatchObject({
      type: 'change_request',
      sourceChannel: 'client_portal',
      submitterEmail: 'client-a@test.co',
      payload: {
        clientId: 'client-a',
        clientName: 'Thandi Mokoena',
        holdingId: 'p1',
        changeType: 'bank_account_change',
        additionalNotes: 'New account from March.',
      },
    });
  });

  it('takes what ServiceRequestModal sends: a claim that names no policy', async () => {
    const claim = {
      clientName: 'Thandi Mokoena',
      service: 'risk-management',
      serviceLabel: 'Risk Management',
      changeType: 'claim',
      changeTypeLabel: 'Claim Request',
      additionalNotes: 'Type of claim: Death Claim\nBrief description: Example',
    };
    expect((await send('client-a', claim)).status).toBe(201);
    expect(submissionsStored()[0]).toMatchObject({
      type: 'change_request',
      payload: { ...claim, clientId: 'client-a' },
    });
  });

  it("refuses another client's policy", async () => {
    const res = await send('client-a', body({ holdingId: 'pb' }));
    expect(res.status).toBe(404);
    expect(submissionsStored()).toHaveLength(0);
  });

  it('refuses an archived policy', async () => {
    const res = await send('client-a', body({ holdingId: 'p-old' }));
    expect(res.status).toBe(404);
  });

  it('refuses a request without a change type', async () => {
    const res = await send('client-a', body({ changeType: '' }));
    expect(res.status).toBe(400);
    expect(submissionsStored()).toHaveLength(0);
  });

  it(`stops after ${CHANGE_REQUESTS_PER_HOUR} requests in an hour`, async () => {
    for (let i = 0; i < CHANGE_REQUESTS_PER_HOUR; i++) {
      expect((await send('client-a', body())).status).toBe(201);
    }
    const res = await send('client-a', body());
    expect(res.status).toBe(429);
    expect(submissionsStored()).toHaveLength(CHANGE_REQUESTS_PER_HOUR);
  });

  it('counts each client on their own, through the atomic limiter', async () => {
    kvStore.set('policies:client:client-b', [{ id: 'pb', clientId: 'client-b' }]);
    expect((await send('client-a', body())).status).toBe(201);
    expect((await send('client-b', body({ holdingId: 'pb' }))).status).toBe(201);
    expect([...limiter.attempts.entries()]).toEqual([
      ['client-change-request:client-a', 1],
      ['client-change-request:client-b', 1],
    ]);
  });

  it('refuses the request when the limiter cannot decide', async () => {
    limiter.fail(true);
    const res = await send('client-a', body());
    expect(res.status).toBe(429);
    expect(submissionsStored()).toHaveLength(0);
  });

  it('finds a policy in a register stored as an object with a policies list', async () => {
    kvStore.set('policies:client:client-a', { policies: [{ id: 'p1', clientId: 'client-a' }] });
    expect((await send('client-a', body())).status).toBe(201);
  });

  it('finds a policy in a register keyed by category', async () => {
    kvStore.set('policies:client:client-a', {
      risk_planning: [{ id: 'r1' }],
      retirement_planning: [{ id: 'p1' }],
    });
    expect((await send('client-a', body())).status).toBe(201);
  });
});

describe('POST /submissions (public) no longer takes change requests', () => {
  const publicPost = (payload: unknown) =>
    request(submissions, '/', { method: 'POST', body: payload, auth: false });

  it('refuses a change request', async () => {
    const res = await publicPost({
      type: 'change_request',
      sourceChannel: 'website_form',
      submitterEmail: 'someone@example.com',
      payload: { clientId: 'client-a', changeType: 'bank_account_change' },
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
    expect(submissionsStored()).toHaveLength(0);
  });

  it('refuses anything that claims the client portal as its channel', async () => {
    const res = await publicPost({
      type: 'contact',
      sourceChannel: 'client_portal',
      submitterEmail: 'someone@example.com',
      payload: { message: 'hi' },
    });
    expect(res.status).toBe(401);
    expect(submissionsStored()).toHaveLength(0);
  });

  it('still takes a website contact form', async () => {
    const res = await publicPost({
      type: 'contact',
      sourceChannel: 'website_form',
      submitterEmail: 'someone@example.com',
      payload: { message: 'hi' },
    });
    expect(res.status).toBe(201);
    expect(submissionsStored()).toHaveLength(1);
  });
});

describe('GET /client-portal/change-requests', () => {
  type Listed = { id: string; status: string; changeTypeLabel: string; [k: string]: unknown };
  const list = async (user: string, as = 'client') => {
    const res = await request(portal, '/change-requests', { as, user });
    return { status: res.status, data: ((await res.json()) as { data?: Listed[] }).data ?? [] };
  };
  const sent = async (user: string, over: Record<string, unknown> = {}) =>
    ((await (await send(user, body(over))).json()) as { data: { id: string } }).data.id;

  it('needs a session', async () => {
    const res = await request(portal, '/change-requests', { auth: false });
    expect(res.status).toBe(401);
  });

  it("lists the client's own requests, newest first, with how far its task has got", async () => {
    vi.useFakeTimers({ now: new Date('2026-12-01T09:00:00Z'), toFake: ['Date'] });
    try {
      const first = await sent('client-a');
      vi.setSystemTime(new Date('2026-12-02T09:00:00Z'));
      const second = await sent('client-a', { changeTypeLabel: 'Beneficiary change' });
      const row = kvStore.get(`submission:${first}`) as Record<string, unknown>;
      kvStore.set(`submission:${first}`, {
        ...row,
        notes: 'Waiting on the provider form',
        assignedTo: 'staff-1',
      });
      const task = `task:${row.taskId}`;
      kvStore.set(task, { ...(kvStore.get(task) as object), status: 'in_progress' });

      const { status, data } = await list('client-a');
      expect(status).toBe(200);
      expect(data.map((r) => [r.id, r.status])).toEqual([
        [second, 'new'],
        [first, 'pending'],
      ]);
      expect(data[0]).toMatchObject({
        changeTypeLabel: 'Beneficiary change',
        provider: 'Allan Gray',
        productName: 'Retirement Annuity',
        holdingId: 'p1',
      });
      // Staff notes and who handles it stay in the admin.
      expect(JSON.stringify(data)).not.toContain('Waiting on the provider form');
      expect(data[0]).not.toHaveProperty('assignedTo');
      expect(data[0]).not.toHaveProperty('payload');
    } finally {
      vi.useRealTimers();
    }
  });

  it('still lists the newest when a client has more requests than one read returns', async () => {
    // The store reads keys in ascending order, at most 1,000 at a time. Keyed
    // by submission id, a client's oldest 1,000 came back and a new request
    // never showed.
    for (let i = 0; i < 1000; i++) {
      // Shaped like the ids submissions-service gives: sub_<ms>_<random>.
      const at = Date.UTC(2025, 0, 1, 0, i);
      const id = `sub_${at}_old${String(i).padStart(3, '0')}`;
      const submittedAt = new Date(at).toISOString();
      kvStore.set(`submission:${id}`, {
        id,
        type: 'change_request',
        status: 'completed',
        submittedAt,
        updatedAt: submittedAt,
        payload: { clientId: 'client-a', holdingId: 'p1' },
      });
      kvStore.set(`client_change_request:${changeRequestIndexKey('client-a', submittedAt, id)}`, {
        submissionId: id,
        submittedAt,
      });
    }
    const latest = await sent('client-a');
    const { data } = await list('client-a');
    expect(data).toHaveLength(20);
    expect(data[0].id).toBe(latest);
  });

  it("does not show another client's requests", async () => {
    await sent('client-b', { holdingId: 'pb' });
    expect((await list('client-a')).data).toEqual([]);
    expect((await list('client-b')).data).toHaveLength(1);
  });

  it('drops a request the practice deleted, and an index entry that names a different client', async () => {
    const gone = await sent('client-a');
    kvStore.delete(`submission:${gone}`);
    const other = await sent('client-b', { holdingId: 'pb' });
    kvStore.set(`client_change_request:client-a:${other}`, {
      submissionId: other,
      submittedAt: '2026-12-01T00:00:00Z',
    });
    expect((await list('client-a')).data).toEqual([]);
  });
});
