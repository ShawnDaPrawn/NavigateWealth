/**
 * Source maps: who may download one, which URLs this server will fetch, and
 * what a mapped stack looks like.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/quality-issue-sourcemaps.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SOURCE_MAP_GRANT_HEADER,
  __resetSourceMapsForTests,
  loadSourceMap,
  mintSourceMapGrant,
  sourceMapUrlFor,
  symbolicateStack,
  verifySourceMapGrant,
} from '../quality-issue-sourcemaps.ts';
import fixture from '../../../../shared/quality/__tests__/fixtures/sourceMapLookup.fixture.json';

const SITE = 'https://www.navigatewealth.co';
const CHUNK = `${SITE}/assets/NotesModule-BBgzBe3P.js`;
const MAP_PATH = '/assets/NotesModule-BBgzBe3P.js.map';
const { code, map } = (fixture as unknown as { minified: { code: string; map: object } }).minified;

function setEnv(env: Record<string, string>): void {
  (globalThis as unknown as { Deno?: unknown }).Deno = { env: { get: (key: string) => env[key] } };
}

/** A fetch that serves the fixture map for our chunk and records what it was asked. */
function mapServer(respond?: (url: string) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (respond) return respond(url);
    return url === `${CHUNK}.map`
      ? new Response(JSON.stringify(map), { status: 200 })
      : new Response('Not found', { status: 404 });
  });
  return { fetchImpl, calls };
}

const column = (text: string) => code.indexOf(text) + 1;

