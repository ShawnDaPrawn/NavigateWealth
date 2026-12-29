/**
 * Compliance scheduled jobs. Mounted at /compliance/jobs, BEFORE /compliance:
 * that router puts `requireAdmin` on everything, and pg_cron has no session.
 *
 *   POST /nightly   due reviews, re-screening, the stale-list check, the digest
 *   POST /rescreen  carry on a re-screening pass the nightly call did not finish
 *
 * Reached by the scheduled job with the shared cron token, or by a signed-in
 * admin who holds Compliance `approve` (the "Run now" button). See
 * supabase/migrations/20261129230456_compliance_nightly_job.sql.
 */
import { Hono, type Context, type Next } from 'npm:hono';
import { requireAdmin } from './auth-mw.ts';
import { actor, can } from './compliance-http.ts';
import { continueRescreen, runNightly } from './compliance-jobs-service.ts';
import { isAuthorizedCronRequest } from './cron-auth.ts';
import { asyncHandler } from './error.middleware.ts';

const app = new Hono();
const CRON = 'complianceCronCaller';

app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (await isAuthorizedCronRequest(c)) {
    c.set(CRON as never, true as never);
    return next();
  }
  return requireAdmin(c, next);
});

/** The schedule passes; a person needs the approve capability. */
const cronOrApprover = (c: Context, next: Next) =>
  c.get(CRON as never) ? next() : can('approve')(c, next);

app.post(
  '/nightly',
  cronOrApprover,
  asyncHandler(async (c) => {
    const scheduled = Boolean(c.get(CRON as never));
    const who = scheduled ? null : await actor(c);
    const heartbeat = await runNightly(who ? who.name : 'Scheduled', who?.id);
    return c.json({ success: true, heartbeat });
  }),
);

app.post(
  '/rescreen',
  cronOrApprover,
  asyncHandler(async (c) => c.json({ success: true, rescreen: await continueRescreen() })),
);

export default app;
