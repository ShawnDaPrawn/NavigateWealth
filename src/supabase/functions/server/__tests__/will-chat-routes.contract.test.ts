import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import { resetFnaHarness, seedFnaUser } from './helpers/fna-routes-harness.ts';
import app from '../will-chat-routes.ts';
import { createSession, getSession } from '../will-chat-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeFnaSupabaseMock(),
);
vi.mock('../auth-mw.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAuthMwMockForFna(),
);
vi.mock('../fna-intake-adviser-resolver.ts', async () =>
  (await import('./helpers/fna-routes-harness.ts')).makeAdviserResolverMock(),
);
const charge = vi.hoisted(() => vi.fn());
vi.mock('../ai-usage-limit.ts', () => ({ chargeAiUsage: charge }));

const clientId = '11111111-2222-4333-8444-555555555555';
const identity = { clientId, clientName: 'Kim' };
const env = vi.fn(() => 'test');
beforeEach(() => {
  kvStore.clear();
  resetFnaHarness();
  charge.mockReset();
  vi.stubGlobal('Deno', { env: { get: env } });
  vi.stubGlobal('fetch', vi.fn());
  seedFnaUser('admin', { id: 'admin', role: 'admin' });
  seedFnaUser('other', { id: 'other', role: 'client' });
});
afterEach(() => vi.unstubAllGlobals());

async function call(path: string, status: number, body?: object, token = 'admin') {
  const res = await app.request(path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  expect(res.status, JSON.stringify(json)).toBe(status);
  return json.data;
}

it.each(['/create-session', '/chatkit-session'])(
  'validates and binds %s to the authorised client',
  async (path) => {
    await call(path, 400, { clientId });
    await call(path, 403, identity, 'other');
    const { sessionId } = await call(path, 200, identity);
    expect(await getSession(clientId, sessionId)).toMatchObject(identity);
    expect(fetch).not.toHaveBeenCalled();
  },
);

it('shows only visible exchanges and no private prompt in the summary', async () => {
  const session = await createSession(clientId, 'Kim', 'admin');
  const path = '/sessions/' + session.id;
  await call(path + '/persist', 400, { userMessage: null });
  await call(path + '/persist', 400, { userMessage: 'Hello', assistantReply: 7 });
  const result = await call(path + '/persist', 200, {
    userMessage: 'Hello',
    assistantReply: 'Who is your executor?',
  });
  expect(result.willReady).toBe(false);
  const history = await call(path, 200);
  expect(history.messages).toMatchObject([
    { role: 'user', content: 'Hello' },
    { role: 'assistant', content: 'Who is your executor?' },
  ]);
  const list = await call('/sessions/client/' + clientId, 200);
  expect(list).toMatchObject([{ id: session.id, messageCount: 2, willReady: false }]);
  expect(list[0]).not.toHaveProperty('messages');
  await call(path, 403, undefined, 'other');
  await call('/sessions/client/' + clientId, 403, undefined, 'other');
  await call('/sessions/' + clientId + '-wc-1', 404);
});

it('stops before model delivery when a message is invalid or usage is limited', async () => {
  const session = await createSession(clientId, 'Kim', 'admin');
  const send = '/sessions/' + session.id + '/send';
  await call(send, 400, { message: 4 });
  await call(send, 400, { message: '' });
  charge.mockResolvedValueOnce(Response.json({ error: 'Limit reached' }, { status: 429 }));
  await call(send, 429, { message: 'Hello' });
  expect(fetch).not.toHaveBeenCalled();
  expect(await getSession(clientId, session.id)).toEqual(session);
});
