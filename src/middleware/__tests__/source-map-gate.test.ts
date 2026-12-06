import { describe, expect, it, vi } from 'vitest';
import middleware, { config } from '../../../middleware';
import { SOURCE_MAP_GRANT_HEADER, guardSourceMap, isSourceMapPath } from '../source-map-gate';

const MAP = 'https://www.navigatewealth.co/assets/ClientsModule-BBgzBe3P.js.map';
const PATH = '/assets/ClientsModule-BBgzBe3P.js.map';

function request(headers: Record<string, string> = {}, method = 'GET', url = MAP): Request {
  return new Request(url, { method, headers });
}

/** The Edge Function's answer to "is this grant yours?". */
function verifier(status: number) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    return new Response(null, { status });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

function runsOn(pathname: string): boolean {
  return config.matcher.some((pattern) => new RegExp(`^${pattern}$`).test(pathname));
}

describe('which requests reach the gate', () => {
  it('runs on every source map, wherever the build put it', () => {
    expect(runsOn(PATH)).toBe(true);
    expect(runsOn('/assets/index--g6o4yft.js.map')).toBe(true);
    expect(runsOn('/assets/index-abc.css.map')).toBe(true);
    expect(runsOn('/design-system-library/assets/showcase-abc.js.map')).toBe(true);
    expect(runsOn('/pdf.worker.min.mjs.map')).toBe(true);
    expect(isSourceMapPath('/assets/A.JS.MAP')).toBe(true);
  });

  it('still leaves the chunks themselves alone', () => {
    expect(runsOn('/assets/ClientsModule-BBgzBe3P.js')).toBe(false);
    expect(runsOn('/assets/index-abc.css')).toBe(false);
    expect(isSourceMapPath('/assets/ClientsModule-BBgzBe3P.js')).toBe(false);
    expect(isSourceMapPath('/sitemap.xml')).toBe(false);
    expect(isSourceMapPath('/site-map')).toBe(false);
  });
});

describe('guardSourceMap', () => {
  it('answers 404 without a grant, and asks nobody', async () => {
    const verify = verifier(204);
    const response = await guardSourceMap(request(), PATH, verify);
    expect(response?.status).toBe(404);
    expect(response?.headers.get('cache-control')).toBe('no-store');
    expect(verify).not.toHaveBeenCalled();
  });

  it('lets the request through only when the Edge Function says the grant is real', async () => {
    const verify = verifier(204);
    const response = await guardSourceMap(
      request({ [SOURCE_MAP_GRANT_HEADER]: '1800000000000.signature' }),
      PATH,
      verify,
    );
    expect(response).toBeUndefined();

    const [url, init] = verify.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/quality-issues\/sourcemap-grant\/verify$/);
    expect(init.method).toBe('POST');
    // The path asked about is the one requested, not one the caller names.
    expect(JSON.parse(String(init.body))).toEqual({
      grant: '1800000000000.signature',
      path: PATH,
    });
  });

  it.each([403, 401, 404, 429, 500, 502, 200, 302])(
    'answers 404 when the Edge Function answers %i',
    async (status) => {
      const response = await guardSourceMap(
        request({ [SOURCE_MAP_GRANT_HEADER]: 'made-up' }),
        PATH,
        verifier(status),
      );
      expect(response?.status).toBe(404);
    },
  );

  it('answers 404 when the Edge Function cannot be reached', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const response = await guardSourceMap(
      request({ [SOURCE_MAP_GRANT_HEADER]: '1800000000000.signature' }),
      PATH,
      down,
    );
    expect(response?.status).toBe(404);
  });

  it('answers 404 for any method but GET, and for an absurd grant', async () => {
    const verify = verifier(204);
    const head = await guardSourceMap(
      request({ [SOURCE_MAP_GRANT_HEADER]: '1800000000000.signature' }, 'HEAD'),
      PATH,
      verify,
    );
    const post = await guardSourceMap(
      request({ [SOURCE_MAP_GRANT_HEADER]: '1800000000000.signature' }, 'POST'),
      PATH,
      verify,
    );
    const long = await guardSourceMap(
      request({ [SOURCE_MAP_GRANT_HEADER]: 'x'.repeat(500) }),
      PATH,
      verify,
    );
    expect([head?.status, post?.status, long?.status]).toEqual([404, 404, 404]);
    expect(verify).not.toHaveBeenCalled();
  });
});

describe('the middleware itself', () => {
  it('refuses a source map before anything else looks at the request', async () => {
    const response = await middleware(request());
    expect(response?.status).toBe(404);
    expect(await response?.text()).toBe('Not found');
  });

  it('refuses a source map under the component library too', async () => {
    const response = await middleware(
      request({}, 'GET', 'https://www.navigatewealth.co/design-system-library/assets/a.js.map'),
    );
    expect(response?.status).toBe(404);
  });

  it('refuses a POST to a source map instead of passing it on', async () => {
    const response = await middleware(request({}, 'POST'));
    expect(response?.status).toBe(404);
  });
});
