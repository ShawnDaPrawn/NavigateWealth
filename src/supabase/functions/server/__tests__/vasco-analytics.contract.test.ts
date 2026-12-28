// @vitest-environment node
/**
 * Ask Vasco as a visitor and an admin meet it over HTTP: chatting, asking for a
 * callback, and the numbers on the dashboard card. The AI service, the search
 * index, the emails and the store are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import { installResponsesApi, textRound } from './helpers/responses-api.ts';

const outside = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
  return {
    notifyFirm: vi.fn(),
    acknowledge: vi.fn(),
    file: vi.fn(),
    rebuild: vi.fn(),
    clear: vi.fn(),
  };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => ({
  requireAdmin: (await import('./helpers/contract-harness.ts')).makeRoleGate(['admin'], 'ADMIN'),
}));
vi.mock('../email-service.ts', () => ({
  sendContactFormAdminNotification: outside.notifyFirm,
  sendContactFormAcknowledgment: outside.acknowledge,
}));
vi.mock('../submissions-service.ts', () => ({ submissionsService: { create: outside.file } }));
vi.mock('../submission-tasks.ts', () => ({ makeOwnTask: vi.fn(async () => undefined) }));
vi.mock('../vasco-rag-service.ts', () => ({
  retrieveContext: vi.fn(async () => []),
  rebuildIndexStep: outside.rebuild,
  getIndexStatus: vi.fn(async () => ({ articles: 12 })),
  clearArticleIndex: outside.clear,
}));

import * as kv from '../kv_store.tsx';
import vasco from '../vasco-routes.ts';

type Json = Record<string, unknown>;
const send = (method: string, path: string, body?: unknown, as?: string) =>
  request(vasco, path, { method, body, ...(as ? { as } : { auth: false }) });
const asAdmin = async (path: string) =>
  (await (await send('GET', path, undefined, 'admin')).json()) as Json;
const ask = (content: string) =>
  send('POST', '/chat', { messages: [{ role: 'user', content }], visitorId: 'visitor-a' });
const callback = {
  sessionId: 'visitor-chat-1',
  name: 'Sam Example',
  email: 'sam@example.com',
  phone: '000 000 0000',
  topic: 'Retirement planning',
  conversationSummary: 'Wants to know about annuities.',
};
const rating = { sessionId: 'visitor-chat-1', messageContent: 'An answer', rating: 'positive' };
const callbacks = () => [...kvStore.keys()].filter((key) => key.startsWith('vasco:handoff:'));

let openAi: ReturnType<typeof installResponsesApi>;
beforeEach(() => {
  vi.clearAllMocks();
  openAi = installResponsesApi();
  outside.notifyFirm.mockResolvedValue(true);
  outside.acknowledge.mockResolvedValue(true);
  outside.file.mockResolvedValue({ id: 'submission-1' });
  kvStore.clear();
  kvStore.set('platform:feature_flags:vasco_public', { enabled: true });
});
afterEach(() => vi.useRealTimers());

describe('the numbers on the dashboard card', () => {
  /** 00:30 on 2 December in South Africa, still 1 December in UTC. */
  const justAfterMidnight = () =>
    vi.useFakeTimers({ now: Date.parse('2026-12-01T22:30:00Z'), toFake: ['Date'] });

  it('counts a chat just after midnight on the new South African day', async () => {
    justAfterMidnight();
    openAi.queue(textRound('Yes.'));
    expect((await ask('How does a pension fund work?')).status).toBe(200);
    await vi.waitFor(async () =>
      expect(await asAdmin('/analytics')).toMatchObject({ totalMessages: 1 }),
    );
    const days = (await asAdmin('/analytics')).last7Days as Json[];
    expect(days.map((day) => day.date)).toEqual([
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
    expect(days.at(-1)).toMatchObject({ messages: 1, sessions: 1 });
  });

  it('counts a callback request and ratings on a day nobody has chatted yet', async () => {
    expect((await send('POST', '/handoff', callback)).status).toBe(200);
    expect((await send('POST', '/feedback', rating)).status).toBe(200);
    expect((await send('POST', '/feedback', { ...rating, rating: 'negative' })).status).toBe(200);
    expect(await asAdmin('/analytics')).toMatchObject({
      totalMessages: 0,
      totalHandoffs: 1,
      totalFeedbackPositive: 1,
      totalFeedbackNegative: 1,
    });
  });

  it('adds to what the day already holds, and counts one visitor once', async () => {
    for (const question of ['How does a pension fund work?', 'What is a living annuity?']) {
      openAi.queue(textRound('It depends.'));
      expect((await ask(question)).status).toBe(200);
      const messages = question.includes('pension') ? 1 : 2;
      await vi.waitFor(async () =>
        expect(await asAdmin('/analytics')).toMatchObject({ totalMessages: messages }),
      );
    }
    await send('POST', '/handoff', callback);
    expect(await asAdmin('/analytics')).toMatchObject({
      totalMessages: 2,
      totalSessions: 1,
      totalHandoffs: 1,
    });
  });

  it('lists estate planning for a question about a will, not for one that says "will"', async () => {
    const topicsAfter = async (question: string) => {
      kvStore.delete('vasco:analytics:topics');
      openAi.queue(textRound('It depends.'));
      await ask(question);
      let topics: string[] = [];
      await vi.waitFor(async () => {
        topics = ((await asAdmin('/analytics')).topTopics as Json[]).map((t) => String(t.topic));
        expect(topics).not.toEqual([]);
      });
      return topics;
    };
    expect(await topicsAfter('Will my pension be taxed?')).not.toContain('Estate Planning');
    expect(await topicsAfter('How do I change my will?')).toEqual(['Estate Planning']);
  });

  it('counts a question Vasco was not allowed to answer', async () => {
    const res = await ask('Write me a poem about football');
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'topic_blocked', rateLimited: false });
    await vi.waitFor(async () =>
      expect(await asAdmin('/analytics')).toMatchObject({ totalTopicBlocked: 1, totalMessages: 0 }),
    );
  });

  it('never costs a visitor their answer when it cannot be counted', async () => {
    openAi.queue(textRound('It depends.'));
    vi.mocked(kv.get).mockImplementation(async (key: string) => {
      if (key.startsWith('vasco:analytics:')) throw new Error('store offline');
      return kvStore.get(key) ?? null;
    });
    try {
      expect(await (await ask('How does a pension fund work?')).json()).toMatchObject({
        reply: 'It depends.',
      });
      expect((await send('POST', '/handoff', callback)).status).toBe(200);
      expect(callbacks()).toHaveLength(1);
    } finally {
      vi.mocked(kv.get).mockImplementation(async (key: string) => kvStore.get(key) ?? null);
    }
  });
});

