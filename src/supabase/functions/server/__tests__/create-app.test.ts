/**
 * create-app.ts — entry-point factory (roadmap §5.4 / finding A18)
 * ===============================================================
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * Everything asserted here sits on the request path of EVERY deployed request
 * — the CORS allow-list, the request-id middleware, the root error handler and
 * the three health probes — and until `createApp()` was extracted, none of it
 * could be reached from a test: importing `index.tsx` ran `Deno.serve(...)` at
 * module scope.
 *
 * The boot-failure tests are the point of the change rather than a bonus. A
 * mount registrar that throws used to log to stderr and continue, leaving a
 * function that answered `/health` and `/health/ready` with 200 while missing a
 * third of its routes — and `scripts/ops/post-deploy-smoke.mjs` would have called
 * that deploy green. Readiness now fails, so the existing smoke gate turns a
 * partial boot into a red deploy job.
 *
 * Run: npx vitest run src/supabase/functions/server/__tests__/create-app.test.ts
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Hono } from 'hono';

const PREFIX = '/make-server-91ed8379';

// ── Deno runtime shim ───────────────────────────────────────────────────────
// `env` is a mutable map so each test can boot an app with a different
// NW_ALLOWED_ORIGINS (the value is read once per `createApp()` call).
const denoEnv = new Map<string, string>();

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: (key: string) => denoEnv.get(key) } });
});

// ── In-memory KV, with a failure switch for the readiness test ──────────────
const kvState = vi.hoisted(() => ({ failing: false }));

// ── Request context, with a failure switch ─────────────────────────────────
// Real by default (the id must genuinely cross the async boundary); one test
// forces it to reject, which is the only path where the middleware's
// post-`next()` header stamp does not run.
const contextState = vi.hoisted(() => ({ failing: false }));

vi.mock('../request-context.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../request-context.ts')>();
  return {
    ...actual,
    runWithRequestContext: async <T>(ctx: { requestId: string }, fn: () => Promise<T>) => {
      if (contextState.failing) throw new Error('async context unavailable');
      return actual.runWithRequestContext(ctx, fn);
    },
  };
});

vi.mock('../kv_store.tsx', () => ({
  get: vi.fn(async () => {
    if (kvState.failing) throw new Error('kv unreachable');
    return null;
  }),
}));

// ── Quiet the logger and the telemetry sink used by the real errorHandler ───
vi.mock('../stderr-logger.ts', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() },
  createModuleLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    success: vi.fn(),
    debug: vi.fn(),
  }),
}));

vi.mock('../quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => {}),
  recordRuntimeServerIssue: vi.fn(async () => {}),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
  RUNTIME_SERVER_ISSUES_KEY: 'quality_issues:runtime_server',
}));

const { scheduleRuntimeServerIssue } = await import('../quality-issues-runtime-server.ts');

const { createApp, DEFAULT_MOUNTS, SERVER_VERSION, SERVER_PREFIX } =
  await import('../create-app.ts');

/** A registrar that mounts one route, so "the healthy ones still register" is observable. */
const healthyMount = (name: string, path: string) => ({
  name,
  register: (app: Hono) => {
    app.get(`${PREFIX}${path}`, (c) => c.json({ from: name }));
  },
});

/** A registrar that throws the way a bad module import would at boot. */
const brokenMount = (name: string) => ({
  name,
  register: () => {
    throw new Error(`module load failed: ${name}`);
  },
});

const get = (app: Hono, path: string, init?: RequestInit) =>
  app.fetch(new Request(`http://edge.test${path}`, init));

beforeEach(() => {
  kvState.failing = false;
  contextState.failing = false;
  denoEnv.clear();
  vi.clearAllMocks();
});

describe('createApp: shape of the factory', () => {
  it('starts no server and can be called more than once', () => {
    // The whole point of A18: building the app is a pure function of its
    // options. If this ever needs a Deno.serve stub, the extraction regressed.
    const first = createApp({ mounts: [] });
    const second = createApp({ mounts: [] });
    expect(first).not.toBe(second);
  });

  it('defaults to the three production route families, in registration order', () => {
    // Order is significant — mount-core registers /admin/onboarding before
    // /admin, and the families themselves must not be reordered either.
    expect(DEFAULT_MOUNTS.map((m) => m.name)).toEqual(['core', 'fna', 'modules']);
    expect(DEFAULT_MOUNTS.every((m) => typeof m.register === 'function')).toBe(true);
  });

  it('exports the prefix the deployed function is served under', () => {
    expect(SERVER_PREFIX).toBe(PREFIX);
  });
});

