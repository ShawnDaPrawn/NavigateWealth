// @vitest-environment node
/**
 * What an anonymous visitor may store through the website's Ask Vasco. These
 * routes take no sign-in, so the size and the number of saves are the only
 * things between a script and a full database.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';

vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: () => 'test' } };
});
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../vasco-service.ts', async () => {
  const kv = await import('../kv_store.tsx');
  return {
    saveSession: (id: string, chat: unknown) => kv.set(`vasco:session:${id}`, chat),
    loadSession: (id: string) => kv.get(`vasco:session:${id}`),
  };
});
vi.mock('../vasco-guardrails.ts', () => ({}));
vi.mock('../vasco-rag-service.ts', () => ({}));
vi.mock('../submissions-service.ts', () => ({ submissionsService: {} }));
vi.mock('../auth-mw.ts', () => ({ requireAdmin: vi.fn() }));

import vasco from '../vasco-routes.ts';

const turn = (content = 'How much life cover do I need?', role = 'user') => ({
  role,
  content,
  timestamp: '2026-12-01T08:00:00.000Z',
});
const post = async (path: string, body: unknown, ip = '203.0.113.7') =>
  (
    await vasco.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
      body: JSON.stringify(body),
    })
  ).status;
const saved = (prefix: string) => [...kvStore.keys()].filter((key) => key.startsWith(prefix));

beforeEach(() => kvStore.clear());

describe('saving a website chat', () => {
  it('keeps an ordinary chat, with what each answer was based on', async () => {
    const messages = [
      turn(),
      {
        ...turn('It depends on…', 'assistant'),
        citations: [{ title: 'Cover', slug: 'cover', url: '/cover' }],
      },
    ];
    expect(await post('/session', { sessionId: 'visitor-chat-1', messages })).toBe(200);
    expect(await (await vasco.request('/session/visitor-chat-1')).json()).toMatchObject({
      found: true,
      messages,
    });
  });

  it.each([
    ['a message far longer than Vasco writes', { messages: [turn('x'.repeat(50_000))] }],
    ['more messages than a chat can have', { messages: Array.from({ length: 500 }, () => turn()) }],
    ['something that is not a chat', { messages: { anything: 'x'.repeat(100) } }],
    ['a message from nobody we know', { messages: [turn('Hi', 'system')] }],
    ['an id as long as a book', { sessionId: 'x'.repeat(5_000), messages: [turn()] }],
  ])('refuses %s', async (_name, change) => {
    expect(await post('/session', { sessionId: 'visitor-chat-1', ...change })).toBe(400);
    expect(saved('vasco:session:')).toEqual([]);
  });

  it('stops one address saving without end, and nobody else', async () => {
    const save = (n: number, ip?: string) =>
      post('/session', { sessionId: `visitor-chat-${n}`, messages: [turn()] }, ip);
    for (let n = 0; n < 60; n++) expect(await save(n)).toBe(200);
    expect(await save(60)).toBe(429);
    expect(saved('vasco:session:')).toHaveLength(60);
    expect(await save(61, '203.0.113.8')).toBe(200);
  });
});

describe('rating an answer', () => {
  const rating = { sessionId: 'visitor-chat-1', messageContent: 'An answer', rating: 'positive' };

  it('takes a rating, and stops one address sending them without end', async () => {
    for (let n = 0; n < 60; n++) expect(await post('/feedback', rating)).toBe(200);
    expect(await post('/feedback', rating)).toBe(429);
    expect(saved('vasco:feedback:')).toHaveLength(60);
  });

  it('refuses what is not one', async () => {
    const wrong = [
      { rating: 'five stars' },
      { messageContent: { a: 1 } },
      { sessionId: 'x'.repeat(5_000) },
    ];
    for (const change of wrong) {
      expect(await post('/feedback', { ...rating, ...change })).toBe(400);
    }
    expect(saved('vasco:feedback:')).toEqual([]);
  });
});