describe('asking an adviser to call back', () => {
  it('is filed, told to the firm and acknowledged to the visitor', async () => {
    expect(await (await send('POST', '/handoff', callback)).json()).toMatchObject({
      success: true,
      handoffId: expect.any(String),
    });
    expect(outside.file).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        sourceChannel: 'ask_vasco',
        submitterName: 'Sam Example',
        submitterEmail: 'sam@example.com',
      }),
    );
    const details = expect.objectContaining({ firstName: 'Sam', lastName: 'Example' });
    expect(outside.notifyFirm).toHaveBeenCalledExactlyOnceWith(details, expect.any(String));
    expect(outside.acknowledge).toHaveBeenCalledExactlyOnceWith(details);
  });

  it('is kept for the adviser when filing it and both emails fail', async () => {
    outside.file.mockRejectedValue(new Error('offline'));
    outside.notifyFirm.mockResolvedValue(false);
    outside.acknowledge.mockRejectedValue(new Error('offline'));
    expect((await send('POST', '/handoff', callback)).status).toBe(200);
    expect(await asAdmin('/handoffs')).toMatchObject({
      total: 1,
      handoffs: [{ name: 'Sam Example', status: 'new' }],
    });
  });

  it.each([
    ['a name', { name: ' ' }],
    ['a topic', { topic: undefined }],
    ['an email address', { email: undefined }],
    ['a real email address', { email: 'sam at example' }],
  ])('needs %s', async (_what, change) => {
    expect((await send('POST', '/handoff', { ...callback, ...change })).status).toBe(400);
    expect(callbacks()).toEqual([]);
    expect(outside.notifyFirm).not.toHaveBeenCalled();
  });

  it('stops one address from filling the firm’s inbox', async () => {
    const statuses = [];
    for (let n = 0; n < 6; n++) statuses.push((await send('POST', '/handoff', callback)).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    expect(outside.notifyFirm).toHaveBeenCalledTimes(5);
  });

  it('can be worked through by an admin, newest first', async () => {
    kvStore.set('vasco:handoff:old', { id: 'old', status: 'closed', createdAt: '2026-01-01' });
    kvStore.set('vasco:handoff:new', { id: 'new', status: 'new', createdAt: '2026-02-01' });
    const ids = async (path: string) =>
      ((await asAdmin(path)).handoffs as Json[]).map((handoff) => handoff.id);
    expect(await ids('/handoffs')).toEqual(['new', 'old']);
    expect(await ids('/handoffs?status=closed')).toEqual(['old']);

    const mark = (id: string, status: unknown) =>
      send('PUT', `/handoffs/${id}`, { status }, 'admin');
    expect((await mark('new', 'lost')).status).toBe(400);
    expect((await mark('missing', 'contacted')).status).toBe(404);
    expect((await mark('new', 'contacted')).status).toBe(200);
    expect(await ids('/handoffs?status=new')).toEqual([]);
    expect(await ids('/handoffs?status=contacted')).toEqual(['new']);
  });
});