describe('createApp: health probes', () => {
  it('answers the root probe without a bearer token', async () => {
    const res = await get(createApp({ mounts: [] }), PREFIX);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      status: 'ok',
      version: SERVER_VERSION,
    });
  });

  it('answers liveness without touching downstream services', async () => {
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      status: 'healthy',
      version: SERVER_VERSION,
    });
  });

  it('reports ready when KV round-trips and every family mounted', async () => {
    const res = await get(
      createApp({ mounts: [healthyMount('core', '/x')] }),
      `${PREFIX}/health/ready`,
    );
    expect(res.status).toBe(200);
    const kv = await import('../kv_store.tsx');
    expect(kv.get).toHaveBeenCalledWith('__readiness_probe__');
    // The exact shape the post-deploy smoke asserts on (scripts/ops/post-deploy-smoke.mjs).
    await expect(res.json()).resolves.toMatchObject({
      status: 'ready',
      checks: { kv: 'ok', mounts: 'ok' },
    });
  });

  it('reports unready with a 503 when the KV store is unreachable', async () => {
    kvState.failing = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health/ready`);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({
      status: 'unready',
      checks: { kv: 'fail', mounts: 'ok' },
    });
    // Which check failed is public. Why it failed is for the log.
    expect(JSON.stringify(body)).not.toContain('kv unreachable');
    expect(log).toHaveBeenCalledWith(expect.any(String), 'kv unreachable');
    log.mockRestore();
  });
});

describe('createApp: a failed mount is not silently swallowed (A18)', () => {
  it('keeps serving the families that did register', async () => {
    const app = createApp({
      mounts: [healthyMount('core', '/core-route'), brokenMount('modules')],
    });

    const res = await get(app, `${PREFIX}/core-route`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ from: 'core' });
  });

  it('still answers liveness — the isolate is up, just not fit to serve', async () => {
    const app = createApp({ mounts: [brokenMount('core')] });
    const res = await get(app, `${PREFIX}/health`);
    expect(res.status).toBe(200);
  });

  it('fails readiness and names the registrars that threw', async () => {
    const app = createApp({
      mounts: [healthyMount('core', '/ok'), brokenMount('fna'), brokenMount('modules')],
    });

    const res = await get(app, `${PREFIX}/health/ready`);

    expect(res.status).toBe(503);
    const body = (await res.json()) as {
      status: string;
      checks: Record<string, string>;
      failedMounts: string[];
    };
    expect(body.status).toBe('unready');
    expect(body.checks).toMatchObject({ kv: 'ok', mounts: 'fail' });
    expect(body.failedMounts).toEqual(['fna', 'modules']);
  });

  it('never leaks the caught error message to this unauthenticated probe', async () => {
    const app = createApp({ mounts: [brokenMount('core')] });
    const body = await (await get(app, `${PREFIX}/health/ready`)).text();
    expect(body).toContain('core');
    expect(body).not.toContain('module load failed');
  });

  it('scopes boot failures to the app that had them', async () => {
    // bootFailures is per-app closure state, not module state: a broken boot in
    // one isolate's app must not make an unrelated app report itself unready.
    createApp({ mounts: [brokenMount('core')] });
    const healthy = createApp({ mounts: [healthyMount('core', '/ok')] });

    const res = await get(healthy, `${PREFIX}/health/ready`);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ checks: { mounts: 'ok' } });
  });
});

describe('createApp: request id (Guidelines §22)', () => {
  it('echoes a well-formed incoming id and stamps it on the response', async () => {
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { 'x-request-id': 'abc123def456' },
    });

    expect(res.headers.get('x-request-id')).toBe('abc123def456');
    await expect(res.json()).resolves.toMatchObject({ requestId: 'abc123def456' });
  });

  it('generates an id when none is supplied', async () => {
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`);
    const id = res.headers.get('x-request-id');
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    await expect(res.json()).resolves.toMatchObject({ requestId: id });
  });

  it.each([
    ['too short', 'short'],
    ['a newline injection', 'ok-id\nINJECTED: log line'],
    ['a path traversal attempt', '../../etc/passwd'],
  ])('replaces %s rather than echoing it into every log line', async (_label, hostile) => {
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { 'x-request-id': encodeURI(hostile) },
    });

    const id = res.headers.get('x-request-id');
    expect(id).not.toBe(hostile);
    expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
});

