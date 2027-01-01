/**
 * will-chat-service.ts — contract tests
 * =====================================
 *
 * An AI-conducted will interview. The output is a draft last will and
 * testament, so the properties worth pinning are the ones that decide whether
 * a document gets treated as finished: how completion is detected, how the
 * reply is split into the will draft and its accompanying registers, and that
 * a will can never be filed from a session that has not produced one.
 *
 * The profile pre-load is the other half. It puts a client's date of birth and
 * address into the model prompt, so what goes in there — what is kept back, and what
 * happens when the profile is missing — is asserted directly.
 *
 * Real collaborators: the in-memory KV, the real completion detector and
 * section parser. Only the OpenAI HTTP boundary is stubbed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: {
      get: (key: string) => (key === 'OPENAI_API_KEY' ? 'test-openai-key' : undefined),
    },
  };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

import { kvStore } from './helpers/contract-harness.ts';
import {
  createSession,
  deleteSession,
  getClientSessions,
  getProfileContext,
  getSession,
  persistExchange,
  saveCompletedWill,
  sendAndPersist,
} from '../will-chat-service.ts';
import type { WillChatSession } from '../will-chat-types.ts';

const CLIENT = 'client-1';
const ADVISER = 'adviser-1';

/** A reply that the completion detector accepts as a finished will. */
const COMPLETED_REPLY = [
  '# LAST WILL AND TESTAMENT',
  'I, Thandi Nkosi, revoke all former wills.',
  '',
  '## ISSUE REGISTER',
  '1. No alternate executor named.',
  '',
  '## EXECUTION CHECKLIST',
  '- Two witnesses required.',
  '',
  '## CLIENT CONFIRMATION SUMMARY',
  'Please confirm the residue clause.',
].join('\n');

const seedProfile = (fields: Record<string, unknown>) =>
  kvStore.set(`user_profile:${CLIENT}:personal_info`, fields);

const seedClientKeys = (fields: Record<string, unknown>) =>
  kvStore.set(`user_profile:${CLIENT}:client_keys`, fields);

