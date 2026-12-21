/**
 * "Ask my adviser to look at this" — the route contract.
 * ======================================================
 *
 * A client's click here writes a task onto the staff board and sends an email
 * to a member of staff. That makes four things worth pinning:
 *
 *  1. WHO it is about is the signed-in client and nobody a request names.
 *  2. WHAT is quoted is the server's stored answer, never the request's text.
 *  3. WHERE it goes: the assigned adviser, or the practice when there is none.
 *  4. HOW OFTEN: the same answer raises one task, and a day has a ceiling.
 *
 * Real collaborators: the auth chain, the session store, the task and request
 * repositories and the in-memory KV. Only the email provider and the chat
 * module are stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers, email, rpc } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => `test-${key}` },
  };
  return {
    authUsers: new Map<string, Record<string, unknown>>(),
    email: {
      configured: true,
      sendEmail: vi.fn(async (_params: Record<string, unknown>) => true),
    },
    rpc: vi.fn(),
  };
});

vi.mock('../ai-usage-limit.ts', () => ({
  aiUsageLimit: () => async (_c: unknown, next: () => Promise<void>) => next(),
  chargeAiUsage: async () => null,
}));
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('jsr:@supabase/supabase-js@2.49.8', () => ({
  createClient: () => ({
    rpc,
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
    },
  }),
}));
vi.mock('../prompt-service.ts', () => ({
  ensureSeeded: vi.fn(async () => undefined),
  getActivePrompt: vi.fn(async () => null),
}));
vi.mock('../ai-advisor-chat.ts', () => ({
  ADVISOR_AGENT_ID: 'vasco-authenticated',
  buildAdvisorSseResponse: vi.fn(async () => new Response('data: hi\n\n')),
  answerAdvisorMessage: vi.fn(async () => 'An answer.'),
}));
vi.mock('../email-service.ts', () => ({
  isEmailConfigured: () => email.configured,
  getFooterSettings: async () => ({}),
  // The layout is not under test: keep the parts a reader would see.
  createEmailTemplate: (
    content: string,
    options: { greeting?: string; title?: string; buttonUrl?: string; buttonLabel?: string },
  ) =>
    [options.greeting, options.title, content, options.buttonLabel, options.buttonUrl].join('\n'),
  sendEmail: email.sendEmail,
}));

import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { PROFILE_KEY } from '../ai-advisor-shared.ts';
import { appendAdvisorSessionMessages, ensureAdvisorSession } from '../ai-advisor-store.ts';
import {
  ADVISER_NOTE_MAX,
  ADVISER_REQUESTS_PER_DAY,
  ADVISER_TEAM_LABEL,
  answerDigest,
} from '../../../../shared/vasco-adviser-request.ts';
import app from '../ai-advisor.ts';

const CLIENT = 'client-1';
const OTHER_CLIENT = 'client-2';
const ADVISER = 'adviser-1';
const QUESTION = "Am I covered if I can't work?";
const ANSWER =
  'You have **R 35,000 a month** of income protection with Sanlam, paying to age 65.\n\nThat is about 70% of your income.';

const asUser = (id: string, emailAddress = `${id}@example.co.za`) => {
  const token = `token-${id}`;
  authUsers.set(token, { id, email: emailAddress, app_metadata: {}, user_metadata: {} });
  return `Bearer ${token}`;
};

const seedClient = (clientId: string, profile: Record<string, unknown> = {}) =>
  kvStore.set(PROFILE_KEY(clientId), {
    role: 'client',
    firstName: 'Thandi',
    lastName: 'Mokoena',
    ...profile,
  });

const seedAdviser = (overrides: Record<string, unknown> = {}) =>
  kvStore.set(`personnel:profile:${ADVISER}`, {
    id: ADVISER,
    email: 'thabo@navigatewealth.co',
    firstName: 'Thabo',
    lastName: 'Nkosi',
    role: 'adviser',
    status: 'active',
    ...overrides,
  });

/** A chat with one exchange in it, as the stream leaves it. */
async function seedChat(
  clientId: string,
  exchanges: Array<[string, string]> = [[QUESTION, ANSWER]],
) {
  const session = await ensureAdvisorSession(clientId, null, 'Cover');
  let at = Date.parse('2026-12-04T09:00:00.000Z');
  for (const [question, answer] of exchanges) {
    await appendAdvisorSessionMessages(clientId, session.id, [
      { role: 'user', content: question, timestamp: new Date(at).toISOString() },
      { role: 'assistant', content: answer, timestamp: new Date(at + 1000).toISOString() },
    ]);
    at += 60_000;
  }
  return session.id;
}