beforeEach(() => {
  setEnv({ SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-for-tests' });
  __resetSourceMapsForTests();
});

afterEach(() => {
  delete (globalThis as { Deno?: unknown }).Deno;
  vi.useRealTimers();
});

describe('grants', () => {
  it('verifies a grant it minted, for that path, for a minute', async () => {
    const now = 1_800_000_000_000;
    const grant = await mintSourceMapGrant(MAP_PATH, now);
    expect(grant).toMatch(/^\d{13}\.[A-Za-z0-9_-]{43}$/);
    expect(await verifySourceMapGrant(grant, MAP_PATH, now)).toBe(true);
    expect(await verifySourceMapGrant(grant, MAP_PATH, now + 59_000)).toBe(true);
    expect(await verifySourceMapGrant(grant, MAP_PATH, now + 61_000)).toBe(false);
  });

  it('refuses a grant for a different map', async () => {
    const grant = await mintSourceMapGrant(MAP_PATH);
    expect(await verifySourceMapGrant(grant, '/assets/index-abc123.js.map')).toBe(false);
  });

  it('refuses a grant whose expiry was pushed out', async () => {
    const now = 1_800_000_000_000;
    const grant = (await mintSourceMapGrant(MAP_PATH, now)) as string;
    const [, signature] = grant.split('.');
    expect(await verifySourceMapGrant(`${now + 30_000}.${signature}`, MAP_PATH, now)).toBe(false);
    // Even a correctly signed grant may not claim more than a minute.
    const far = (await mintSourceMapGrant(MAP_PATH, now + 3_600_000)) as string;
    expect(await verifySourceMapGrant(far, MAP_PATH, now)).toBe(false);
  });

  it('refuses a grant signed with another key', async () => {
    const grant = await mintSourceMapGrant(MAP_PATH);
    setEnv({ SUPABASE_SERVICE_ROLE_KEY: 'a-different-key' });
    __resetSourceMapsForTests();
    expect(await verifySourceMapGrant(grant, MAP_PATH)).toBe(false);
  });

  it('refuses anything that is not a grant', async () => {
    for (const grant of [undefined, null, 7, '', 'abc', '1800000000000.', `${Date.now()}.!!!`]) {
      expect(await verifySourceMapGrant(grant, MAP_PATH)).toBe(false);
    }
    const grant = await mintSourceMapGrant(MAP_PATH);
    expect(await verifySourceMapGrant(grant, undefined)).toBe(false);
    expect(await verifySourceMapGrant(`${grant}.extra`, MAP_PATH)).toBe(false);
  });

  it('only ever names a chunk map under /assets', async () => {
    for (const path of [
      '/assets/../secrets.js.map',
      '/assets/nested/a.js.map',
      '/assets/a.css.map',
      '/design-system-library/assets/a.js.map',
      '/assets/a.js',
    ]) {
      expect(await mintSourceMapGrant(path)).toBeNull();
      expect(await verifySourceMapGrant('1800000000000.aaaaaaaaaaaaaaaaaaaaaaaa', path)).toBe(
        false,
      );
    }
  });

  it('mints and verifies nothing without the function environment', async () => {
    const grant = await mintSourceMapGrant(MAP_PATH);
    setEnv({});
    __resetSourceMapsForTests();
    expect(await mintSourceMapGrant(MAP_PATH)).toBeNull();
    expect(await verifySourceMapGrant(grant, MAP_PATH)).toBe(false);
  });
});

describe('which URLs become a request', () => {
  it('accepts a chunk of this site, with or without www', () => {
    expect(sourceMapUrlFor(CHUNK)).toEqual({ url: `${CHUNK}.map`, path: MAP_PATH });
    expect(sourceMapUrlFor('https://navigatewealth.co/assets/index--g6o4yft.js')?.url).toBe(
      'https://navigatewealth.co/assets/index--g6o4yft.js.map',
    );
  });

  it('follows SITE_URL when the site moves', () => {
    setEnv({ SUPABASE_SERVICE_ROLE_KEY: 'k', SITE_URL: 'https://app.example.com/' });
    expect(sourceMapUrlFor('https://app.example.com/assets/a.js')).not.toBeNull();
    expect(sourceMapUrlFor(CHUNK)).toBeNull();
  });

  it.each([
    'https://evil.example/assets/a.js',
    'https://www.navigatewealth.co.evil.example/assets/a.js',
    'https://www.navigatewealth.co@evil.example/assets/a.js',
    'https://user:pass@www.navigatewealth.co/assets/a.js',
    'http://www.navigatewealth.co/assets/a.js',
    'https://www.navigatewealth.co:8443/assets/a.js',
    'https://www.navigatewealth.co/assets/../admin/a.js',
    'https://www.navigatewealth.co/assets/nested/a.js',
    'https://www.navigatewealth.co/assets/a.js?x=1',
    'https://www.navigatewealth.co/assets/a.js#frag',
    'https://www.navigatewealth.co/assets/a.mjs',
    'https://www.navigatewealth.co/api/a.js',
    'https://169.254.169.254/assets/a.js',
    'file:///etc/passwd',
    'chrome-extension://abcdef/content.js',
    'not a url',
  ])('never fetches %s', async (url) => {
    expect(sourceMapUrlFor(url)).toBeNull();
    const { fetchImpl } = mapServer();
    expect(await loadSourceMap(url, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('loadSourceMap', () => {
  it('asks for the map with a grant the verifier accepts, and follows no redirect', async () => {
    const { fetchImpl, calls } = mapServer();
    expect(await loadSourceMap(CHUNK, fetchImpl)).not.toBeNull();

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${CHUNK}.map`);
    expect(calls[0].init?.redirect).toBe('error');
    const grant = (calls[0].init?.headers as Record<string, string>)[SOURCE_MAP_GRANT_HEADER];
    expect(await verifySourceMapGrant(grant, MAP_PATH)).toBe(true);
  });

  it('downloads a map once', async () => {
    const { fetchImpl } = mapServer();
    await loadSourceMap(CHUNK, fetchImpl);
    await loadSourceMap(CHUNK, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('remembers a missing map for five minutes, then looks again', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const { fetchImpl } = mapServer(() => new Response('Not found', { status: 404 }));
    expect(await loadSourceMap(CHUNK, fetchImpl)).toBeNull();
    expect(await loadSourceMap(CHUNK, fetchImpl)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    vi.setSystemTime(1_800_000_000_000 + 6 * 60_000);
    await loadSourceMap(CHUNK, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('refuses a map that is too large, is not JSON, or is not a map', async () => {
    const big = mapServer(
      () => new Response('{}', { status: 200, headers: { 'content-length': '900000000' } }),
    );
    expect(await loadSourceMap(CHUNK, big.fetchImpl)).toBeNull();

    __resetSourceMapsForTests();
    const html = mapServer(() => new Response('<!doctype html>', { status: 200 }));
    expect(await loadSourceMap(CHUNK, html.fetchImpl)).toBeNull();

    __resetSourceMapsForTests();
    const other = mapServer(() => new Response('{"hello":"world"}', { status: 200 }));
    expect(await loadSourceMap(CHUNK, other.fetchImpl)).toBeNull();
  });

  it('never throws when the request does', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('connection reset');
    });
    await expect(loadSourceMap(CHUNK, fetchImpl)).resolves.toBeNull();
  });

  it('stops downloading after twenty maps in a minute', async () => {
    const { fetchImpl } = mapServer(() => new Response('Not found', { status: 404 }));
    for (let index = 0; index < 30; index += 1) {
      await loadSourceMap(`${SITE}/assets/chunk-${index}.js`, fetchImpl);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(20);
  });

  it('downloads nothing without the function environment', async () => {
    setEnv({});
    __resetSourceMapsForTests();
    const { fetchImpl } = mapServer();
    expect(await loadSourceMap(CHUNK, fetchImpl)).toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('symbolicateStack', () => {
  const stack = () =>
    [
      'Error: A note needs a title',
      `    at o (${CHUNK}:1:${column('throw')})`,
      `    at i (${CHUNK}:1:${column('n(r)')})`,
      '    at Xe (https://www.navigatewealth.co/assets/vendor-react-C1.js:2:77)',
      '    at chrome-extension://abcdef/content.js:1:5',
    ].join('\n');

  it('names the source file and line of each frame it can map', async () => {
    const { fetchImpl } = mapServer();
    const readable = await symbolicateStack(stack(), fetchImpl);

    expect(readable?.frames).toHaveLength(4);
    expect(readable?.frames[0]).toMatchObject({
      file: 'src/notes/saveNote.ts',
      line: 3,
      inApp: true,
      mapped: true,
    });
    expect(readable?.frames[1]).toMatchObject({ file: 'src/notes/saveNote.ts', line: 15 });
    // A chunk whose map is gone, and a script that is not ours, stay as printed.
    expect(readable?.frames[2]).toMatchObject({
      function: 'Xe',
      file: 'https://www.navigatewealth.co/assets/vendor-react-C1.js',
      mapped: false,
      inApp: false,
    });
    expect(readable?.frames[3]).toMatchObject({ mapped: false, inApp: false });
    expect(readable?.culprit).toMatch(/^src\/notes\/saveNote\.ts:3/);
  });

  it('gives a frame the name its caller used, not the minified one', async () => {
    const { fetchImpl } = mapServer();
    const readable = await symbolicateStack(stack(), fetchImpl);
    // Frame 1 is at the call `normalise(item)`, so frame 0 is `normalise`.
    expect(readable?.frames[0].function).toBe('normalise');
    expect(readable?.frames[0].function).not.toBe('o');
  });

  it('only asks for the maps of our own chunks', async () => {
    const { fetchImpl, calls } = mapServer();
    await symbolicateStack(stack(), fetchImpl);
    expect(calls.map((call) => call.url).sort()).toEqual([
      `${CHUNK}.map`,
      'https://www.navigatewealth.co/assets/vendor-react-C1.js.map',
    ]);
  });

  it('keeps the raw stack when nothing could be mapped', async () => {
    const gone = mapServer(() => new Response('Not found', { status: 404 }));
    expect(await symbolicateStack(stack(), gone.fetchImpl)).toBeNull();
    const { fetchImpl } = mapServer();
    expect(await symbolicateStack(undefined, fetchImpl)).toBeNull();
    expect(await symbolicateStack('Error: no frames here', fetchImpl)).toBeNull();
    expect(
      await symbolicateStack('    at f (https://evil.example/assets/a.js:1:1)', fetchImpl),
    ).toBeNull();
  });

  it('looks at no more than four chunks for one stack', async () => {
    const { fetchImpl } = mapServer(() => new Response('Not found', { status: 404 }));
    const many = Array.from(
      { length: 9 },
      (_, index) => `    at f (${SITE}/assets/chunk-${index}.js:1:10)`,
    ).join('\n');
    await symbolicateStack(many, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });
});
