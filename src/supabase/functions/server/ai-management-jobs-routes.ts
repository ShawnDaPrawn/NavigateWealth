/**
 * AI Management scheduled jobs. Mounted at /ai-management/jobs, BEFORE
 * /ai-management: that router puts `requireAdmin` on everything, and pg_cron
 * has no session.
 *
 *   POST /refresh-links  re-fetch linked web pages whose refresh interval has
 *                        elapsed (a few per call; the job calls again)
 *
 * Reached by the scheduled job with the shared cron token, or by a signed-in
 * admin. See supabase/migrations/20261202113850_kb_link_refresh_job.sql.
 */
import { Hono, type Context, type Next } from 'npm:hono';
import { requireAdmin } from './auth-mw.ts';
import { aiUsageLimit } from './ai-usage-limit.ts';
import { isAuthorizedCronRequest } from './cron-auth.ts';
import { asyncHandler } from './error.middleware.ts';
import { refreshDueLinks } from './kb-link-service.ts';

const app = new Hono();
const CRON = 'aiManagementCronCaller';

app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (await isAuthorizedCronRequest(c)) {
    c.set(CRON as never, true as never);
    return next();
  }
  return requireAdmin(c, next);
});

/** The schedule is not metered per user; a person re-embedding pages is. */
const meterPeople = (c: Context, next: Next) =>
  c.get(CRON as never) ? next() : aiUsageLimit({ surface: 'kb-embedding' })(c, next);

app.post(
  '/refresh-links',
  meterPeople,
  asyncHandler(async (c) => c.json({ success: true, run: await refreshDueLinks() })),
);

export default app;