const responsesOk = (text: string) =>
  new Response(JSON.stringify({ output_text: text }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

const chatOk = (text: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

let fetchMock: ReturnType<typeof vi.fn>;

const newSession = () => createSession(CLIENT, 'Thandi Nkosi', ADVISER);

const storedSession = (sessionId: string) =>
  kvStore.get(`will_chat:${CLIENT}:${sessionId}`) as WillChatSession | undefined;

beforeEach(() => {
  kvStore.clear();
  fetchMock = vi.fn(async () => responsesOk('An ordinary interview question.'));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createSession', () => {
  it('opens an active session carrying a single system message', async () => {
    const session = await newSession();

    expect(session).toMatchObject({
      clientId: CLIENT,
      adviserId: ADVISER,
      clientName: 'Thandi Nkosi',
      status: 'active',
      willText: null,
      outputPack: null,
    });
    expect(session.messages).toHaveLength(1);
    expect(session.messages[0].role).toBe('system');
    expect(storedSession(session.id)).toMatchObject({ id: session.id });
  });

  it('pre-loads the profile, under the names the profile screens store it', async () => {
    seedProfile({
      firstName: 'Thandi',
      middleName: 'Grace',
      lastName: 'Nkosi',
      idNumber: '8501015800085',
      dateOfBirth: '1985-01-01',
      email: 'thandi@example.co.za',
      phoneNumber: '+27 82 000 0000',
      maritalStatus: 'Married',
      residentialAddressLine1: '1 Long Street',
      residentialAddressLine2: '',
      residentialCity: 'Cape Town',
      residentialProvince: 'western_cape',
      residentialPostalCode: '8001',
      familyMembers: [
        { relationship: 'Child', fullName: 'Lwazi Nkosi' },
        { relationship: 'Spouse', fullName: 'Sipho Nkosi' },
      ],
    });

    const session = await newSession();
    const context = session.messages[0].content;

    expect(context).toContain('Full Name: Thandi Grace Nkosi\n');
    expect(context).toContain('SA ID / Passport: 8501015800085');
    expect(context).toContain('Date of Birth: 1985-01-01');
    expect(context).toContain('Phone: +27 82 000 0000');
    expect(context).toContain('Marital Status: Married');
    expect(context).toContain('Spouse Name: Sipho Nkosi');
    expect(context).toContain('Address: 1 Long Street, Cape Town, Western Cape, 8001\n');
    expect(context).toContain('Stage S1');
  });

  it('reads a profile made from an application, and names the client when that holds no name', async () => {
    seedProfile({ personalInformation: { lastName: 'Nkosi', cellphone: '+27 82 222 2222' } });
    const nested = (await newSession()).messages[0].content;
    expect(nested).toContain('Full Name: Nkosi\n');
    expect(nested).toContain('Phone: +27 82 222 2222');

    seedProfile({ email: 'thandi@example.co.za' });
    expect((await newSession()).messages[0].content).toContain('Full Name: Thandi Nkosi\n');
  });

  it('reads the other spellings a profile may have been written under', async () => {
    seedProfile({
      first_name: 'Thandi',
      last_name: 'Nkosi',
      phone: '+27 82 111 1111',
      physicalAddress: '2 Kloof Street, Cape Town',
      spouseName: 'Sipho Nkosi',
    });

    const context = (await newSession()).messages[0].content;

    expect(context).toContain('Full Name: Thandi Nkosi');
    expect(context).toContain('Phone: +27 82 111 1111');
    expect(context).toContain('Address: 2 Kloof Street, Cape Town');
    expect(context).toContain('Spouse Name: Sipho Nkosi');
  });

  it('omits a field the profile does not carry rather than printing an empty label', async () => {
    seedProfile({ firstName: 'Thandi', surname: 'Nkosi' });

    const context = (await newSession()).messages[0].content;

    expect(context).not.toContain('SA ID / Passport:');
    expect(context).not.toContain('Marital Status:');
    expect(context).not.toContain('Address:');
  });

  it('tells the agent to collect everything when there is no profile at all', async () => {
    const context = (await newSession()).messages[0].content;

    expect(context).toContain('Client name: Thandi Nkosi');
    expect(context).toContain('collect all information during interview');
  });

  it('summarises the financial data as a count, not as the data itself', async () => {
    // The interview does not need the figures, and putting them in the prompt
    // would send a client's whole financial position to the model for no reason.
    seedProfile({ firstName: 'Thandi' });
    seedClientKeys({ retirement_total: 1_250_000, life_cover: 3_000_000 });

    const context = (await newSession()).messages[0].content;

    expect(context).toContain('2 financial data points on file');
    expect(context).not.toContain('1250000');
    expect(context).not.toContain('3000000');
  });

  it('omits the financial section when there is nothing on file', async () => {
    seedClientKeys({});

    const context = (await newSession()).messages[0].content;

    expect(context).not.toContain('financial data points on file');
  });
});

describe('session reads and deletes', () => {
  it('returns null for a session that does not exist', async () => {
    await expect(getSession(CLIENT, 'no-such-session')).resolves.toBeNull();
    await expect(getProfileContext(CLIENT, 'no-such-session')).resolves.toBeNull();
  });

  it("does not serve one client another client's session", async () => {
    const session = await newSession();

    await expect(getSession('client-2', session.id)).resolves.toBeNull();
  });

  it('returns the profile context of an existing session', async () => {
    seedProfile({ firstName: 'Thandi', surname: 'Nkosi' });
    const session = await newSession();

    await expect(getProfileContext(CLIENT, session.id)).resolves.toContain('Thandi Nkosi');
  });

  it('gives two sessions opened in the same millisecond distinct ids', async () => {
    // `Date.now()` alone collided here, and because the id IS the KV key the
    // second session silently overwrote the first — losing the whole interview
    // transcript. The clock is frozen so the collision is certain rather than a
    // matter of luck.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const first = await newSession();
      const second = await newSession();

      expect(second.id).not.toBe(first.id);
      expect(storedSession(first.id)).toBeDefined();
      expect(storedSession(second.id)).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a session id the routes can still derive the client id from', async () => {
    // will-chat-routes recovers the owner with `sessionId.replace(/-wc-\d+$/, '')`,
    // so the uniqueness suffix has to stay numeric or every route that takes a
    // session id starts looking in the wrong place.
    const session = await newSession();

    expect(session.id.replace(/-wc-\d+$/, '')).toBe(CLIENT);
  });

  it("lists a client's sessions most recently updated first", async () => {
    const first = await newSession();
    const second = await newSession();
    kvStore.set(`will_chat:${CLIENT}:${first.id}`, {
      ...storedSession(first.id),
      updatedAt: '2026-06-01T00:00:00.000Z',
    });
    kvStore.set(`will_chat:${CLIENT}:${second.id}`, {
      ...storedSession(second.id),
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const sessions = await getClientSessions(CLIENT);

    expect(sessions.map((s) => s.id)).toEqual([first.id, second.id]);
  });

  it('lists nothing for a client with no sessions', async () => {
    await expect(getClientSessions('client-nobody')).resolves.toEqual([]);
  });

  it('deletes a session', async () => {
    const session = await newSession();

    await deleteSession(CLIENT, session.id);

    expect(storedSession(session.id)).toBeUndefined();
  });
});

describe('what goes out to the model', () => {
  const sent = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body as string);

  it('carries the profile and every earlier turn, and asks for none of it to be kept', async () => {
    seedProfile({ firstName: 'Thandi' });
    const session = await newSession();
    await sendAndPersist(CLIENT, session.id, 'Turn one');
    await sendAndPersist(CLIENT, session.id, 'Turn two');

    expect(fetchMock.mock.calls[1][0]).toBe('https://api.openai.com/v1/responses');
    // Nothing is kept at the provider, so there is no earlier answer to point at.
    expect(sent(1)).toEqual({
      model: 'gpt-4o',
      store: false,
      max_output_tokens: expect.any(Number),
      input: [
        { role: 'developer', content: expect.stringContaining('Thandi') },
        { role: 'user', content: 'Turn one' },
        { role: 'assistant', content: 'An ordinary interview question.' },
        { role: 'user', content: 'Turn two' },
      ],
    });
    // A whole will with its register and checklist comes back in one answer.
    expect(sent(1).max_output_tokens).toBeGreaterThanOrEqual(16_000);
  });

  it('holds no identity number, which comes back into the answer', async () => {
    seedProfile({ firstName: 'Thandi', idNumber: '8501015800085' });
    const session = await newSession();
    fetchMock.mockImplementation(async () =>
      responsesOk('I, Thandi ([NW-NUMBER-1]), leave my house to Sipho (nw-number-2).'),
    );

    const typed = 'My husband Sipho, 830202 5009 087, gets the house.';
    const { assistantReply } = await sendAndPersist(CLIENT, session.id, typed);

    const answer = 'I, Thandi (8501015800085), leave my house to Sipho (830202 5009 087).';
    expect(assistantReply).toBe(answer);
    expect(
      storedSession(session.id)!
        .messages.slice(1)
        .map(({ content }) => content),
    ).toEqual([typed, answer]);

    // The earlier turns go out again, with the same mark for the same person.
    await sendAndPersist(CLIENT, session.id, 'And the car.');
    expect(JSON.stringify([sent(0), sent(1)])).not.toMatch(/8501015800085|830202/);
    expect(sent(1).input.map(({ content }: { content: string }) => content)).toEqual([
      expect.stringMatching(/Passport: \[NW-NUMBER-1\][^]*write its mark exactly/),
      'My husband Sipho, [NW-NUMBER-2], gets the house.',
      'I, Thandi ([NW-NUMBER-1]), leave my house to Sipho ([NW-NUMBER-2]).',
      'And the car.',
    ]);
  });

  it.each([
    ['refuses', async () => new Response('model not available', { status: 404 })],
    [
      'drops the connection',
      async () => {
        throw new Error('ECONNRESET');
      },
    ],
  ])('is asked again on the other interface when the first %s', async (_, first) => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/responses') ? first() : chatOk('Fallback answer.'),
    );
    const session = await newSession();

    const { assistantReply } = await sendAndPersist(CLIENT, session.id, 'Hello');

    expect(assistantReply).toBe('Fallback answer.');
    expect(sent(1)).toMatchObject({ store: false, messages: [{ role: 'system' }, {}] });
  });

  it('leaves the transcript alone when neither interface answers', async () => {
    fetchMock.mockImplementation(async () => new Response('down', { status: 503 }));
    const session = await newSession();

    await expect(sendAndPersist(CLIENT, session.id, 'Hello')).rejects.toThrow(/503/);
    expect(storedSession(session.id)).toEqual(session);
  });
});

describe('sendAndPersist', () => {
  it('appends both turns and leaves the session active mid-interview', async () => {
    const session = await newSession();

    const result = await sendAndPersist(CLIENT, session.id, 'My spouse is Sipho.');

    expect(result).toMatchObject({
      assistantReply: 'An ordinary interview question.',
      status: 'active',
      willReady: false,
      outputPack: null,
    });
    const stored = storedSession(session.id)!;
    expect(stored.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant']);
  });

  it('re-stamps updatedAt on each turn while leaving createdAt alone', async () => {
    // The clock is driven explicitly rather than compared against itself.
    // Asserting `updatedAt !== createdAt` on the live clock was flaky: with a
    // mocked fetch, creating and sending can both land in the same millisecond
    // on a fast runner, and the two ISO strings come out identical. Caught by
    // CI on #244 after passing locally.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-08-26T10:00:00.000Z'));
      const session = await newSession();

      vi.setSystemTime(new Date('2026-08-26T10:05:00.000Z'));
      await sendAndPersist(CLIENT, session.id, 'My spouse is Sipho.');

      const stored = storedSession(session.id)!;
      expect(stored.createdAt).toBe('2026-08-26T10:00:00.000Z');
      expect(stored.updatedAt).toBe('2026-08-26T10:05:00.000Z');
      // Both new messages carry the turn's timestamp, not the session's.
      expect(stored.messages.slice(1).map((m) => m.timestamp)).toEqual([
        '2026-08-26T10:05:00.000Z',
        '2026-08-26T10:05:00.000Z',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks the session completed and files the parsed output pack', async () => {
    fetchMock.mockImplementation(async () => responsesOk(COMPLETED_REPLY));
    const session = await newSession();

    const result = await sendAndPersist(CLIENT, session.id, 'Please draft it.');

    expect(result).toMatchObject({ status: 'completed', willReady: true });
    expect(result.outputPack).toMatchObject({
      willDraft: expect.stringContaining('LAST WILL AND TESTAMENT'),
      issueRegister: expect.stringContaining('No alternate executor named.'),
      executionChecklist: expect.stringContaining('Two witnesses required.'),
      confirmationSummary: expect.stringContaining('confirm the residue clause'),
    });
    // The sections must not bleed into each other, or the filed will document
    // would carry the reviewer's notes inside the will text.
    expect(result.outputPack!.willDraft).not.toContain('ISSUE REGISTER');
    expect(storedSession(session.id)).toMatchObject({ status: 'completed' });
  });

  it('refuses a session that does not exist', async () => {
    await expect(sendAndPersist(CLIENT, 'no-such-session', 'Hello')).rejects.toThrow(
      'Session not found: no-such-session',
    );
  });
});

describe('persistExchange — completion detection', () => {
  it('does not treat a will draft alone as finished', async () => {
    // Both halves are required: a draft with no issue register or checklist is
    // an unfinished answer, and filing it would skip the review step.
    const session = await newSession();

    const result = await persistExchange(
      CLIENT,
      session.id,
      'Draft it',
      '# LAST WILL AND TESTAMENT\nI revoke all former wills.',
    );

    expect(result).toMatchObject({ willReady: false, status: 'active', outputPack: null });
  });

  it('accepts a draft accompanied by an issue register', async () => {
    const session = await newSession();

    const result = await persistExchange(
      CLIENT,
      session.id,
      'Draft it',
      '# LAST WILL AND TESTAMENT\nBody.\n## ISSUE REGISTER\nOne concern.',
    );

    expect(result).toMatchObject({ willReady: true, status: 'completed' });
  });

  it('accepts a draft accompanied by an execution checklist', async () => {
    const session = await newSession();

    const result = await persistExchange(
      CLIENT,
      session.id,
      'Draft it',
      '# Last Will and Testament\nBody.\n## Execution Checklist\nTwo witnesses.',
    );

    expect(result).toMatchObject({ willReady: true, status: 'completed' });
  });

  it('recognises the ampersand and lower-case spellings of the headings', async () => {
    const session = await newSession();

    const result = await persistExchange(
      CLIENT,
      session.id,
      'Draft it',
      '# LAST WILL & TESTAMENT\nBody.\n## Issue & Risk Register\nOne concern.',
    );

    expect(result).toMatchObject({ willReady: true });
  });

  it('treats the whole reply as the will when no section headings are found', async () => {
    const session = await newSession();

    const result = await persistExchange(
      CLIENT,
      session.id,
      'Draft it',
      'LAST WILL AND TESTAMENT — EXECUTION CHECKLIST follows in a later message.',
    );

    expect(result.willReady).toBe(true);
    expect(result.outputPack?.issueRegister).toBe('');
  });

  it('refuses a session that does not exist', async () => {
    await expect(persistExchange(CLIENT, 'no-such-session', 'a', 'b')).rejects.toThrow(
      'Session not found: no-such-session',
    );
  });
});

describe('saveCompletedWill', () => {
  const completeSession = async () => {
    const session = await newSession();
    await persistExchange(CLIENT, session.id, 'Draft it', COMPLETED_REPLY);
    return session;
  };

  it('files the will as a draft record carrying every section', async () => {
    const session = await completeSession();

    const { willId } = await saveCompletedWill(CLIENT, session.id, ADVISER);

    // Shape, not an exact string: the id carries a random suffix so two wills
    // that settle on the same version cannot overwrite each other.
    expect(willId).toMatch(new RegExp(`^${CLIENT}-last_will-v1-[0-9a-f]{8}$`));
    const record = kvStore.get(`will:${CLIENT}:last_will:${willId}`) as Record<string, unknown>;
    expect(record).toMatchObject({
      id: willId,
      clientId: CLIENT,
      clientName: 'Thandi Nkosi',
      type: 'last_will',
      version: 1,
      // Draft, never final: an AI-produced will has to be reviewed and executed
      // by a person before it means anything.
      status: 'draft',
      createdBy: ADVISER,
      finalizedAt: null,
      finalizedBy: null,
    });
    expect(record.data).toMatchObject({
      aiGenerated: true,
      chatSessionId: session.id,
      willText: expect.stringContaining('LAST WILL AND TESTAMENT'),
      issueRegister: expect.stringContaining('No alternate executor named.'),
      executionChecklist: expect.stringContaining('Two witnesses required.'),
    });
  });

  it('numbers each new will after the ones already on file', async () => {
    kvStore.set(`will:${CLIENT}:last_will:${CLIENT}-last_will-v1`, { version: 1 });
    kvStore.set(`will:${CLIENT}:last_will:${CLIENT}-last_will-v2`, { version: 2 });
    const session = await completeSession();

    const { willId } = await saveCompletedWill(CLIENT, session.id, ADVISER);

    expect(willId).toMatch(new RegExp(`^${CLIENT}-last_will-v3-[0-9a-f]{8}$`));
  });

  it('refuses a session that never produced a will', async () => {
    // The gate that stops an unfinished interview being filed as a legal
    // document.
    const session = await newSession();

    await expect(saveCompletedWill(CLIENT, session.id, ADVISER)).rejects.toThrow(
      'Session not found or will not yet completed',
    );
  });

  it('refuses a session that does not exist', async () => {
    await expect(saveCompletedWill(CLIENT, 'no-such-session', ADVISER)).rejects.toThrow(
      'Session not found or will not yet completed',
    );
  });
});