const call = (path: string, init: RequestInit & { auth?: string } = {}) => {
  const { auth, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (auth) headers.set('Authorization', auth);
  if (rest.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return app.request(path, { ...rest, headers });
};

const send = (auth: string, payload: Record<string, unknown>) =>
  call('/adviser-requests', { method: 'POST', auth, body: JSON.stringify(payload) });

const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

type Task = Record<string, unknown> & { description: string; title: string };
const tasksOnBoard = () =>
  [...kvStore.entries()]
    .filter(([key]) => key.startsWith('task:'))
    .map(([, value]) => value as Task);

const lastEmail = () => email.sendEmail.mock.calls.at(-1)![0] as Record<string, unknown>;

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  email.configured = true;
  email.sendEmail.mockReset();
  email.sendEmail.mockResolvedValue(true);
  rpc.mockReset().mockResolvedValue({ data: true, error: null });
});

describe('who may use it', () => {
  it.each([
    ['GET', undefined],
    ['POST', JSON.stringify({ sessionId: 's', answer: 'a' })],
  ])('%s /adviser-requests rejects a request with no token', async (method, body) => {
    const res = await call('/adviser-requests', { method, body });

    expect(res.status).toBe(401);
    expect(tasksOnBoard()).toHaveLength(0);
  });

  it('shuts a suspended account out', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);
    kvStore.set(`security:${CLIENT}`, { suspended: true });

    const res = await send(auth, { sessionId, answer: ANSWER });

    expect(res.status).toBe(403);
    expect(tasksOnBoard()).toHaveLength(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });
});

describe('what a request must carry', () => {
  it.each([
    ['no answer', { sessionId: 's-1' }],
    ['no chat', { answer: ANSWER }],
    ['an empty answer', { sessionId: 's-1', answer: '' }],
    [
      'a note over the limit',
      { sessionId: 's-1', answer: ANSWER, note: 'x'.repeat(ADVISER_NOTE_MAX + 1) },
    ],
  ])('rejects %s', async (_label, payload) => {
    const res = await send(asUser(CLIENT), payload);

    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe('Validation failed');
    expect(tasksOnBoard()).toHaveLength(0);
  });

  it('rejects a body that is not JSON', async () => {
    const res = await call('/adviser-requests', {
      method: 'POST',
      auth: asUser(CLIENT),
      body: 'not json',
    });

    expect(res.status).toBe(400);
  });
});

