// @vitest-environment node
/** The `Idempotency-Key` middleware in front of real Hono handlers. */
import { afterEach, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import { requireIdempotency } from '../idempotency.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const handled: unknown[] = [];
const app = new Hono<{ Variables: { userId?: string } }>();
// As `requireAdmin` does, ahead of the middleware on every staff route.
app.use(async (c, next) => {
  c.set('userId', c.req.header('X-User'));
  await next();
});
app.use(requireIdempotency());
// Reads the file as the e-sign "Add document" route does.
app.post('/documents', async (c) => {
  const { file } = await c.req.parseBody();
  handled.push(new Uint8Array(await (file as File).arrayBuffer()));
  return c.json({});
});
app.post('/send', async (c) => c.json({ count: handled.push(await c.req.json()) }));
let refusal: 400 | 403 | 409 | 500 | null = null;
app.post('/refuse', (c) => (refusal ? c.json({ error: 'Not now' }, refusal) : c.json({ ok: 1 })));
app.post('/mine', (c) => c.json({ for: c.get('userId') }));
app.post('/long', (c) => c.text('x'.repeat(300_000), handled.push('long') ? 200 : 500));
app.post('/strict', requireIdempotency({ required: true }), (c) => c.json({ ok: 1 }));

const post = (path: string, body: BodyInit, user = 'admin-1') =>
  app.request(path, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': 'key-00001', 'X-User': user },
  });

it('hands an uploaded file on exactly as it was sent', async () => {
  // Every byte value, as the compressed parts of a PDF have.
  const pdf = Uint8Array.from({ length: 256 }, (_, i) => i);
  const body = new FormData();
  body.append('file', new File([pdf], 'extra.pdf'));

  expect((await post('/documents', body)).status).toBe(200);
  expect(handled.pop()).toEqual(pdf);
});

it('answers a repeat with the first answer, without doing the work again', async () => {
  const first = await (await post('/send', '{"to":1}')).json();
  expect(first).toEqual({ count: 1 });
  expect(await (await post('/send', '{"to":1}')).json()).toEqual(first);
  expect((await post('/send', '{"to":2}')).status).toBe(409);
  expect(handled).toEqual([{ to: 1 }]);
});

it.each([400, 403, 409, 500] as const)(
  'tries again after a %i, once the cause is gone',
  async (status) => {
    refusal = status;
    expect((await post('/refuse', '{}', `admin-${status}`)).status).toBe(status);
    refusal = null;
    expect((await post('/refuse', '{}', `admin-${status}`)).status).toBe(200);
  },
);

it('gives each person their own answer, even with the same key', async () => {
  expect(await (await post('/mine', '{}', 'admin-1')).json()).toEqual({ for: 'admin-1' });
  expect(await (await post('/mine', '{}', 'admin-2')).json()).toEqual({ for: 'admin-2' });
});

afterEach(() => vi.useRealTimers());

it('does the work once for a double click', async () => {
  handled.length = 0;
  // Each looks the key up before the other has claimed it.
  const slowRead = async (key: string) => {
    const found = kvStore.get(key) ?? null;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return found;
  };
  vi.mocked(kv.get).mockImplementationOnce(slowRead).mockImplementationOnce(slowRead);
  const answers = await Promise.all([1, 2].map(() => post('/send', '{"click":1}', 'admin-3')));
  expect(handled).toEqual([{ click: 1 }]);
  expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
  const refused = answers.find((res) => res.status === 409)!;
  expect(refused.headers.get('Retry-After')).toBe('5');
  expect(await refused.json()).toMatchObject({ code: 'idempotency_in_progress' });
});

it.each([
  ['the answer cannot be kept', '/send', kv.set, '{"kept":0}'],
  ['the claim on the key cannot be released', '/long', kv.del, '{}'],
] as const)('still answers with what was done when %s', async (_why, path, step, body) => {
  handled.length = 0;
  vi.mocked(step).mockRejectedValue(new Error('store offline'));
  try {
    expect((await post(path, body, 'admin-4')).status).toBe(200);
    expect(handled).toHaveLength(1);
  } finally {
    vi.mocked(step).mockReset();
    vi.mocked(kv.set).mockImplementation(async (key, value) => void kvStore.set(key, value));
    vi.mocked(kv.del).mockImplementation(async (key) => void kvStore.delete(key));
  }
});

it('takes over from a request that never finished, and forgets an answer after a day', async () => {
  handled.length = 0;
  const later = (ms: number) => vi.useFakeTimers({ now: Date.now() + ms, toFake: ['Date'] });
  await post('/send', '{"run":1}', 'admin-crash');
  const [key] = [...kvStore.keys()].filter((k) => k.includes('admin-crash'));
  kvStore.set(key, { startedAt: Date.now(), expiresAt: Date.now() + 60_000 });
  expect((await post('/send', '{"run":1}', 'admin-crash')).status).toBe(409);
  later(61_000);
  expect((await post('/send', '{"run":1}', 'admin-crash')).status).toBe(200);
  later(25 * 60 * 60 * 1000);
  expect((await post('/send', '{"run":2}', 'admin-crash')).status).toBe(200);
  expect(handled).toEqual([{ run: 1 }, { run: 1 }, { run: 2 }]);
});

it('refuses a key it cannot use, and a missing one where it is needed', async () => {
  const send = (path: string, headers: Record<string, string>) =>
    app.request(path, { method: 'POST', body: '{}', headers });
  expect((await send('/send', { 'Idempotency-Key': 'short' })).status).toBe(400);
  expect((await send('/strict', {})).status).toBe(400);
  expect((await send('/send', {})).status).toBe(200);
});
