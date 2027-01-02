/**
 * Shared harness for Edge Function route contract tests.
 * ======================================================
 *
 * Holds the pieces every route-contract suite needs and none of them should
 * re-derive: an in-memory KV, a quiet logger, a multipart request builder, and
 * the two jsdom workarounds that would otherwise make upload tests assert on
 * the harness instead of the code.
 *
 * `vi.mock` factories are hoisted above imports, so a suite reaches the
 * factories here with the async form:
 *
 *   vi.mock('../kv_store.tsx', async () => {
 *     const { makeKvMock } = await import('./helpers/contract-harness.ts');
 *     return makeKvMock();
 *   });
 *
 * The store itself is a module singleton, so the suite can import `kvStore`
 * directly to seed and assert against the same map the mock reads.
 *
 * @module __tests__/helpers/contract-harness
 */
import { vi } from 'vitest';
import { Hono } from 'npm:hono';

/**
 * The user id `makeRoleGate` puts on the context when a request does not name
 * one. Assert against this rather than a literal: routes that stamp "who did
 * this" read it off the context, and a suite that hard-codes the string breaks
 * for the wrong reason when the default moves.
 */
export const DEFAULT_TEST_USER = 'test-user';

/** The KV backing store. Cleared per test by the suite's `beforeEach`. */
export const kvStore = new Map<string, unknown>();

export const clone = <T>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)));

/**
 * An in-memory stand-in for `kv_store.tsx`. Values are cloned on the way in and
 * out so a test that mutates a returned object cannot corrupt the store — the
 * real KV round-trips through JSON and would not carry the mutation either.
 */
export function makeKvMock() {
  return {
    get: vi.fn(async (key: string) => clone(kvStore.get(key) ?? null)),
    set: vi.fn(async (key: string, value: unknown) => {
      kvStore.set(key, clone(value));
    }),
    setIfFieldEquals: vi.fn(
      async (
        key: string,
        value: unknown,
        field: string,
        equals: string,
        also: Record<string, string | null> = {},
      ) => {
        // Compared as text, as `value->>field` is.
        const current = kvStore.get(key) as Record<string, unknown> | undefined;
        const text = (name: string) => (current?.[name] == null ? null : String(current[name]));
        if (text(field) !== equals) return false;
        if (Object.entries(also).some(([name, held]) => text(name) !== held)) return false;
        kvStore.set(key, clone(value));
        return true;
      },
    ),
    /**
     * Faithful to `kv_store.tsx`: the check and the write are one step, with no
     * await between them, as the primary key makes them in Postgres.
     */
    setIfAbsent: vi.fn(async (key: string, value: unknown) => {
      if (kvStore.has(key)) return false;
      kvStore.set(key, clone(value));
      return true;
    }),
    delIfFieldEquals: vi.fn(async (key: string, field: string, equals: string) => {
      // Compared as text, as `value->>field` is.
      const current = kvStore.get(key) as Record<string, unknown> | undefined;
      if (current?.[field] != null && String(current[field]) === equals) kvStore.delete(key);
    }),
    mdelUnlessFieldEquals: vi.fn(async (keys: string[], field: string, value: string) =>
      keys.filter((key) => {
        const current = kvStore.get(key) as Record<string, unknown> | undefined;
        return current?.[field] != null && current[field] !== value && kvStore.delete(key);
      }),
    ),
    /** Faithful to `delete_unchanged_91ed8379`: a row goes only as it was read. */
    mdelUnchanged: vi.fn(async (rows: { key: string; value: unknown }[]) =>
      rows
        .filter(({ key, value }) => JSON.stringify(kvStore.get(key)) === JSON.stringify(value))
        .map(({ key }) => key)
        .filter((key) => kvStore.delete(key)),
    ),
    del: vi.fn(async (key: string) => {
      kvStore.delete(key);
    }),
    mget: vi.fn(async (keys: string[]) => keys.map((k) => clone(kvStore.get(k) ?? null))),
    mset: vi.fn(async (keys: string[], values: unknown[]) => {
      keys.forEach((k, i) => kvStore.set(k, clone(values[i])));
    }),
    mdel: vi.fn(async (keys: string[]) => {
      keys.forEach((k) => kvStore.delete(k));
    }),
    getByPrefix: vi.fn(async (prefix: string) => {
      const out: unknown[] = [];
      kvStore.forEach((v, k) => {
        if (k.startsWith(prefix)) out.push(clone(v));
      });
      return out;
    }),
    /**
     * Faithful to `kv_store.tsx`: the real one pushes the field match down to
     * Postgres, so a caller only ever sees rows where `value[field]` equals the
     * given value. A mock that ignored the filter would let a handler that
     * dropped its own status check still pass.
     */
    getByPrefixWhereFieldEquals: vi.fn(async (prefix: string, field: string, equals: string) => {
      const out: unknown[] = [];
      kvStore.forEach((v, k) => {
        if (!k.startsWith(prefix)) return;
        // PostgREST uses ->> here. A JSON boolean is compared as text, and
        // null or missing fields never satisfy an equality predicate.
        const actual = (v as Record<string, unknown> | null)?.[field];
        if (actual == null || String(actual) !== equals) return;
        out.push(clone(v));
      });
      return out;
    }),
    /**
     * Faithful to `kv_store.tsx`: rows come back sorted by key ascending,
     * `startAfter` is exclusive, and `limit` defaults to 100. Callers page with
     * `while (rows.length === PAGE_SIZE)`, so a mock that returned everything
     * unsorted in one page silently skipped every pagination branch — and would
     * spin forever against a store holding more than one page.
     */
    listByPrefix: vi.fn(
      async (
        prefix: string,
        options?: { offset?: number; limit?: number; startAfter?: string },
      ) => {
        const limit = Math.max(1, options?.limit ?? 100);
        const rows = [...kvStore.entries()]
          .filter(([k]) => k.startsWith(prefix))
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([key, value]) => ({ key, value: clone(value) }));

        if (options?.startAfter !== undefined) {
          return rows.filter((row) => row.key > options.startAfter!).slice(0, limit);
        }

        const offset = Math.max(0, options?.offset ?? 0);
        return rows.slice(offset, offset + limit);
      },
    ),
    /**
     * Faithful to `take_from_limits_91ed8379`, which `quality/request-limits.test.mjs`
     * runs in Postgres: counted in every limit or in none, in one step.
     */
    takeFromLimits: vi.fn(
      async (limits: { key: string; most: number; windowMs: number; amount?: number }[]) => {
        const now = Date.now();
        const uses = limits.map(({ key, windowMs }) =>
          ((kvStore.get(key) as { uses?: [number, number][] } | undefined)?.uses ?? []).filter(
            ([at]) => at > now - windowMs,
          ),
        );
        const used = uses.map((list) => list.reduce((sum, [, amount]) => sum + amount, 0));
        const full = limits.find(({ most, amount = 1 }, i) => used[i] + amount > most) ?? null;
        if (!full)
          limits.forEach(({ key, amount = 1 }, i) =>
            kvStore.set(key, { uses: [...uses[i], [now, amount]] }),
          );
        return { full, used };
      },
    ),
  };
}