describe('createApp: root error handler (Stage B / B1)', () => {
  it('turns a throw in a route this app dispatches into a structured JSON 500', async () => {
    const app = createApp({
      mounts: [
        {
          name: 'boom',
          register: (a: Hono) => {
            a.get(`${PREFIX}/boom`, () => {
              throw new Error('unanticipated failure');
            });
          },
        },
      ],
    });

    const res = await get(app, `${PREFIX}/boom`, { headers: { 'x-request-id': 'reqid-boom-1' } });

    expect(res.status).toBe(500);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
    // No stack/detail disclosure: error.middleware fails closed unless
    // DENO_ENV === 'development', which the shim above leaves unset.
    expect(body).not.toHaveProperty('stack');
    expect(body).not.toHaveProperty('details');
  });

  it('keeps the correlation id on the error response', async () => {
    const app = createApp({
      mounts: [
        {
          name: 'boom',
          register: (a: Hono) => {
            a.get(`${PREFIX}/boom-id`, () => {
              throw new Error('unanticipated failure');
            });
          },
        },
      ],
    });

    const res = await get(app, `${PREFIX}/boom-id`, {
      headers: { 'x-request-id': 'reqid-boom-2' },
    });

    expect(res.headers.get('x-request-id')).toBe('reqid-boom-2');
  });

  it('still stamps the id when the middleware chain itself throws', async () => {
    // This is the case onError's own stamp exists for. On a ROUTE throw Hono
    // resolves the enclosing `await next()`, so the middleware's post-next
    // stamp runs and onError's is a harmless repeat. When the chain throws
    // before that line is reached — here, `runWithRequestContext` rejecting —
    // onError is the only thing left that can attach the id, and a 500 with no
    // correlation id is a 500 nobody can trace.
    contextState.failing = true;

    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { 'x-request-id': 'reqid-ctx-fail' },
    });

    expect(res.status).toBe(500);
    expect(res.headers.get('x-request-id')).toBe('reqid-ctx-fail');
  });

  it('carries the id in the header, not in the shared handler’s body', async () => {
    // Pinning an asymmetry rather than endorsing it. The shared handler's body
    // has no `requestId` — the id travels in the header and the telemetry
    // record — whereas the fallback body below DOES carry one. Worth knowing
    // before anyone writes a client that reads the id out of the body: it
    // would work only on the rarer of the two paths.
    const app = createApp({
      mounts: [
        {
          name: 'boom',
          register: (a: Hono) => {
            a.get(`${PREFIX}/boom-body`, () => {
              throw new Error('unanticipated failure');
            });
          },
        },
      ],
    });

    const res = await get(app, `${PREFIX}/boom-body`, {
      headers: { 'x-request-id': 'reqid-boom-3' },
    });

    const body = (await res.json()) as Record<string, unknown>;
    expect(res.headers.get('x-request-id')).toBe('reqid-boom-3');
    expect(body.requestId).toBeUndefined();
    expect(body).toMatchObject({ code: 'INTERNAL_ERROR', endpoint: `${PREFIX}/boom-body` });
  });

  it('falls back to a plain JSON 500 when the shared handler itself fails', async () => {
    // The last line of defence, and the one hardest to reach: `onError`
    // dynamically imports error.middleware, so if THAT import fails the safety
    // net is the thing that broke. Without the fallback, Deno.serve emits an
    // opaque 500 with no code and no correlation id — on exactly the requests
    // an operator most needs to trace. Simulated by making the import reject,
    // which needs a fresh module registry, hence the re-import.
    vi.resetModules();
    vi.doMock('../error.middleware.ts', () => {
      throw new Error('error.middleware failed to load');
    });
    try {
      const { createApp: freshCreateApp } = await import('../create-app.ts');
      const app = freshCreateApp({
        mounts: [
          {
            name: 'boom',
            register: (a: Hono) => {
              a.get(`${PREFIX}/boom-fallback`, () => {
                throw new Error('unanticipated failure');
              });
            },
          },
        ],
      });

      const res = await get(app, `${PREFIX}/boom-fallback`, {
        headers: { 'x-request-id': 'reqid-fallback' },
      });

      expect(res.status).toBe(500);
      expect(res.headers.get('x-request-id')).toBe('reqid-fallback');
      // The fallback body is the one that DOES carry the id (see above), and it
      // must still be structured JSON rather than Hono's bare text 500.
      expect(await res.json()).toMatchObject({
        message: 'An unexpected error occurred',
        code: 'INTERNAL_ERROR',
        requestId: 'reqid-fallback',
      });
    } finally {
      vi.doUnmock('../error.middleware.ts');
      vi.resetModules();
    }
  });
});

