/**
 * The will builder's Hono app: CORS, a body ceiling, the request id, the
 * shared error handler, a health probe, then the routes.
 *
 * `createWillsApp()` starts no server, so a test can build as many as it
 * needs. `index.ts` is the console override and the serve call, nothing else.
 *
 * WHO MAY CALL IT
 * ---------------
 * The health probe is the only route that answers without a session. Every
 * other route passes `guard` first. The default guard is the main function's
 * admin check, because the will builder ships switched off (docs/ROADMAP.md
 * §9d): until the portal questionnaire lands behind its admin setting, a
 * client has no route here at all. `supabase/config.toml` leaves the
 * gateway's own JWT check off for this function, as it does for the main one,
 * so this guard is the boundary. A new route goes below the `app.use` that
 * installs it, never above.
 */
import { Hono } from 'npm:hono';
import type { Context, MiddlewareHandler } from 'npm:hono';
import { cors } from 'npm:hono/cors';

import { requireAdmin } from '../server/auth-mw.ts';
import { resolveAllowedOrigins } from '../server/cors-origin.ts';
import { errorHandler } from '../server/error.middleware.ts';
import {
  readErrorBody,
  scheduleRuntimeServerIssue,
} from '../server/quality-issues-runtime-server.ts';
import {
  ISSUE_RECORDED_HEADER,
  runWithRequestContext,
  type RequestContext,
} from '../server/request-context.ts';
import { registerAssessRoute } from './assess-route.ts';
import { registerDraftingCheckRoute } from './check-route.ts';
import { createAskClaude, type AskFor } from './claude.ts';
import { registerDraftRoute } from './draft-route.ts';
import { southAfricanDate } from './sa-date.ts';

/** Reported by the health probe. */
export const WILLS_VERSION = '1.2.0';

/** Supabase routes every request to this function under its name. */
export const WILLS_PREFIX = '/wills';

/** An incoming `x-request-id` is echoed only when it looks like one of ours. */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * The largest body a route here accepts. A full set of answers is a few
 * kilobytes; this leaves room for a long list of people and gifts and refuses
 * anything that is plainly not a questionnaire.
 */
export const WILLS_BODY_LIMIT_BYTES = 256 * 1024;

export interface WillsAppOptions {
  /** Who may use every route but the health probe. Defaults to admins. */
  guard?: MiddlewareHandler;
  /** Today's date in South Africa, as YYYY-MM-DD. A test passes a fixed day. */
  today?: () => string;
  /** How a request reaches Claude. A test passes a stand-in; nothing else does. */
  askFor?: AskFor;
}

/** The signed-in user a request was made as, when the guard set one. */
function signedInUserId(c: Context): string | undefined {
  const user = (c as unknown as { get(key: string): unknown }).get('user') as
    { id?: unknown } | undefined;
  return typeof user?.id === 'string' ? user.id : undefined;
}

/**
 * Send every 5xx this function answers with to the issues dashboard, the way
 * the main function does (`observeServerErrorResponse` in `create-app.ts`):
 * a thrown error carries its stack, a hand-built 5xx its body. Never throws.
 */
async function recordServerError(c: Context, requestContext: RequestContext): Promise<void> {
  const response = c.res;
  if (!response || response.status < 500) return;
  if (response.headers.get(ISSUE_RECORDED_HEADER) !== null) return;
  try {
    const thrown = requestContext.capturedError;
    await scheduleRuntimeServerIssue({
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
      '[WILLS] Could not record 5xx response:',
      error instanceof Error ? error.message : error,
    );
  }
}

export function createWillsApp(options: WillsAppOptions = {}): Hono {
  const app = new Hono();
  const guard = options.guard ?? requireAdmin;
  const today = options.today ?? (() => southAfricanDate());
  const askFor = options.askFor ?? ((finishBy) => createAskClaude({ finishBy }));

  // The same allow-list as the main function, read from the same variable.
  // Unset means the browser's origin is reflected: see `cors-origin.ts` for
  // why that fallback is deliberate.
  const allowedOrigins = resolveAllowedOrigins();
  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return null;
        if (!allowedOrigins) return origin;
        return allowedOrigins.includes(origin) ? origin : null;
      },
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: [
        'Content-Type',
        'Authorization',
        'x-client-info',
        'apikey',
        'x-request-id',
        'x-region',
      ],
      exposeHeaders: ['x-request-id'],
      credentials: false,
      maxAge: 86400,
    }),
  );

  // Refuse an oversized body from its declared length, before it is read.
  app.use('*', async (c, next) => {
    const declared = Number.parseInt(c.req.header('content-length') ?? '', 10);
    if (c.req.method === 'POST' && declared > WILLS_BODY_LIMIT_BYTES) {
      return c.json(
        {
          error: 'Request body too large',
          code: 'PAYLOAD_TOO_LARGE',
          maxBytes: WILLS_BODY_LIMIT_BYTES,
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
    await recordServerError(c, requestContext);
  });

  app.onError(async (error, c) => {
    const requestId = c.get('requestId');
    let response: Response;
    try {
      response = await errorHandler(error, c);
    } catch (handlerError: unknown) {
      console.error(
        '[WILLS] Shared error handler failed:',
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
  app.get('/wills/health', (c) =>
    c.json({
      status: 'healthy',
      service: 'wills',
      version: WILLS_VERSION,
      requestId: c.get('requestId'),
    }),
  );

  // Everything registered from here on is behind the guard.
  app.use('/wills/*', guard);
  registerAssessRoute(app, today);
  registerDraftingCheckRoute(app, askFor);
  registerDraftRoute(app, today, askFor);

  return app;
}