describe('a client with an adviser', () => {
  it('puts a task on the adviser’s desk with the question, the answer and the note', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT, { adviserId: ADVISER });
    seedAdviser();
    const sessionId = await seedChat(CLIENT);

    const res = await send(auth, {
      sessionId,
      answer: ANSWER,
      note: '  Is 70% enough with the bond? Call me after 5.  ',
    });

    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.alreadySent).toBe(false);
    expect(body.request).toMatchObject({
      sessionId,
      answerDigest: answerDigest(ANSWER),
      sentTo: 'Thabo',
    });

    const [task] = tasksOnBoard();
    expect(tasksOnBoard()).toHaveLength(1);
    expect(task).toMatchObject({
      title: `Thandi Mokoena would like you to look at: ${QUESTION}`,
      status: 'new',
      priority: 'high',
      category: 'client',
      assignee_id: ADVISER,
      assignee_initials: 'TN',
      created_by: 'ask-vasco',
      tags: ['ask-vasco', 'client-request'],
      source: { kind: 'ask_vasco', ref: (body.request as { id: string }).id },
    });
    // The card names the client who asked.
    expect(rpc).toHaveBeenCalledWith('set_task_client', {
      p_task: task.id,
      p_created: task.created_at,
      p_actor: 'ask-vasco',
      p_client: CLIENT,
      p_expected: null,
    });
    expect(task.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(task.description).toContain(QUESTION);
    expect(task.description).toContain('R 35,000 a month');
    expect(task.description).toContain('Is 70% enough with the bond? Call me after 5.');
    expect(task.description).toContain(`clientId=${CLIENT}`);
  });

  it('emails the adviser the client’s own words and keeps the figures out of the mailbox', async () => {
    const auth = asUser(CLIENT, 'thandi@example.co.za');
    seedClient(CLIENT, { adviserId: ADVISER });
    seedAdviser();
    const sessionId = await seedChat(CLIENT);

    await send(auth, { sessionId, answer: ANSWER, note: 'Call me after 5.' });

    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const sent = lastEmail();
    expect(sent).toMatchObject({
      kind: 'adviser_request_alert',
      to: 'thabo@navigatewealth.co',
      subject: 'Thandi Mokoena has asked you to look at something',
      replyTo: { email: 'thandi@example.co.za', name: 'Thandi Mokoena' },
    });
    // It is an email to staff: filing it under the client would list it in
    // their history as something sent to them.
    expect(sent.clientId).toBeUndefined();
    for (const part of [sent.html, sent.text] as string[]) {
      expect(part).toContain('Am I covered if I can');
      expect(part).toContain('Call me after 5.');
      // Vasco's answer has the client's figures in it: task and record only.
      expect(part).not.toContain('35,000');
      expect(part).not.toContain('Sanlam');
    }
    expect(sent.html).toContain('Hi Thabo,');
  });

  it('links an adviser, who cannot open the board, to the client’s record', async () => {
    seedClient(CLIENT, { adviserId: ADVISER });
    seedAdviser({ role: 'adviser' });
    const sessionId = await seedChat(CLIENT);

    await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(lastEmail().text).toContain(`module=clients&clientId=${CLIENT}`);
    expect(lastEmail().text).toContain('Open their record');
    // And it does not send them to a task they cannot open.
    expect(lastEmail().text).toContain('are in the Ask Vasco tab of their record');
    expect(lastEmail().text).not.toContain('in the task raised for you');
  });

  it('links an admin to the task itself', async () => {
    seedClient(CLIENT, { adviserId: ADVISER });
    seedAdviser({ role: 'super_admin' });
    const sessionId = await seedChat(CLIENT);

    await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    const [task] = tasksOnBoard();
    expect(lastEmail().text).toContain(`module=tasks&task=${task.id as string}`);
    expect(lastEmail().text).toContain('in the task raised for you');
  });

  it('escapes what the client typed before it reaches an email', async () => {
    seedClient(CLIENT, { adviserId: ADVISER });
    seedAdviser();
    const sessionId = await seedChat(CLIENT);

    await send(asUser(CLIENT), {
      sessionId,
      answer: ANSWER,
      note: '<img src=x onerror=alert(1)>',
    });

    expect(lastEmail().html).not.toContain('<img src=x');
    expect(lastEmail().html).toContain('&lt;img src=x');
  });
});

describe('a client with no adviser, or one who cannot be reached', () => {
  it('goes to the practice mailbox as an unassigned task', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);

    const res = await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(res.status).toBe(201);
    expect((await json(res)).request).toMatchObject({ sentTo: ADVISER_TEAM_LABEL });
    const [task] = tasksOnBoard();
    expect(task).toMatchObject({ assignee_id: null, assignee_initials: null });
    expect(task.description).toContain('No adviser is assigned to this client');
    expect(lastEmail()).toMatchObject({ to: 'info@navigatewealth.co' });
    expect(lastEmail().text).toContain('practice mailbox');
    expect(lastEmail().text).toContain(`module=tasks&task=${task.id as string}`);
  });

  it.each([
    ['is suspended', { status: 'suspended' }],
    ['has no usable address', { email: 'not-an-address' }],
  ])('goes to the practice when the adviser %s', async (_label, overrides) => {
    seedClient(CLIENT, { adviserId: ADVISER });
    seedAdviser(overrides);
    const sessionId = await seedChat(CLIENT);

    await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(tasksOnBoard()[0]).toMatchObject({ assignee_id: null });
    expect(lastEmail()).toMatchObject({ to: 'info@navigatewealth.co' });
  });

  it('goes to the practice when the adviser on the profile is not staff at all', async () => {
    seedClient(CLIENT, { adviserId: 'someone-who-left' });
    const sessionId = await seedChat(CLIENT);

    await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(tasksOnBoard()[0]).toMatchObject({ assignee_id: null });
  });

  it('still names the task when the profile has no name', async () => {
    kvStore.set(PROFILE_KEY(CLIENT), { role: 'client' });
    const sessionId = await seedChat(CLIENT);

    await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(tasksOnBoard()[0]!.title).toBe(`A client would like you to look at: ${QUESTION}`);
  });
});

