/**
 * The `reports` function's Hono app: documents made for a client from their
 * records. Today one: the policy summary (design Report-1 to Report-5).
 *
 *   GET  /reports/health                      — liveness, no session
 *   POST /reports/policy-summary/:clientId    — make, keep and return one
 *
 * WHY A FUNCTION OF ITS OWN
 * -------------------------
 * The main function is at its deploy size limit (docs/STATUS.md, "Standing
 * constraints"), so reports live here, the way the fund library lives in
 * `funds`. Nothing under `../server` may import this folder
 * (`reports-function-graph.test.ts`). This folder imports the main
 * function's sign-in checks and repositories, so the two cannot disagree
 * about who a caller is or where a record lives.
 *
 * WHO MAY CALL IT
 * ---------------
 * The health probe is the only route that answers without a session. Every
 * other route passes `guard` (by default `requireAuth`) and then
 * `adminGuard` (by default `requireAdmin`), and a client's report checks the
 * caller may see that client (`requireClientAccess`). `supabase/config.toml`
 * leaves the gateway's JWT check off for this function, as for the others,
 * so these guards are the boundary.
 *
 * @module reports/app
 */
import type { Context, Hono, MiddlewareHandler } from 'npm:hono';

import { requireAdmin, requireAuth } from '../server/auth-mw.ts';
import { requireClientAccess } from '../server/client-access.ts';
import { attachmentHeader } from '../server/file-name-header.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { AdminAuditService } from '../server/admin-audit-service.ts';
import { createModuleLogger } from '../server/stderr-logger.ts';
import { getErrMsg } from '../server/shared-logger-utils.ts';
import { buildPolicySummary, type PolicySummaryInput } from './policy-summary-model.ts';
import { readPolicySummaryInput } from './policy-summary-data.ts';
import { buildPolicySummaryDetail } from './policy-summary-detail.ts';
import { renderPolicySummaryPdf } from './policy-summary-pdf.ts';
import { storePolicySummary, type UploadPdf } from './policy-summary-store.ts';

const log = createModuleLogger('reports');

/** Reported by the health probe. */
export const REPORTS_VERSION = '1.0.0';

/** Supabase routes every request to this function under its name. */
export const REPORTS_PREFIX = '/reports';

/** No route takes a body yet. */
export const REPORTS_BODY_LIMIT_BYTES = 4 * 1024;

export interface ReportsAppOptions {
  guard?: MiddlewareHandler;
  adminGuard?: MiddlewareHandler;
  /** Whether the caller may see this client; null when they may. */
  clientAccess?: (c: Context, clientId: string) => Promise<Response | null>;
  readInput?: (clientId: string, asAt: string) => Promise<PolicySummaryInput | null>;
  upload?: UploadPdf;
  now?: () => Date;
}

/** Today in South Africa, YYYY-MM-DD. */
export function southAfricanDay(now: Date): string {
  return new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function createReportsApp(options: ReportsAppOptions = {}): Hono {
  const app = createFunctionShell({
    service: 'reports',
    prefix: REPORTS_PREFIX,
    version: REPORTS_VERSION,
    bodyLimitBytes: REPORTS_BODY_LIMIT_BYTES,
    allowMethods: ['GET', 'POST'],
    logTag: '[REPORTS]',
    // The admin's download names the file and links the stored copy.
    exposeHeaders: ['Content-Disposition', 'X-Document-Id'],
  });

  // Everything registered from here on is behind the session guard.
  app.use(`${REPORTS_PREFIX}/*`, options.guard ?? requireAuth);

  const clientAccess = options.clientAccess ?? requireClientAccess;
  const readInput = options.readInput ?? readPolicySummaryInput;
  const now = options.now ?? (() => new Date());

  /**
   * Where each of a client's policies pays on death, as the summary's estate
   * page prints it, for the admin's Estate planning view. A read: not audited.
   */
  app.get(`${REPORTS_PREFIX}/proceeds/:clientId`, options.adminGuard ?? requireAdmin, async (c) => {
    const clientId = c.req.param('clientId') ?? '';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(clientId)) {
      return c.json({ error: 'That is not a client', code: 'VALIDATION_FAILED' }, 400);
    }
    const denied = await clientAccess(c, clientId);
    if (denied) return denied;
    const input = await readInput(clientId, southAfricanDay(now()));
    if (!input) return c.json({ error: 'No such client', code: 'NOT_FOUND' }, 404);
    const { estate } = buildPolicySummaryDetail(input);
    c.header('Cache-Control', 'no-store');
    return c.json({ estate });
  });

  app.post(
    `${REPORTS_PREFIX}/policy-summary/:clientId`,
    options.adminGuard ?? requireAdmin,
    async (c) => {
      const clientId = c.req.param('clientId') ?? '';
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(clientId)) {
        return c.json({ error: 'That is not a client', code: 'VALIDATION_FAILED' }, 400);
      }
      const denied = await clientAccess(c, clientId);
      if (denied) return denied;

      const made = now();
      const asAt = southAfricanDay(made);
      const input = await readInput(clientId, asAt);
      if (!input) return c.json({ error: 'No such client', code: 'NOT_FOUND' }, 404);

      const summary = buildPolicySummary(input);
      const bytes = renderPolicySummaryPdf(summary, buildPolicySummaryDetail(input));
      const madeBy = (c.get('userId' as never) as string | undefined) ?? 'unknown';
      let stored;
      try {
        stored = await storePolicySummary({
          clientId,
          clientName: summary.client.name,
          asAt,
          bytes,
          madeBy,
          now: made,
          upload: options.upload,
        });
      } catch (error) {
        log.error('Policy summary not stored', { error: getErrMsg(error) });
        return c.json({ error: 'The summary could not be kept. Try again.' }, 500);
      }

      void AdminAuditService.record({
        actorId: madeBy,
        actorRole: (c.get('userRole' as never) as string | undefined) ?? 'unknown',
        category: 'communication',
        action: 'policy_summary_made',
        summary: 'Made a policy summary for a client',
        entityType: 'client',
        entityId: clientId,
        metadata: { documentId: stored.document.id, policies: summary.overview.policies },
      });

      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': attachmentHeader(stored.document.fileName),
          'X-Document-Id': stored.document.id,
          'Cache-Control': 'no-store',
        },
      });
    },
  );

  return app;
}
