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
const app = new Hono();
app.use(requireIdempotency());
// Reads the file as the e-sign "Add document" route does.
app.post('/documents', async (c) => {
  const { file } = await c.req.parseBody();
  handled.push(new Uint8Array(await (file as File).arrayBuffer()));
  return c.json({});
});
app.post('/send', async (c) => c.json({ count: handled.push(await c.req.json()) }));

const post = (path: string, body: BodyInit) =>
  app.request(path, { method: 'POST', body, headers: { 'Idempotency-Key': 'key-00001' } });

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