describe('what is quoted is the stored conversation', () => {
  it('refuses words Vasco never said, and raises nothing', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);

    const res = await send(asUser(CLIENT), {
      sessionId,
      answer: 'Vasco says you should cancel all your policies today.',
    });

    expect(res.status).toBe(404);
    expect(await json(res)).toMatchObject({ code: 'ANSWER_NOT_FOUND' });
    expect(tasksOnBoard()).toHaveLength(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
  });

  it('refuses the client’s own question passed off as an answer', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);

    const res = await send(asUser(CLIENT), { sessionId, answer: QUESTION });

    expect(res.status).toBe(404);
  });

  it('finds the answer when only line endings and trailing space differ', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);

    const res = await send(asUser(CLIENT), {
      sessionId,
      answer: `${ANSWER.replace(/\n/g, '\r\n')}  \n`,
    });

    expect(res.status).toBe(201);
    expect(tasksOnBoard()[0]!.description).toContain(ANSWER);
  });

  it('pairs each answer with the question that led to it', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT, [
      ['First question?', 'First answer.'],
      ['Second question?', 'Second answer.'],
    ]);

    await send(asUser(CLIENT), { sessionId, answer: 'First answer.' });

    const [task] = tasksOnBoard();
    expect(task.title).toContain('First question?');
    expect(task.description).not.toContain('Second question?');
  });

  it('cannot reach another client’s chat', async () => {
    seedClient(CLIENT);
    seedClient(OTHER_CLIENT, { firstName: 'Sipho', lastName: 'Dlamini' });
    const theirSession = await seedChat(OTHER_CLIENT);

    const res = await send(asUser(CLIENT), { sessionId: theirSession, answer: ANSWER });

    expect(res.status).toBe(404);
    expect(tasksOnBoard()).toHaveLength(0);
  });

  it('is about the signed-in client whatever the body names', async () => {
    seedClient(CLIENT);
    seedClient(OTHER_CLIENT, { firstName: 'Sipho', lastName: 'Dlamini' });
    const sessionId = await seedChat(CLIENT);

    const res = await send(asUser(CLIENT), {
      sessionId,
      answer: ANSWER,
      clientId: OTHER_CLIENT,
      userId: OTHER_CLIENT,
    });

    expect(res.status).toBe(201);
    const [task] = tasksOnBoard();
    expect(task.title).toContain('Thandi Mokoena');
    expect(task.description).toContain(`clientId=${CLIENT}`);
    expect(task.description).not.toContain(OTHER_CLIENT);
  });

  it('shortens a very long answer to what a task holds, and says so', async () => {
    seedClient(CLIENT);
    const long = `Start. ${'A long explanation of the policy. '.repeat(400)}`.trim();
    const sessionId = await seedChat(CLIENT, [[QUESTION, long]]);

    const res = await send(asUser(CLIENT), { sessionId, answer: long });

    expect(res.status).toBe(201);
    const { description } = tasksOnBoard()[0]!;
    expect(description.length).toBeLessThanOrEqual(5000);
    expect(description).toContain('shortened: the full answer is in their record');
    expect(description).toContain(`clientId=${CLIENT}`);
  });
});