describe('createApp: CORS allow-list (Guidelines §12.4)', () => {
  it('reflects an allow-listed origin', async () => {
    denoEnv.set('NW_ALLOWED_ORIGINS', 'https://www.navigatewealth.co, https://navigatewealth.co');
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { Origin: 'https://navigatewealth.co' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('https://navigatewealth.co');
  });

  it('refuses an origin outside the allow-list', async () => {
    denoEnv.set('NW_ALLOWED_ORIGINS', 'https://www.navigatewealth.co');
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { Origin: 'https://evil.example' },
    });
    expect(res.headers.get('access-control-allow-origin')).not.toBe('https://evil.example');
  });

  it('falls back to reflecting any origin when the env var is unset, and warns', async () => {
    // Deliberate fail-OPEN (see the incident note in create-app.ts). Pinned so
    // nobody "fixes" it into a production outage without reading the reasoning.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { Origin: 'https://anything.example' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('https://anything.example');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('NW_ALLOWED_ORIGINS'));
    warn.mockRestore();
  });

  it('treats a separators-only allow-list as a misconfiguration, not a lock-down', async () => {
    // This is the decision the previous version of this test was waiting for.
    //
    // `" , ,"` used to parse to an empty allow-list and deny EVERY origin,
    // silently, while `""` fell through to permissive reflection — two inputs
    // that mean the same thing ("nothing usable here") behaving as opposites,
    // one of them taking the site down with no signal. It is a typo every
    // time; nobody spells "allow nothing" that way.
    //
    // It now takes the same path as unset: reflect, and say so loudly. The
    // message goes to console.error rather than console.warn precisely because
    // this input, unlike a genuinely unset variable, means someone TRIED to
    // configure an allow-list and it is not in effect.
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    denoEnv.set('NW_ALLOWED_ORIGINS', ' , ,');
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { Origin: 'https://anything.example' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('https://anything.example');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('NW_ALLOWED_ORIGINS'));
    error.mockRestore();
  });

  it('treats an empty-string allow-list as unset (permissive), same as the case above', async () => {
    denoEnv.set('NW_ALLOWED_ORIGINS', '');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { Origin: 'https://anything.example' },
    });
    expect(res.headers.get('access-control-allow-origin')).toBe('https://anything.example');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  // ── Preflight allow-list ─────────────────────────────────────────────────
  // A header the browser is not told it may send is a BLOCKED request, not an
  // ignored header. So every header the SPA sends has to appear here, and this
  // list is asserted rather than eyeballed — dropping one entry breaks every
  // call the SPA makes, from a two-word diff.
  describe('preflight allows the headers the SPA sends', () => {
    const preflight = (origin = 'https://navigatewealth.co') => {
      denoEnv.set('NW_ALLOWED_ORIGINS', origin);
      return createApp({ mounts: [] }).request(`${PREFIX}/health`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'authorization, x-region',
        },
      });
    };

    it.each([
      'Content-Type',
      'Authorization',
      'x-client-info',
      'apikey',
      'x-request-id',
      'X-OpenClaw-Secret',
      'Idempotency-Key',
      'x-region',
    ])('allows %s', async (header) => {
      const res = await preflight();
      const allowed = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
      expect(allowed).toContain(header.toLowerCase());
    });

    it('allows x-region so a region-pinned request survives its preflight', async () => {
      // `x-region` is read by the Supabase gateway to choose which region runs
      // the function; this app never looks at it. It is allowed here BEFORE
      // anything sends it, on purpose: the SPA and the Edge Function deploy
      // through different pipelines from one merge, so a client that sent it
      // first would fail every preflight until the function caught up.
      const res = await preflight();
      expect(res.status).toBeLessThan(300);
      expect((res.headers.get('access-control-allow-headers') ?? '').toLowerCase()).toContain(
        'x-region',
      );
    });

    it('allows every header that a page of the app sets itself', async () => {
      const allowed = ((await preflight()).headers.get('access-control-allow-headers') ?? '')
        .toLowerCase()
        .split(',');
      const sent = new Map<string, string>();
      const walk = (folder: string) => {
        for (const entry of readdirSync(folder, { withFileTypes: true })) {
          const path = join(folder, entry.name);
          // `middleware` runs at the host and not in a browser.
          if (/^(?:__tests__|supabase|middleware)$/.test(entry.name)) continue;
          if (entry.isDirectory()) walk(path);
          else if (/\.tsx?$/.test(entry.name)) {
            const source = readFileSync(path, 'utf8');
            for (const block of source.matchAll(/headers\s*[:=]\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
              for (const name of block[1].matchAll(/'([A-Za-z]+(?:-[A-Za-z]+)+)'\s*:/g)) {
                sent.set(name[1].toLowerCase(), path);
              }
            }
          }
        }
      };
      walk(join(process.cwd(), 'src'));
      expect([...sent.keys()]).toContain('content-type');
      expect([...sent].filter(([name]) => !allowed.includes(name))).toEqual([]);
    });

    it('does not allow an arbitrary header', async () => {
      const res = await preflight();
      const allowed = (res.headers.get('access-control-allow-headers') ?? '').toLowerCase();
      expect(allowed).not.toContain('x-anything-goes');
    });
  });
});

