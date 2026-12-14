/**
 * The `calculators` function's Hono app: the shared function shell
 * (`../server/function-shell.ts`), then the one route.
 *
 * WHY A FUNCTION OF ITS OWN
 * -------------------------
 * The main function is at its deploy size limit (docs/STATUS.md, "Standing
 * constraints"), so "Email me my report" on the public calculators lives
 * here, the way the fund library lives in `funds`. Nothing under `../server`
 * may import this folder (`calculators-function-graph.test.ts`). This folder
 * imports from `../server` what the website's other forms use: the email
 * sender, Submissions and the rate limiter.
 *
 * WHO MAY CALL IT
 * ---------------
 * Anyone: the calculators are on the logged-out website. The health probe
 * and `POST /calculators/report` are the only routes, and the report route
 * holds itself (`report-route.ts`). `supabase/config.toml` leaves the
 * gateway's JWT check off for this function, as for the others.
 */
import type { Hono } from 'npm:hono';
import { getFooterSettings, sendEmail } from '../server/email-core.ts';
import { createFunctionShell } from '../server/function-shell.ts';
import { checkRateLimit } from '../server/rateLimiter.ts';
import { submissionsService } from '../server/submissions-service.ts';
import {
  REPORT_LIMIT_PER_CALLER,
  REPORT_LIMIT_PER_EMAIL,
  registerReportRoute,
  type ReportRouteOptions,
} from './report-route.ts';

/** Reported by the health probe. */
export const CALCULATORS_VERSION = '1.0.0';

/** Supabase routes every request to this function under its name. */
export const CALCULATORS_PREFIX = '/calculators';

/** A calculator's inputs are a few hundred bytes. */
export const CALCULATORS_BODY_LIMIT_BYTES = 16 * 1024;

const DEFAULTS: ReportRouteOptions = {
  allow: (bucket, key) =>
    bucket === 'caller'
      ? checkRateLimit(key, 'CALCULATOR_REPORT', REPORT_LIMIT_PER_CALLER)
      : checkRateLimit(key, 'CALCULATOR_REPORT_EMAIL', REPORT_LIMIT_PER_EMAIL),
  saveSubmission: (input) => submissionsService.create(input),
  sendEmail: (params) => sendEmail(params),
  footer: () => getFooterSettings(),
};

export function createCalculatorsApp(options: Partial<ReportRouteOptions> = {}): Hono {
  const app = createFunctionShell({
    service: 'calculators',
    prefix: CALCULATORS_PREFIX,
    version: CALCULATORS_VERSION,
    bodyLimitBytes: CALCULATORS_BODY_LIMIT_BYTES,
    allowMethods: ['POST'],
    logTag: '[CALCULATORS]',
  });
  registerReportRoute(app, { ...DEFAULTS, ...options });
  return app;
}