describe('how often', () => {
  it('raises one task however many times the same answer is sent', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);

    const first = await send(auth, { sessionId, answer: ANSWER });
    const second = await send(auth, { sessionId, answer: ANSWER, note: 'Again' });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    const again = await json(second);
    expect(again.alreadySent).toBe(true);
    expect((again.request as { id: string }).id).toBe(
      ((await json(first)).request as { id: string }).id,
    );
    expect(tasksOnBoard()).toHaveLength(1);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });

  it(`stops at ${ADVISER_REQUESTS_PER_DAY} in a day and tells the client what to do`, async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const exchanges = Array.from(
      { length: ADVISER_REQUESTS_PER_DAY + 1 },
      (_, i): [string, string] => [`Question ${i}?`, `Answer ${i}.`],
    );
    const sessionId = await seedChat(CLIENT, exchanges);

    for (let i = 0; i < ADVISER_REQUESTS_PER_DAY; i += 1) {
      expect((await send(auth, { sessionId, answer: `Answer ${i}.` })).status).toBe(201);
    }
    const over = await send(auth, { sessionId, answer: `Answer ${ADVISER_REQUESTS_PER_DAY}.` });

    expect(over.status).toBe(429);
    const body = await json(over);
    expect(body.code).toBe('ADVISER_REQUEST_LIMIT');
    expect(body.error).toMatch(/call the office/);
    expect(tasksOnBoard()).toHaveLength(ADVISER_REQUESTS_PER_DAY);
  });

  it('does not count one client’s requests against another', async () => {
    seedClient(CLIENT);
    seedClient(OTHER_CLIENT);
    const exchanges = Array.from({ length: ADVISER_REQUESTS_PER_DAY }, (_, i): [string, string] => [
      `Question ${i}?`,
      `Answer ${i}.`,
    ]);
    const mine = await seedChat(CLIENT, exchanges);
    const theirs = await seedChat(OTHER_CLIENT);
    for (let i = 0; i < ADVISER_REQUESTS_PER_DAY; i += 1) {
      await send(asUser(CLIENT), { sessionId: mine, answer: `Answer ${i}.` });
    }

    const res = await send(asUser(OTHER_CLIENT), { sessionId: theirs, answer: ANSWER });

    expect(res.status).toBe(201);
  });

  it('lets a request through once the earlier ones are more than a day old', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);
    const old = new Date(Date.now() - 25 * 3_600_000).toISOString();
    kvStore.set(`ai_advisor:${CLIENT}:adviser_request_ledger`, {
      rev: 'earlier',
      sentAt: Array.from({ length: ADVISER_REQUESTS_PER_DAY }, () => old),
    });

    const res = await send(auth, { sessionId, answer: ANSWER });

    expect(res.status).toBe(201);
  });
});

/**
 * Two tabs, or a double tap on a slow connection. The requests interleave at
 * every await, so each reads the store before the other has written to it: a
 * check that reads first and writes afterwards lets both through.
 */
describe('when requests arrive together', () => {
  it('raises one task and one email for the same answer sent twice at once', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);

    const responses = await Promise.all([
      send(auth, { sessionId, answer: ANSWER }),
      send(auth, { sessionId, answer: ANSWER }),
      send(auth, { sessionId, answer: ANSWER }),
    ]);

    expect(responses.map((res) => res.status).sort()).toEqual([200, 200, 201]);
    expect(tasksOnBoard()).toHaveLength(1);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
    const bodies = await Promise.all(responses.map(json));
    const ids = new Set(bodies.map((body) => (body.request as { id: string }).id));
    expect(ids.size).toBe(1);
  });

  it(`holds the ceiling at ${ADVISER_REQUESTS_PER_DAY} when more than that arrive at once`, async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const count = ADVISER_REQUESTS_PER_DAY + 3;
    const exchanges = Array.from({ length: count }, (_, i): [string, string] => [
      `Question ${i}?`,
      `Answer ${i}.`,
    ]);
    const sessionId = await seedChat(CLIENT, exchanges);

    const responses = await Promise.all(
      exchanges.map(([, answer]) => send(auth, { sessionId, answer })),
    );

    const statuses = responses.map((res) => res.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(ADVISER_REQUESTS_PER_DAY);
    expect(statuses.filter((status) => status === 429)).toHaveLength(3);
    expect(tasksOnBoard()).toHaveLength(ADVISER_REQUESTS_PER_DAY);
    expect(email.sendEmail).toHaveBeenCalledTimes(ADVISER_REQUESTS_PER_DAY);
  });
});

