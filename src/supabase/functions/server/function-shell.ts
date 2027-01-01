/**
 * The shell every small Edge Function is built in: CORS, a body ceiling, the
 * request id, the shared error handler, a 404 and a health probe.
 *
 * WHY IT EXISTS
 * -------------
 * The main function (`make-server-91ed8379`) is at its deploy size limit
 * (docs/STATUS.md, "Standing constraints"), so a new server feature goes in a
 * function of its own: `wills` first, then `notifications`. Each of those
 * needs the same few things the main function's `create-app.ts` does, and
 * they must not drift apart, so they live here once.
 *
 * This module imports no routes and nothing from the main app, so a small
 * function that uses it stays small (`wills-function-graph.test.ts`,
 * `notifications-function-graph.test.ts`).
 *
 * WHAT A CALLER DOES WITH IT
 * --------------------------
 * `createFunctionShell` returns a Hono app with everything above installed and
 * `GET <prefix>/health` answering without a session. The caller then installs
 * its guard on `<prefix>/*` and registers its routes below that, never above.
 */
import { Hono } from 'npm:hono';
import type { Context } from 'npm:hono';
import { cors } from 'npm:hono/cors';

import { resolveAllowedOrigins } from './cors-origin.ts';
import { errorHandler } from './error.middleware.ts';
import { readErrorBody, scheduleRuntimeServerIssue } from './quality-issues-runtime-server.ts';
import { isRefusedJob } from './refused-jobs.ts';
import {
  ISSUE_RECORDED_HEADER,
  runWithRequestContext,
  type RequestContext,
} from './request-context.ts';

// The shell sets and reads the request id itself, so it declares it here
// rather than relying on a guard (`auth-mw.ts`) being loaded: a function with
// no sign-in, such as `calculators`, does not load one.
declare module 'npm:hono' {
  interface ContextVariableMap {
    requestId: string;
  }
}

/** An incoming `x-request-id` is echoed only when it looks like one of ours. */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

export interface FunctionShellOptions {
  /** The function's name, as Supabase deploys it and the health probe reports it. */
  service: string;
  /** Supabase routes every request to a function under its name: `/<service>`. */
  prefix: string;
  /** Reported by the health probe. */
  version: string;
  /** The largest request body a route accepts, checked from its declared length. */
  bodyLimitBytes: number | ((path: string) => number);
  /** Methods the browser may use. OPTIONS is always added. */
  allowMethods: string[];
  /** Request headers the browser may send besides the shared ones. */
  allowHeaders?: string[];
  /**
   * Origins to answer besides the allow-list, e.g. an assistant's own page
   * calling an MCP server. The caller's guard still decides who gets in.
   */
  allowOrigin?: (origin: string) => boolean;
  /** Prefix for the few lines the shell itself logs, e.g. `[WILLS]`. */
  logTag: string;
  /**
   * Response headers the browser may read besides `x-request-id`, e.g.
   * `Content-Disposition` on a file download. A cross-origin page sees only
   * the CORS-safelisted headers otherwise.
   */
  exposeHeaders?: string[];
}

/** The signed-in user a request was made as, when the guard set one. */
function signedInUserId(c: Context): string | undefined {
  const user = (c as unknown as { get(key: string): unknown }).get('user') as
    { id?: unknown } | undefined;
  return typeof user?.id === 'string' ? user.id : undefined;
}

/**
 * Send every 5xx the function answers with to the issues dashboard, the way
 * the main function does (`observeServerErrorResponse` in `create-app.ts`):
 * a thrown error carries its stack, a hand-built 5xx its body. So does a
 * scheduled job that is refused (`refused-jobs.ts`). Never throws.
 */
async function recordServerError(
  c: Context,
  requestContext: RequestContext,
  logTag: string,
): Promise<void> {
  const response = c.res;
  if (!response) return;
  const refusedJob = isRefusedJob(c);
  if (response.status < 500 && !refusedJob) return;
  if (response.headers.get(ISSUE_RECORDED_HEADER) !== null) return;
  try {
    const thrown = requestContext.capturedError;
    await scheduleRuntimeServerIssue({
      refusedJob,
      error: thrown,
      responseBody: thrown ? undefined : readErrorBody(response.clone()),
      path: new URL(c.req.url).pathname,
      method: c.req.method,
      statusCode: response.status,
      requestId: requestContext.requestId,
      userId: signedInUserId(c),
    });
  } catch (error: unknown) {
    console.error(
      `${logTag} Could not record 5xx response:`,
      error instanceof Error ? error.message : error,
    );
  }
}

export function createFunctionShell(options: FunctionShellOptions): Hono {
  const app = new Hono();

  // The same allow-list as the main function, read from the same variable.
  // Unset means the browser's origin is reflected: see `cors-origin.ts` for
  // why that fallback is deliberate.
  const allowedOrigins = resolveAllowedOrigins();
  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return null;
        if (!allowedOrigins || options.allowOrigin?.(origin)) return origin;
        return allowedOrigins.includes(origin) ? origin : null;
      },
      allowMethods: [...options.allowMethods, 'OPTIONS'],
      allowHeaders: [
        'Content-Type',
        'Authorization',
        'x-client-info',
        'apikey',
        'x-request-id',
        'x-region',
        ...(options.allowHeaders ?? []),
      ],
      exposeHeaders: ['x-request-id', ...(options.exposeHeaders ?? [])],
      credentials: false,
      maxAge: 86400,
    }),
  );

  // Refuse an oversized body from its declared length, before it is read.
  app.use('*', async (c, next) => {
    const declared = Number.parseInt(c.req.header('content-length') ?? '', 10);
    const { bodyLimitBytes } = options;
    const maxBytes =
      typeof bodyLimitBytes === 'number' ? bodyLimitBytes : bodyLimitBytes(c.req.path);
    if (c.req.method !== 'GET' && declared > maxBytes) {
      return c.json(
        {
          error: 'Request body too large',
          code: 'PAYLOAD_TOO_LARGE',
          maxBytes,
        },
        413,
      );
    }
    return next();
  });

  app.use('*', async (c, next) => {
    const incoming = c.req.header('x-request-id');
    const requestId =
      incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : crypto.randomUUID();
    c.set('requestId', requestId);
    const requestContext: RequestContext = {
      requestId,
      route: `${c.req.method} ${c.req.path}`,
    };
    await runWithRequestContext(requestContext, () => next());
    c.header('x-request-id', requestId);
    await recordServerError(c, requestContext, options.logTag);
  });

  app.onError(async (error, c) => {
    const requestId = c.get('requestId');
    let response: Response;
    try {
      response = await errorHandler(error, c);
    } catch (handlerError: unknown) {
      console.error(
        `${options.logTag} Shared error handler failed:`,
        handlerError instanceof Error ? handlerError.message : handlerError,
      );
      response = Response.json(
        { message: 'An unexpected error occurred', code: 'INTERNAL_ERROR', requestId },
        { status: 500 },
      );
    }
    if (typeof requestId === 'string') response.headers.set('x-request-id', requestId);
    return response;
  });

  app.notFound((c) => c.json({ error: 'Not found', code: 'NOT_FOUND' }, 404));

  // The one route that answers without a session. It touches nothing, so it
  // says only that the function booted.
  app.get(`${options.prefix}/health`, (c) =>
    c.json({
      status: 'healthy',
      service: options.service,
      version: options.version,
      requestId: c.get('requestId'),
    }),
  );

  return app;
}
