// @vitest-environment node
/**
 * What a route is handed when a request reaches it through `lazy`.
 *
 * In a file of its own because jsdom's `Request` drops a body that is passed on
 * (see the note in `lazy-router.test.ts`); Node's keeps it, as Deno's does.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { lazy } from '../lazy-router.ts';

const ADDRESS = '/make-server-91ed8379/bodies';
const JSON_TYPE = { 'content-type': 'application/json' };

/** What the route was given, as it reads it. */
const given = vi.fn();
const app = new Hono();
const child = new Hono();
child.all('/json', async (c) => {
  given(c.req.method, await c.req.json(), c.req.header('authorization'));
  return c.json({ ok: true });
});
child.post('/text', async (c) => {
  given(await c.req.text());
  return c.json({ ok: true });
});
child.all('/bytes', async (c) => {
  given(new Uint8Array(await c.req.arrayBuffer()));
  return c.json({ ok: true });
});
child.post('/form', async (c) => {
  const { title, file } = await c.req.parseBody();
  given(title, await (file as File).text());
  return c.json({ ok: true });
});
child.get('/read', (c) => c.json({ ok: true }));
lazy(app, '/bodies', () => Promise.resolve({ default: child }));

const send = (path: string, init: RequestInit) =>
  app.fetch(new Request(`http://x${ADDRESS}${path}`, init));

beforeEach(() => {
  given.mockClear();
});

describe('the body of a request', () => {
  it.each([
    ['an object', '{"a":1}', { a: 1 }],
    ['a list', '[1,2]', [1, 2]],
    ['words with accents', '{"name":"Zoë 🙂"}', { name: 'Zoë 🙂' }],
  ])('reaches the route as it was sent: %s', async (_what, body, read) => {
    const headers = { ...JSON_TYPE, authorization: 'Bearer t' };

    expect((await send('/json', { method: 'PUT', headers, body })).status).toBe(200);
    expect(given).toHaveBeenCalledWith('PUT', read, 'Bearer t');
  });

  // A signature counts for the very same letters, spaces and line ends included.
  it('is not tidied up on the way', async () => {
    const body = ' { "a": 1 }\r\n';

    expect((await send('/text', { method: 'POST', headers: JSON_TYPE, body })).status).toBe(200);
    expect(given).toHaveBeenCalledWith(body);
  });

  it.each([
    ['POST', JSON_TYPE],
    ['DELETE', JSON_TYPE],
    ['POST', undefined],
  ])('counts as an empty form when there is none (%s, %o)', async (method, headers) => {
    expect((await send('/json', { method, headers })).status).toBe(200);
    expect(given).toHaveBeenCalledWith(method, {}, undefined);
  });

  it.each(['not json', '{"a":', 'null', '5', '"words"', 'true', 'a=1&b=2'])(
    'is refused when no route could read it: %s',
    async (body) => {
      for (const type of ['application/json', 'application/json; charset=utf-8', 'text/plain']) {
        const response = await send('/json', {
          method: 'POST',
          headers: { 'content-type': type },
          body,
        });

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: 'The request could not be read. Please try again.',
          code: 'UNREADABLE_BODY',
        });
      }
      expect(given).not.toHaveBeenCalled();
    },
  );

  it('is refused when it breaks off on the way', async () => {
    const broken = new ReadableStream({
      start: (stream) => stream.error(new Error('The connection was closed')),
    });
    const init = { method: 'POST', headers: JSON_TYPE, body: broken, duplex: 'half' };

    expect((await send('/json', init as RequestInit)).status).toBe(400);
  });

  it('is left alone when it is an upload or a posted form', async () => {
    const bytes = new Uint8Array([0, 255, 128, 37]);
    await send('/bytes', {
      method: 'POST',
      headers: { 'content-type': 'application/pdf' },
      body: bytes,
    });
    expect(given).toHaveBeenLastCalledWith(bytes);

    const form = new FormData();
    form.set('title', 'A title');
    form.set('file', new File(['not json'], 'a.txt'));
    await send('/form', { method: 'POST', body: form });
    expect(given).toHaveBeenLastCalledWith('A title', 'not json');

    await send('/bytes', { method: 'POST', body: new URLSearchParams({ a: '1' }) });
    expect(given).toHaveBeenLastCalledWith(new TextEncoder().encode('a=1'));
  });

  it('is not asked of a request that only reads', async () => {
    expect((await send('/read', { headers: JSON_TYPE })).status).toBe(200);
  });
});
