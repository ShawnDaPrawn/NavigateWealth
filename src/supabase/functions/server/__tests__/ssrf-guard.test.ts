import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertPublicHttpUrl,
  assertPublicHttpsUrl,
  fetchPublic,
  isPublicHttpUrl,
  readText,
  readUpTo,
} from '../ssrf-guard.ts';

describe('server-side URL guard', () => {
  it.each([
    'http://127.0.0.1/admin',
    'http://10.0.0.1/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://192.0.0.192/latest/',
    'http://198.18.0.1/',
    'http://2852039166/latest/meta-data',
    'http://[::1]/',
    'http://[fd00::1]/',
    'http://[fe90::1]/',
    'http://[ff02::1]/',
    'http://[::ffff:8.8.8.8]/',
    'http://[64:ff9b::169.254.169.254]/',
    'http://[2002:7f00:1::]/',
    'http://[2001:0:7f00:1::]/',
    'http://[2001::1]/',
    'http://localhost:8000/',
    'http://localhost./',
    'http://api.localhost/',
    'http://kong:8000/',
    'http://metadata.google.internal/',
    'http://printer.local/',
    'file:///etc/passwd',
    'not an address',
  ])('rejects non-public target %s', (url) => {
    expect(() => assertPublicHttpUrl(url)).toThrow();
    expect(isPublicHttpUrl(url)).toBe(false);
  });

  // The first letters of a private IPv6 address are no reason to refuse a name.
  it.each([
    'https://fda.gov/news',
    'https://fcbarcelona.com/',
    'https://fe80.example.com/',
    'http://8.8.8.8/',
    'http://192.0.78.9/',
    'http://198.20.0.1/',
    'http://[2606:4700:4700::1111]/',
    'http://[2001:4860:4860::8888]/',
    'http://[64:ff9b::8.8.8.8]/',
  ])('accepts %s', (url) => {
    expect(isPublicHttpUrl(url)).toBe(true);
  });

  it('accepts a public HTTPS URL and rejects HTTP for webhooks', () => {
    expect(assertPublicHttpsUrl('https://hooks.example.com/events').hostname).toBe(
      'hooks.example.com',
    );
    expect(() => assertPublicHttpsUrl('http://hooks.example.com/events')).toThrow('Only https');
  });
});

const ask = vi.fn<typeof fetch>();
const lookUp = vi.fn<(name: string, type: string) => Promise<string[]>>();
const asked = () => ask.mock.calls.map(([url]) => url);
const to = (location: string) => new Response(null, { status: 302, headers: { location } });

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    ask.mockReset().mockImplementation(async () => new Response('found')),
  );
  vi.stubGlobal('Deno', { resolveDns: lookUp.mockReset().mockResolvedValue(['203.0.113.8']) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('asking for an address that somebody else named', () => {
  it('asks once, and lets no redirect go by unseen', async () => {
    const headers = { Accept: 'image/png' };
    const answer = await fetchPublic('https://site.example.com/a', { method: 'HEAD', headers });
    expect(await answer.text()).toBe('found');
    expect(ask).toHaveBeenCalledExactlyOnceWith('https://site.example.com/a', {
      method: 'HEAD',
      headers,
      redirect: 'manual',
      signal: expect.any(AbortSignal),
    });
  });

  it('follows a redirect to another public address, also one without a host', async () => {
    ask.mockResolvedValueOnce(to('https://www.example.com/b')).mockResolvedValueOnce(to('/c?d=1'));
    expect(await (await fetchPublic('http://example.com/a')).text()).toBe('found');
    expect(asked()).toEqual([
      'http://example.com/a',
      'https://www.example.com/b',
      'https://www.example.com/c?d=1',
    ]);
  });

  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'http://localhost:54321/functions/v1/',
    'file:///etc/passwd',
  ])('does not ask for %s, whether it is given or redirected to', async (inner) => {
    await expect(fetchPublic(inner)).rejects.toThrow();
    expect(ask).not.toHaveBeenCalled();

    ask.mockResolvedValueOnce(to(inner));
    await expect(fetchPublic('https://open.example.com/')).rejects.toThrow();
    expect(asked()).toEqual(['https://open.example.com/']);
  });

  it('gives up on an address that keeps redirecting', async () => {
    ask.mockImplementation(async () => to('/again'));
    await expect(fetchPublic('https://loop.example.com/')).rejects.toThrow(/too many times/);
    expect(ask).toHaveBeenCalledTimes(6);
  });

  it.each([
    ['A', '10.0.0.9'],
    ['AAAA', 'fd12::9'],
  ])('refuses a name whose %s record is the inner address %s', async (type, address) => {
    lookUp.mockImplementation(async (_name, asked) =>
      asked === type ? [address] : Promise.reject(new Error('no record')),
    );
    await expect(fetchPublic('https://rebind.example.com/')).rejects.toThrow(/private or reserved/);
    expect(ask).not.toHaveBeenCalled();
  });

  it('goes ahead where the runtime cannot look a name up, or takes too long over it', async () => {
    lookUp.mockRejectedValue(new Error('not allowed here'));
    expect((await fetchPublic('https://site.example.com/')).status).toBe(200);
    lookUp.mockImplementation(() => {
      throw new Error('not there');
    });
    expect((await fetchPublic('https://site.example.com/')).status).toBe(200);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    lookUp.mockReturnValue(new Promise(() => undefined));
    const slow = fetchPublic('https://site.example.com/');
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await slow).status).toBe(200);

    vi.stubGlobal('Deno', {});
    expect((await fetchPublic('https://site.example.com/')).status).toBe(200);
  });
});

describe('reading an answer up to a size', () => {
  /** An answer in pieces, whose reader is told of every piece that is asked for. */
  const inPieces = (pieces: number[][], headers?: Record<string, string>) => {
    const given = vi.fn();
    const dropped = vi.fn();
    const left = [...pieces];
    const body = new ReadableStream<Uint8Array>(
      {
        pull(stream) {
          given();
          const piece = left.shift();
          if (piece) stream.enqueue(new Uint8Array(piece));
          else stream.close();
        },
        cancel: dropped,
      },
      { highWaterMark: 0 },
    );
    return { response: new Response(body, { headers }), given, dropped };
  };

  it('puts the pieces together, up to the very limit', async () => {
    const { response } = inPieces([[1, 2], [], [3]]);
    expect(await readUpTo(response, 3)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await readUpTo(new Response(null), 3)).toEqual(new Uint8Array());
  });

  it('stops at the first piece too many, whatever length was given', async () => {
    const { response, given, dropped } = inPieces([[1, 2], [3, 4], [5]], { 'content-length': '3' });
    await expect(readUpTo(response, 3)).rejects.toThrow('larger than the limit');
    expect(given).toHaveBeenCalledTimes(2);
    expect(dropped).toHaveBeenCalledOnce();
  });

  it('does not start on an answer that says it is too long, and uses the words of its caller', async () => {
    const { response, given, dropped } = inPieces([[1]], { 'content-length': '12' });
    await expect(readUpTo(response, 3, () => new Error('That page is too long'))).rejects.toThrow(
      'That page is too long',
    );
    expect(given).not.toHaveBeenCalled();
    expect(dropped).toHaveBeenCalledOnce();
  });

  it('reads a page as text, up to five megabytes', async () => {
    expect(await readText(new Response('R 1 000 – “rand”'))).toBe('R 1 000 – “rand”');
    const long = new Response('x', { headers: { 'content-length': String(5 * 1024 * 1024 + 1) } });
    await expect(readText(long)).rejects.toThrow('larger than the limit');
  });
});