/**
 * Somebody else changes the store right after `key` was read, once: whoever read it goes
 * on with what is the older copy by then. For suites that use `makeKvMock`.
 */
export async function afterReading(key: string, change: () => unknown): Promise<void> {
  const get = vi.mocked((await import('../../kv_store.tsx')).get);
  const read = get.getMockImplementation()!;
  get.mockImplementation(async (asked) => {
    const value = await read(asked);
    if (asked === key) {
      get.mockImplementation(read);
      await change();
    }
    return value;
  });
}

const quiet = () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  debug: vi.fn(),
});

/** Module shape for `vi.mock('../stderr-logger.ts', …)`. */
export function makeLoggerMock() {
  return { logger: quiet(), createModuleLogger: quiet };
}

/**
 * Points the global `File` at the class the platform actually hands a Hono
 * handler, and returns it.
 *
 * WHY THIS IS NEEDED: under jsdom the `File` a handler receives from
 * `c.req.parseBody()` comes from undici and is NOT `instanceof` the jsdom
 * `File` global, so every route guarded by `file instanceof File` refuses a
 * perfectly valid upload. Under Deno there is one `File` class and the guard
 * behaves; this only realigns the harness with production. The class is
 * captured by round-tripping a request rather than imported from `undici`, so
 * it stays correct if the runtime's implementation moves.
 *
 * Call it once from `beforeAll`.
 */
export async function alignFileGlobal(): Promise<unknown> {
  const probe = new Hono();
  let captured: unknown;
  probe.post('/', async (c) => {
    captured = (await c.req.parseBody())['file'];
    return c.json({});
  });
  await probe.request('/', {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/form-data; boundary=b' },
    body: '--b\r\nContent-Disposition: form-data; name="file"; filename="p.bin"\r\n\r\nx\r\n--b--\r\n',
  });
  const ctor = (captured as { constructor: unknown } | undefined)?.constructor;
  if (typeof ctor !== 'function') {
    throw new Error('alignFileGlobal: could not capture the runtime File class');
  }
  (globalThis as unknown as { File: unknown }).File = ctor;
  return ctor;
}

export type MultipartPart = { name: string; value: string; filename?: string; type?: string };

/**
 * Builds a real `multipart/form-data` body and its Content-Type.
 *
 * WHY NOT `FormData`: appending a `File` to a `FormData` object and posting it
 * through `app.request` loses the filename — it arrives as the literal string
 * `"blob"`, whatever was appended — which silently defeats every
 * extension-allowlist and stored-path assertion. Serialising the parts by hand
 * preserves the filename, so those assertions test the route.
 */