describe('when the task cannot be raised', () => {
  it('fails the request and leaves the answer unsent, so the client can try again', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);
    const write = vi.mocked(kv.set).getMockImplementation()!;
    vi.mocked(kv.set).mockImplementation(async (key: string, value: unknown) => {
      if (key.startsWith('task:')) throw new Error('database unavailable');
      return write(key, value);
    });

    const failed = await send(auth, { sessionId, answer: ANSWER });
    vi.mocked(kv.set).mockImplementation(write);

    expect(failed.status).toBe(500);
    expect(tasksOnBoard()).toHaveLength(0);
    expect(email.sendEmail).not.toHaveBeenCalled();
    const listed = await json(
      await call(`/adviser-requests?sessionId=${sessionId}`, { method: 'GET', auth }),
    );
    expect(listed.requests).toEqual([]);

    const retried = await send(auth, { sessionId, answer: ANSWER });

    expect(retried.status).toBe(201);
    expect(tasksOnBoard()).toHaveLength(1);
  });
});

describe('when the client cannot be linked to the task', () => {
  it('still raises the task and emails the adviser', async () => {
    seedClient(CLIENT, { adviserId: ADVISER });
    seedAdviser();
    const sessionId = await seedChat(CLIENT);
    rpc.mockRejectedValue(new Error('database unavailable'));

    const res = await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(res.status).toBe(201);
    expect(tasksOnBoard()).toHaveLength(1);
    expect(email.sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe('when the email does not go', () => {
  it('still raises the task and tells the client it was sent', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);
    email.sendEmail.mockRejectedValue(new Error('provider down'));

    const res = await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(res.status).toBe(201);
    expect(tasksOnBoard()).toHaveLength(1);
    const stored = [...kvStore.entries()].find(([key]) => key.includes(':adviser_request:'))![1];
    expect(stored).toMatchObject({ emailed: false });
  });

  it('raises the task when email is not configured at all', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);
    email.configured = false;

    const res = await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    expect(res.status).toBe(201);
    expect(email.sendEmail).not.toHaveBeenCalled();
    expect(tasksOnBoard()).toHaveLength(1);
  });

  it('records that the email went when it did', async () => {
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);

    await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    const stored = [...kvStore.entries()].find(([key]) => key.includes(':adviser_request:'))![1];
    expect(stored).toMatchObject({ emailed: true, taskId: tasksOnBoard()[0]!.id });
  });
});

describe('GET /adviser-requests', () => {
  it('lists what the client has sent, and nothing that would identify the task', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const sessionId = await seedChat(CLIENT);
    await send(auth, { sessionId, answer: ANSWER, note: 'A private note' });

    const body = await json(await call('/adviser-requests', { auth }));

    expect(body.requests).toEqual([
      {
        id: expect.any(String),
        sessionId,
        answerDigest: answerDigest(ANSWER),
        createdAt: expect.any(String),
        sentTo: ADVISER_TEAM_LABEL,
      },
    ]);
  });

  it('narrows to one chat', async () => {
    const auth = asUser(CLIENT);
    seedClient(CLIENT);
    const first = await seedChat(CLIENT);
    const second = await seedChat(CLIENT, [['Another?', 'Another answer.']]);
    await send(auth, { sessionId: first, answer: ANSWER });
    await send(auth, { sessionId: second, answer: 'Another answer.' });

    const body = await json(
      await call(`/adviser-requests?sessionId=${encodeURIComponent(second)}`, { auth }),
    );

    expect((body.requests as Array<{ sessionId: string }>).map((r) => r.sessionId)).toEqual([
      second,
    ]);
  });

  it('never shows one client another client’s requests', async () => {
    seedClient(CLIENT);
    seedClient(OTHER_CLIENT);
    const sessionId = await seedChat(CLIENT);
    await send(asUser(CLIENT), { sessionId, answer: ANSWER });

    const body = await json(await call('/adviser-requests', { auth: asUser(OTHER_CLIENT) }));

    expect(body.requests).toEqual([]);
  });
});
