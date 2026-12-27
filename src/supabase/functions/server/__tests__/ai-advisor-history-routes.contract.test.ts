/**
 * ai-advisor.ts — chat, history and the staff-proxy write routes
 * =============================================================
 *
 * The other half of Ask Vasco: the non-streaming chat turn, a client's own
 * history, and the staff routes that read, clear and delete a client's
 * conversation on their behalf.
 *
 * These are the destructive ones. `assertCanProxyClientVasco` gates reads and
 * deletes through the same allow-list, so the tests here make explicit which
 * roles can erase a client's conversation record — see the `viewer` case at the
 * foot of the file, which is pinned as current behaviour and flagged, not
 * endorsed.
 *
 * Real collaborators: the whole auth chain, the advisor session store, the
 * in-memory KV. Only OpenAI, the prompt service and the Supabase client are
 * stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers, chat, chargeAiUsage, inserts } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: {
      get: (key: string) => (key === 'OPENAI_API_KEY' ? 'test-openai-key' : `test-${key}`),
    },
  };
  return {
    authUsers: new Map<string, Record<string, unknown>>(),
    inserts: [] as Array<{ table: string; row: Record<string, unknown> }>,
    chargeAiUsage: vi.fn(async (): Promise<Response | null> => null),
    chat: {
      buildAdvisorSseResponse: vi.fn(async () => new Response('data: hi\n\n', { status: 200 })),
      answerAdvisorMessage: vi.fn(async () => 'A considered answer.'),
    },
  };
});

// The AI limiter fails CLOSED when its counter is unreachable — correct in
// production (a limiter outage must not become unlimited spend), and it means
// every metered route answers 429 under a harness with no Postgres. These tests
// are about the route's own behaviour; `ai-usage-limit.test.ts` and
// `ai-usage-limit-coverage.test.ts` cover the limiter itself.
vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => {
    await next();
  },
  chargeAiUsage,
}));

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
    },
    from: (table: string) => ({
      insert: async (row: Record<string, unknown>) => {
        inserts.push({ table, row });
        return { error: null };
      },
    }),
  }),
}));
vi.mock('../prompt-service.ts', () => ({
  ensureSeeded: vi.fn(async () => undefined),
  getActivePrompt: vi.fn(async () => 'Stored base prompt.'),
}));
vi.mock('../ai-advisor-chat.ts', () => ({
  ADVISOR_AGENT_ID: 'vasco-authenticated',
  ...chat,
}));

import { kvStore } from './helpers/contract-harness.ts';
import { PROFILE_KEY } from '../ai-advisor-shared.ts';
import { ensureAdvisorSession, loadAdvisorSessionMessages } from '../ai-advisor-store.ts';
import app from '../ai-advisor.ts';

const CLIENT = 'client-1';
const ADVISER = 'adviser-1';

const asUser = (id: string, role?: string) => {
  const token = `token-${id}-${role ?? 'none'}`;
  authUsers.set(token, {
    id,
    email: `${id}@example.co.za`,
    app_metadata: role ? { role } : {},
    user_metadata: {},
  });
  return `Bearer ${token}`;
};

const seedClientProfile = (userId: string, profile: Record<string, unknown> = {}) =>
  kvStore.set(PROFILE_KEY(userId), { role: 'client', ...profile });

const call = (path: string, init: RequestInit & { auth?: string } = {}) => {
  const { auth, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (auth) headers.set('Authorization', auth);
  if (rest.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return app.request(path, { ...rest, headers });
};

const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  inserts.length = 0;
  Object.values(chat).forEach((fn) => fn.mockClear());
});

describe('POST /chat', () => {
  it('refuses an empty message', async () => {
    const res = await call('/chat', {
      method: 'POST',
      auth: asUser(CLIENT, 'client'),
      body: JSON.stringify({ message: '' }),
    });

    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe('Message required');
    expect(chat.answerAdvisorMessage).not.toHaveBeenCalled();
  });

  it('answers, and records both turns against the authenticated user', async () => {
    const res = await call('/chat', {
      method: 'POST',
      auth: asUser(CLIENT, 'client'),
      body: JSON.stringify({ message: 'Should I move my RA offshore?' }),
    });

    expect(await json(res)).toEqual({ message: 'A considered answer.' });
    // Asked as the caller from the verified token, about the caller's own record.
    expect(chat.answerAdvisorMessage).toHaveBeenCalledWith(CLIENT, 'Should I move my RA offshore?');
    // Both halves of the exchange are stored, keyed to the caller from the
    // verified token rather than anything in the body.
    expect(inserts).toHaveLength(2);
    expect(inserts.every((i) => String(i.row.key).startsWith(`ai_advisor:${CLIENT}:chat:`))).toBe(
      true,
    );
    expect(inserts.map((i) => (i.row.value as { role: string }).role)).toEqual([
      'user',
      'assistant',
    ]);
  });

  it('orders the client message before the reply in KEY order, not just write order', async () => {
    // Regression, caught by Codex on #245. Both rows share one `exchangeAt`
    // and both `toISOString()` calls run back-to-back after the AI call
    // returns, so the two stored `timestamp` values usually land in the same
    // millisecond. `migrateLegacyAdvisorHistory` sorts by that timestamp with
    // a stable sort over key-ascending input, so on a tie the transcript order
    // IS the key order. When the keys differed only by a random uuid that made
    // it a coin flip whether the migrated history showed the assistant
    // answering a question the client had not asked yet.
    //
    // The ordinal segment between the timestamp and the uuid is what fixes it,
    // so assert on the segment itself rather than on one lucky sort.
    const ordinalOf = (key: string) => key.split(':')[4];

    await call('/chat', {
      method: 'POST',
      auth: asUser(CLIENT, 'client'),
      body: JSON.stringify({ message: 'first question' }),
    });

    const [userRow, assistantRow] = inserts;
    expect((userRow.row.value as { role: string }).role).toBe('user');
    expect((assistantRow.row.value as { role: string }).role).toBe('assistant');
    expect(ordinalOf(String(userRow.row.key))).toBe('0');
    expect(ordinalOf(String(assistantRow.row.key))).toBe('1');

    // And the behavioural consequence, over enough exchanges that a coin flip
    // could not survive: sorting every stored key ascending reproduces the
    // whole conversation in the order it happened.
    //
    // The clock is driven forward between turns because that is what a real
    // conversation does — each exchange waits on an OpenAI round trip, so two
    // exchanges cannot share a millisecond. Left on the mocked clock all six
    // turns share one `exchangeAt`, the ordinal then groups all six questions
    // ahead of all six answers, and the test would be asserting against a
    // scenario the product cannot produce. What the ordinal is responsible for
    // is the order WITHIN an exchange; across exchanges the timestamp does it.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      let clock = Date.parse('2026-03-01T09:00:00.000Z');
      for (const message of ['second', 'third', 'fourth', 'fifth', 'sixth']) {
        clock += 4_000;
        vi.setSystemTime(clock);
        await call('/chat', {
          method: 'POST',
          auth: asUser(CLIENT, 'client'),
          body: JSON.stringify({ message }),
        });
      }
    } finally {
      vi.useRealTimers();
    }

    // Drop the first exchange: it ran on the real clock, whose epoch is far
    // ahead of the fixed one above, so it does not sort alongside the rest.
    const rolesInKeyOrder = inserts
      .slice(2)
      .sort((a, b) => String(a.row.key).localeCompare(String(b.row.key)))
      .map((i) => (i.row.value as { role: string }).role);

    expect(rolesInKeyOrder).toHaveLength(10);
    for (let i = 0; i < rolesInKeyOrder.length; i += 2) {
      expect(rolesInKeyOrder.slice(i, i + 2)).toEqual(['user', 'assistant']);
    }
  });

  it('refuses a message that is not text', async () => {
    const res = await call('/chat', {
      method: 'POST',
      auth: asUser(CLIENT, 'client'),
      body: JSON.stringify({ message: { $ne: null } }),
    });

    expect(res.status).toBe(400);
    expect(chat.answerAdvisorMessage).not.toHaveBeenCalled();
  });

  it("answers a turn the model could not start with the engine's own status", async () => {
    const { VascoEngineError } = await import('../vasco-engine.ts');
    chat.answerAdvisorMessage.mockRejectedValueOnce(
      new VascoEngineError('Vasco is very busy right now. Please try again in a minute.', 429),
    );

    const res = await call('/chat', {
      method: 'POST',
      auth: asUser(CLIENT, 'client'),
      body: JSON.stringify({ message: 'hello' }),
    });

    expect(res.status).toBe(429);
    expect((await json(res)).error).toContain('very busy');
    expect(inserts).toHaveLength(0);
  });

  it('reports a model failure as a 500 and stores nothing', async () => {
    chat.answerAdvisorMessage.mockRejectedValueOnce(new Error('model unavailable'));

    const res = await call('/chat', {
      method: 'POST',
      auth: asUser(CLIENT, 'client'),
      body: JSON.stringify({ message: 'hello' }),
    });

    expect(res.status).toBe(500);
    expect((await json(res)).error).toBe('model unavailable');
    expect(inserts).toHaveLength(0);
  });
});

describe('GET /history', () => {
  it('reports an empty conversation rather than an error', async () => {
    const res = await call('/history', { auth: asUser(CLIENT, 'client') });

    expect(await json(res)).toEqual({ messages: [], sessionId: null, session: null });
  });

  it('returns the most recent session when none is named', async () => {
    const session = await ensureAdvisorSession(CLIENT, null, 'My thread');

    const body = await json(await call('/history', { auth: asUser(CLIENT, 'client') }));

    expect(body.sessionId).toBe(session.id);
  });

  it('returns a named session', async () => {
    const session = await ensureAdvisorSession(CLIENT, null, 'My thread');

    const body = await json(
      await call(`/history?sessionId=${session.id}`, { auth: asUser(CLIENT, 'client') }),
    );

    expect(body).toMatchObject({ sessionId: session.id });
  });

  it('404s a session that belongs to someone else', async () => {
    const other = await ensureAdvisorSession('client-2', null, 'Theirs');

    const res = await call(`/history?sessionId=${other.id}`, { auth: asUser(CLIENT, 'client') });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /history', () => {
  it('clears one named session without removing it', async () => {
    // Clearing keeps the thread so the client can carry on in it; deleting the
    // whole conversation is the no-sessionId case below.
    const session = await ensureAdvisorSession(CLIENT, null, 'My thread');

    const body = await json(
      await call(`/history?sessionId=${session.id}`, {
        method: 'DELETE',
        auth: asUser(CLIENT, 'client'),
      }),
    );

    expect(body.success).toBe(true);
    expect(body.session).toMatchObject({ id: session.id });
    await expect(loadAdvisorSessionMessages(CLIENT, session.id)).resolves.toEqual([]);
  });

  it("404s clearing a session that is not the caller's", async () => {
    const other = await ensureAdvisorSession('client-2', null, 'Theirs');

    const res = await call(`/history?sessionId=${other.id}`, {
      method: 'DELETE',
      auth: asUser(CLIENT, 'client'),
    });

    expect(res.status).toBe(404);
  });

  it('removes every session when none is named', async () => {
    await ensureAdvisorSession(CLIENT, null, 'One');
    await ensureAdvisorSession(CLIENT, null, 'Two');

    const res = await call('/history', { method: 'DELETE', auth: asUser(CLIENT, 'client') });

    expect(await json(res)).toEqual({ success: true });
    const remaining = await json(await call('/sessions', { auth: asUser(CLIENT, 'client') }));
    expect(remaining.sessions).toEqual([]);
  });

  it("leaves another client's conversation alone", async () => {
    await ensureAdvisorSession(CLIENT, null, 'Mine');
    await ensureAdvisorSession('client-2', null, 'Theirs');

    await call('/history', { method: 'DELETE', auth: asUser(CLIENT, 'client') });

    const theirs = await json(await call('/sessions', { auth: asUser('client-2', 'client') }));
    expect((theirs.sessions as unknown[]).length).toBe(1);
  });
});

describe('GET and DELETE /admin/sessions/:sessionId', () => {
  beforeEach(() => {
    seedClientProfile(CLIENT, { adviserId: ADVISER });
  });

  it('requires the clientUserId on both', async () => {
    const auth = asUser('staff-1', 'admin');

    await expect(call('/admin/sessions/s-1', { auth }).then((r) => r.status)).resolves.toBe(400);
    await expect(
      call('/admin/sessions/s-1', { method: 'DELETE', auth }).then((r) => r.status),
    ).resolves.toBe(400);
  });

  it("refuses an adviser who is not the client's", async () => {
    const session = await ensureAdvisorSession(CLIENT, null, 'Theirs');
    const auth = asUser('adviser-2', 'adviser');

    await expect(
      call(`/admin/sessions/${session.id}?clientUserId=${CLIENT}`, { auth }).then((r) => r.status),
    ).resolves.toBe(403);
    await expect(
      call(`/admin/sessions/${session.id}?clientUserId=${CLIENT}`, {
        method: 'DELETE',
        auth,
      }).then((r) => r.status),
    ).resolves.toBe(403);
  });

  it('serves the session with its messages to permitted staff', async () => {
    const session = await ensureAdvisorSession(CLIENT, null, 'Their thread');

    const body = await json(
      await call(`/admin/sessions/${session.id}?clientUserId=${CLIENT}`, {
        auth: asUser(ADVISER, 'adviser'),
      }),
    );

    expect(body.session).toMatchObject({ id: session.id });
    expect(Array.isArray(body.messages)).toBe(true);
  });

  it("404s a session id that is not the named client's", async () => {
    const other = await ensureAdvisorSession('client-2', null, 'Someone else');

    const res = await call(`/admin/sessions/${other.id}?clientUserId=${CLIENT}`, {
      auth: asUser('staff-1', 'admin'),
    });

    expect(res.status).toBe(404);
  });

  it('deletes the session', async () => {
    const session = await ensureAdvisorSession(CLIENT, null, 'Doomed');
    const auth = asUser('staff-1', 'admin');

    const res = await call(`/admin/sessions/${session.id}?clientUserId=${CLIENT}`, {
      method: 'DELETE',
      auth,
    });

    expect(await json(res)).toEqual({ success: true });
    const listed = await json(await call(`/admin/sessions?clientUserId=${CLIENT}`, { auth }));
    expect((listed.sessions as Array<{ id: string }>).map((s) => s.id)).not.toContain(session.id);
  });
});

describe('POST /admin/chat/stream', () => {
  beforeEach(() => {
    seedClientProfile(CLIENT, { adviserId: ADVISER });
  });

  it('requires a clientUserId in the body', async () => {
    const res = await call('/admin/chat/stream', {
      method: 'POST',
      auth: asUser('staff-1', 'admin'),
      body: JSON.stringify({ messages: [] }),
    });

    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe('clientUserId is required');
    expect(chat.buildAdvisorSseResponse).not.toHaveBeenCalled();
  });

  it('treats a blank clientUserId as missing', async () => {
    const res = await call('/admin/chat/stream', {
      method: 'POST',
      auth: asUser('staff-1', 'admin'),
      body: JSON.stringify({ messages: [], clientUserId: '   ' }),
    });

    expect(res.status).toBe(400);
  });

  it('refuses an adviser streaming into a client who is not theirs', async () => {
    const res = await call('/admin/chat/stream', {
      method: 'POST',
      auth: asUser('adviser-2', 'adviser'),
      body: JSON.stringify({ messages: [], clientUserId: CLIENT }),
    });

    expect(res.status).toBe(403);
    expect(chat.buildAdvisorSseResponse).not.toHaveBeenCalled();
  });

  it('streams into the named client for permitted staff', async () => {
    await call('/admin/chat/stream', {
      method: 'POST',
      auth: asUser(ADVISER, 'adviser'),
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'checking in' }],
        clientUserId: CLIENT,
        sessionId: 's-9',
      }),
    });

    // The stream is written into the CLIENT's conversation, not the adviser's.
    expect(chat.buildAdvisorSseResponse).toHaveBeenCalledWith(
      CLIENT,
      [{ role: 'user', content: 'checking in' }],
      's-9',
      // 4th arg: the request Origin, forwarded for allow-listed CORS on the
      // stream (cors-origin.ts). No Origin header is sent here.
      undefined,
      // 5th arg: Vasco is told a staff member is asking, so it speaks about
      // the client rather than to them.
      { openedByStaff: true },
    );
  });

  it('charges the staff member who asks, and stops them at their limit', async () => {
    chargeAiUsage.mockResolvedValueOnce(Response.json({ code: 'AI_USAGE_LIMIT' }, { status: 429 }));
    const res = await call('/admin/chat/stream', {
      method: 'POST',
      auth: asUser(ADVISER, 'adviser'),
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'checking in' }],
        clientUserId: CLIENT,
      }),
    });

    expect(res.status).toBe(429);
    expect(chargeAiUsage).toHaveBeenCalledWith(expect.anything(), {
      surface: 'ai-advisor',
      userId: ADVISER,
    });
    expect(chat.buildAdvisorSseResponse).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated request with the auth error shape', async () => {
    const res = await call('/admin/chat/stream', {
      method: 'POST',
      body: JSON.stringify({ messages: [], clientUserId: CLIENT }),
    });

    expect(res.status).toBe(401);
    expect(await json(res)).toMatchObject({ code: 'AUTH_REQUIRED' });
  });
});

describe('DELETE /admin/history', () => {
  beforeEach(() => {
    seedClientProfile(CLIENT, { adviserId: ADVISER });
  });

  it('requires the clientUserId', async () => {
    const res = await call('/admin/history', {
      method: 'DELETE',
      auth: asUser('staff-1', 'admin'),
    });

    expect(res.status).toBe(400);
  });

  it('clears one named session', async () => {
    const session = await ensureAdvisorSession(CLIENT, null, 'Their thread');

    const body = await json(
      await call(`/admin/history?clientUserId=${CLIENT}&sessionId=${session.id}`, {
        method: 'DELETE',
        auth: asUser(ADVISER, 'adviser'),
      }),
    );

    expect(body.success).toBe(true);
    await expect(loadAdvisorSessionMessages(CLIENT, session.id)).resolves.toEqual([]);
  });

  it("404s clearing a session that is not the named client's", async () => {
    const other = await ensureAdvisorSession('client-2', null, 'Someone else');

    const res = await call(`/admin/history?clientUserId=${CLIENT}&sessionId=${other.id}`, {
      method: 'DELETE',
      auth: asUser('staff-1', 'admin'),
    });

    expect(res.status).toBe(404);
  });

  it("removes the client's whole conversation when no session is named", async () => {
    await ensureAdvisorSession(CLIENT, null, 'One');
    await ensureAdvisorSession(CLIENT, null, 'Two');
    const auth = asUser('staff-1', 'admin');

    const res = await call(`/admin/history?clientUserId=${CLIENT}`, { method: 'DELETE', auth });

    expect(await json(res)).toEqual({ success: true });
    const listed = await json(await call(`/admin/sessions?clientUserId=${CLIENT}`, { auth }));
    expect(listed.sessions).toEqual([]);
  });

  it("refuses an adviser who is not the client's", async () => {
    const res = await call(`/admin/history?clientUserId=${CLIENT}`, {
      method: 'DELETE',
      auth: asUser('adviser-2', 'adviser'),
    });

    expect(res.status).toBe(403);
  });

  it('refuses a client trying to clear another client', async () => {
    const res = await call(`/admin/history?clientUserId=${CLIENT}`, {
      method: 'DELETE',
      auth: asUser('client-2', 'client'),
    });

    expect(res.status).toBe(403);
  });
});

describe('the destructive routes and the non-admin staff roles', () => {
  beforeEach(() => {
    seedClientProfile(CLIENT, { adviserId: ADVISER });
  });

  it.each(['viewer', 'compliance', 'compliance_officer', 'paraplanner'])(
    "refuses a %s — erasing a client's conversation is not theirs to do",
    async (role) => {
      // These roles used to pass the same "elevated" allow-list as admins, so
      // `viewer` — the role whose name promises read-only — could erase a
      // client's whole Ask Vasco record. The proxy now follows the one policy
      // in client-access.ts: platform admins, or the client's ASSIGNED adviser.
      // Other personnel roles have no assignment model, so they are denied
      // until one exists; an admin still performs any erasure request.
      await ensureAdvisorSession(CLIENT, null, 'Their thread');

      const res = await call(`/admin/history?clientUserId=${CLIENT}`, {
        method: 'DELETE',
        auth: asUser(`staff-${role}`, role),
      });

      expect(res.status).toBe(403);
      const listed = await json(
        await call(`/admin/sessions?clientUserId=${CLIENT}`, {
          auth: asUser('admin-1', 'admin'),
        }),
      );
      expect(listed.sessions).toHaveLength(1);
    },
  );

  it('an admin can still clear a client conversation', async () => {
    await ensureAdvisorSession(CLIENT, null, 'Their thread');
    const auth = asUser('admin-1', 'admin');

    const res = await call(`/admin/history?clientUserId=${CLIENT}`, { method: 'DELETE', auth });

    expect(res.status).toBe(200);
    const listed = await json(await call(`/admin/sessions?clientUserId=${CLIENT}`, { auth }));
    expect(listed.sessions).toEqual([]);
  });
});
