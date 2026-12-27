// @vitest-environment node
/** The `Idempotency-Key` middleware in front of real Hono handlers. */
import { expect, it, vi } from 'vitest';
import { Hono } from 'hono';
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