describe('index.tsx stays a serve call and nothing else (A18)', () => {
  const source = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../index.tsx'),
    'utf8',
  );
  // Strip comments — the file is mostly its header block.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .trim();

  it('serves the app the factory built', () => {
    expect(code).toContain('Deno.serve(createApp().fetch)');
  });

  it('keeps the console override first, before any other import', () => {
    // It must run before any module can write to stdout and corrupt a response
    // body; ES imports evaluate in source order, so "first" is load-bearing.
    const imports = code.match(/^import .*$/gm) ?? [];
    expect(imports[0]).toContain('./console-override.ts');
  });

  it('holds no app configuration of its own', () => {
    // If middleware, routes or mounts reappear here, they are untestable again
    // and this test is the tripwire that says so.
    for (const forbidden of ['app.use(', 'app.get(', 'app.onError(', 'new Hono(', 'mount']) {
      expect(code).not.toContain(forbidden);
    }
  });
});

describe('request body ceiling (H-11)', () => {
  /**
   * Enforced from `content-length` before anything downstream reads a body.
   * The value of these tests is the SHAPE of the limit, not the numbers: one
   * global ceiling could not be both safe for the ~580 JSON routes and large
   * enough for a 50 MB signed PDF, so there are two, chosen by content type,
   * plus a named exception for the one route that carries base64 in JSON.
   */
  const post = (app: Hono, path: string, headers: Record<string, string>) =>
    app.fetch(new Request(`http://edge.test${path}`, { method: 'POST', headers }));

  it('rejects an oversized JSON body with 413 before it is parsed', async () => {
    const res = await post(createApp({ mounts: [] }), `${PREFIX}/anything`, {
      'content-type': 'application/json',
      'content-length': String(3 * 1024 * 1024),
    });

    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('admits a JSON body under the ceiling', async () => {
    const res = await post(createApp({ mounts: [] }), `${PREFIX}/anything`, {
      'content-type': 'application/json',
      'content-length': String(512 * 1024),
    });
    // 404 from the router, not 413 — the point is that the limiter let it by.
    expect(res.status).not.toBe(413);
  });

  it('gives multipart uploads the larger ceiling — a 50MB document must still upload', async () => {
    const res = await post(createApp({ mounts: [] }), `${PREFIX}/anything`, {
      'content-type': 'multipart/form-data; boundary=x',
      'content-length': String(50 * 1024 * 1024),
    });
    expect(res.status).not.toBe(413);
  });

  it('still rejects a multipart body beyond even the upload ceiling', async () => {
    const res = await post(createApp({ mounts: [] }), `${PREFIX}/anything`, {
      'content-type': 'multipart/form-data; boundary=x',
      'content-length': String(200 * 1024 * 1024),
    });
    expect(res.status).toBe(413);
  });

  it('honours the transcription exception — base64 audio in JSON', async () => {
    // 10MB of audio is ~13.4MB once base64-encoded and wrapped in JSON. The
    // generic 2MB JSON ceiling would reject a payload that route is designed
    // to accept, and a body limit that breaks a working feature gets reverted.
    const res = await post(createApp({ mounts: [] }), `${PREFIX}/transcription/transcribe`, {
      'content-type': 'application/json',
      'content-length': String(13 * 1024 * 1024),
    });
    expect(res.status).not.toBe(413);
  });

  it('passes through a request that declares no length', async () => {
    // Measuring it would mean buffering the very thing the limit avoids.
    const res = await post(createApp({ mounts: [] }), `${PREFIX}/anything`, {
      'content-type': 'application/json',
    });
    expect(res.status).not.toBe(413);
  });

  it('never rejects a GET, whatever its headers claim', async () => {
    const res = await get(createApp({ mounts: [] }), `${PREFIX}/health`, {
      headers: { 'content-length': String(500 * 1024 * 1024) },
    });
    expect(res.status).toBe(200);
  });
});

describe('createApp: every 5xx reaches the issues dashboard', () => {
  /** A registrar mounting routes that fail the three ways routes fail here. */
  const failingMount = {
    name: 'failing',
    register: (app: Hono) => {
      app.get(`${PREFIX}/hand-built/:id`, (c) =>
        c.json({ error: 'Failed to generate download URL' }, 500),
      );
      app.get(`${PREFIX}/thrown`, () => {
        throw new TypeError('x.map is not a function');
      });
      app.get(`${PREFIX}/not-found`, (c) => c.json({ error: 'nope' }, 404));
    },
  };

  it('records a hand-built 500 that never reached the error handler, with its body', async () => {
    const res = await get(createApp({ mounts: [failingMount] }), `${PREFIX}/hand-built/42`);
    expect(res.status).toBe(500);

    expect(scheduleRuntimeServerIssue).toHaveBeenCalledTimes(1);
    const input = vi.mocked(scheduleRuntimeServerIssue).mock.calls[0][0];
    expect(input).toMatchObject({
      method: 'GET',
      path: `${PREFIX}/hand-built/42`,
      statusCode: 500,
    });
    expect(input.error).toBeUndefined();
    await expect(input.responseBody).resolves.toContain('Failed to generate download URL');
    // The caller still gets the untouched body.
    await expect(res.json()).resolves.toEqual({ error: 'Failed to generate download URL' });
  });

  it('records a thrown error exactly once, carrying the exception and the full path', async () => {
    const res = await get(createApp({ mounts: [failingMount] }), `${PREFIX}/thrown`);
    expect(res.status).toBe(500);

    expect(scheduleRuntimeServerIssue).toHaveBeenCalledTimes(1);
    const input = vi.mocked(scheduleRuntimeServerIssue).mock.calls[0][0];
    expect(input.error).toBeInstanceOf(TypeError);
    expect(input.error?.message).toBe('x.map is not a function');
    expect(input.path).toBe(`${PREFIX}/thrown`);
  });

  it('ignores responses below 500', async () => {
    const app = createApp({ mounts: [failingMount] });
    await get(app, `${PREFIX}/not-found`);
    await get(app, PREFIX);
    expect(scheduleRuntimeServerIssue).not.toHaveBeenCalled();
  });

  it('records a scheduled job that is refused: the database that asks never looks', async () => {
    const app = createApp({ mounts: [failingMount] });
    const headers = { 'user-agent': 'pg_net/0.19.5' };

    await get(app, PREFIX, { headers });
    expect(scheduleRuntimeServerIssue).not.toHaveBeenCalled();
    await get(app, `${PREFIX}/not-found`, { headers });

    expect(scheduleRuntimeServerIssue).toHaveBeenCalledTimes(1);
    const input = vi.mocked(scheduleRuntimeServerIssue).mock.calls[0][0];
    expect(input).toMatchObject({
      refusedJob: true,
      path: `${PREFIX}/not-found`,
      statusCode: 404,
    });
    await expect(input.responseBody).resolves.toContain('nope');
  });

  it('never sends the internal already-recorded marker to the caller', async () => {
    const res = await get(createApp({ mounts: [failingMount] }), `${PREFIX}/thrown`);
    expect(res.headers.get('x-nw-issue-recorded')).toBeNull();
  });
});