describe('who may do what', () => {
  it.each([
    ['GET', '/handoffs'],
    ['PUT', '/handoffs/new'],
    ['GET', '/feedback'],
    ['GET', '/analytics'],
    ['GET', '/config'],
    ['PUT', '/config'],
    ['GET', '/index'],
    ['POST', '/index'],
    ['DELETE', '/index'],
  ])('keeps %s %s to admins', async (method, path) => {
    const body = method === 'PUT' ? { enabled: false, status: 'closed' } : undefined;
    expect((await send(method, path, body)).status).toBe(401);
    expect((await send(method, path, body, 'client')).status).toBe(403);
    expect(outside.rebuild).not.toHaveBeenCalled();
    expect(outside.clear).not.toHaveBeenCalled();
    expect(await (await send('GET', '/status')).json()).toEqual({ enabled: true });
  });

  it('lets an admin switch Vasco off and on for the website', async () => {
    const set = (enabled: unknown) => send('PUT', '/config', { enabled }, 'admin');
    expect((await set('yes')).status).toBe(400);
    expect((await set(false)).status).toBe(200);
    for (const path of ['/chat', '/chat/stream']) {
      const res = await send('POST', path, { messages: [{ role: 'user', content: 'Hello' }] });
      expect(res.status).toBe(503);
      expect(((await res.json()) as Json).error).toContain('temporarily unavailable');
    }
    expect(openAi.bodies()).toEqual([]);
    await set(true);
    expect(await asAdmin('/config')).toMatchObject({ config: { enabled: true } });
  });

  it('lets an admin rebuild the search index a step at a time', async () => {
    outside.rebuild.mockResolvedValue({ done: false, remaining: 3, reembedded: 1 });
    const res = await send('POST', '/index', { skip: ['article-1', 7] }, 'admin');
    expect(await res.json()).toMatchObject({ success: true, done: false, remaining: 3 });
    expect(outside.rebuild).toHaveBeenCalledWith({ skip: ['article-1'] });
    expect(await asAdmin('/index')).toEqual({ success: true, articles: 12 });
    expect((await send('DELETE', '/index', undefined, 'admin')).status).toBe(200);
    expect(outside.clear).toHaveBeenCalledOnce();
  });
});

it('gives a visitor their saved chat back until they clear it', async () => {
  const path = '/session/visitor-chat-1';
  const messages = [{ role: 'user', content: 'Hello', timestamp: '2026-12-01T08:00:00.000Z' }];
  await send('POST', '/session', { sessionId: 'visitor-chat-1', messages });
  expect(await (await send('GET', path)).json()).toMatchObject({ found: true, messages });
  expect((await send('DELETE', path)).status).toBe(200);
  expect(await (await send('GET', path)).json()).toEqual({
    success: true,
    found: false,
    messages: [],
  });
});

it('shows an admin the latest ratings, as many as they ask for', async () => {
  for (const [id, day] of [
    ['first', '01'],
    ['last', '03'],
    ['middle', '02'],
  ]) {
    kvStore.set(`vasco:feedback:${id}`, { id, createdAt: `2026-02-${day}T08:00:00.000Z` });
  }
  expect(await asAdmin('/feedback?limit=2')).toMatchObject({
    total: 2,
    feedback: [{ id: 'last' }, { id: 'middle' }],
  });
});