export function multipart(
  parts: MultipartPart[],
  boundary = '----contracttest',
): { body: string; contentType: string } {
  let body = '';
  for (const p of parts) {
    body += `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"`;
    if (p.filename !== undefined) body += `; filename="${p.filename}"`;
    body += '\r\n';
    if (p.type) body += `Content-Type: ${p.type}\r\n`;
    body += `\r\n${p.value}\r\n`;
  }
  return {
    body: `${body}--${boundary}--\r\n`,
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

export type BinaryMultipartPart = {
  name: string;
  value: string | Uint8Array;
  filename?: string;
  type?: string;
};

/**
 * Like {@link multipart}, but the body is bytes, so a part can carry a real
 * binary file — an .xlsx workbook, a PDF.
 *
 * WHY NOT `FormData` + `File`: under jsdom a `File` built in the test loses
 * its CONTENT as well as its filename on the way into `c.req.formData()` —
 * the handler reads the nine bytes of the literal string "undefined". And a
 * string body cannot carry binary: `Request` UTF-8-encodes it, corrupting
 * every byte above 0x7f. Serialising the parts into a `Uint8Array` by hand
 * is the only shape that survives both.
 */
export function multipartBinary(
  parts: BinaryMultipartPart[],
  boundary = '----contracttestbinary',
): { body: Uint8Array; contentType: string } {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  for (const p of parts) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"`;
    if (p.filename !== undefined) head += `; filename="${p.filename}"`;
    head += '\r\n';
    if (p.type) head += `Content-Type: ${p.type}\r\n`;
    head += '\r\n';
    chunks.push(encoder.encode(head));
    chunks.push(typeof p.value === 'string' ? encoder.encode(p.value) : p.value);
    chunks.push(encoder.encode('\r\n'));
  }
  chunks.push(encoder.encode(`--${boundary}--\r\n`));
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

export type RequestOptions = {
  as?: string | null;
  user?: string;
  method?: string;
  body?: unknown;
  form?: { body: string; contentType: string };
  auth?: boolean;
  /** Raw request body, sent as application/json without serialising. */
  raw?: string;
};

/**
 * Issues a request against a mounted Hono app. `as` and `user` drive the
 * role-aware auth mocks each suite installs, so one mount can be exercised as
 * any role — without that, every authorization assertion is vacuous.
 */
export function request(
  app: { request: (path: string, init: RequestInit) => Promise<Response> },
  path: string,
  { as, user, method = 'GET', body, form, auth = true, raw }: RequestOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (auth) headers.Authorization = 'Bearer t';
  if (as) headers['x-test-role'] = as;
  if (user) headers['x-test-user'] = user;
  if (form) headers['Content-Type'] = form.contentType;
  else if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
  return app.request(path, {
    method,
    headers,
    ...(form
      ? { body: form.body }
      : raw !== undefined
        ? { body: raw }
        : body !== undefined
          ? { body: JSON.stringify(body) }
          : {}),
  });
}

/**
 * A router under an address that is no function's. For those with routes like `/reports`
 * (Compliance) or `/calculators` (Resources): asked by itself, the guard takes that for the
 * Edge Function of the same name and asks for its module (`namesAFunction` in
 * `admin-modules.ts`). On the server every address starts with the function, so there the
 * two cannot be mixed up.
 */
export function byItself(router: Hono) {
  const app = new Hono().route('/by-itself', router);
  // `/` is the router's own address, which has no slash at its end.
  const under = (path: string) => `/by-itself${path.replace(/^\/(?=$|\?)/, '')}`;
  return { request: (path: string, init?: RequestInit) => app.request(under(path), init) };
}

/**
 * Role-aware stand-in for an auth middleware: no credential → 401, a role
 * outside `allowed` → 403 with `code`, otherwise the context is populated the
 * way the real middleware populates it.
 */
export function makeRoleGate(allowed: string[], code: string, defaultRole = allowed[0]) {
  return async (c: any, next: any) => {
    if (!c.req.header('Authorization')) {
      return c.json({ error: 'Unauthorized', code: 'AUTH_REQUIRED' }, 401);
    }
    const role = c.req.header('x-test-role') ?? defaultRole;
    if (!allowed.includes(role)) {
      return c.json({ error: 'Forbidden', code }, 403);
    }
    const userId = c.req.header('x-test-user') ?? DEFAULT_TEST_USER;
    c.set('userRole', role);
    c.set('userId', userId);
    c.set('user', { id: userId, email: `${userId}@test.co` });
    await next();
  };
}

/** Distinct method+path registrations on a mounted app, for gate coverage checks. */
export function routeRegistrations(app: unknown): { method: string; path: string }[] {
  return (app as { routes: { method: string; path: string }[] }).routes;
}
