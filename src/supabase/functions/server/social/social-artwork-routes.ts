/**
 * Market artwork: routes.
 *
 *   GET   /social-artwork                   the schedule and the last runs
 *   PUT   /social-artwork/schedule          switch the fortnightly run on or off
 *   POST  /social-artwork/run               look up events now
 *   POST  /social-artwork/draw              draw the next few waiting pictures
 *   POST  /social-artwork/:id/redraw        have one picture drawn anew
 *   POST  /social-artwork/:id/approve       it is on the Assets shelf
 *   POST  /social-artwork/:id/discard       it is not wanted
 *   POST  /social-artwork/jobs/fortnightly  the hourly job (cron token or admin)
 */
import { Hono, type Context, type Next } from 'npm:hono';
import { z } from 'npm:zod@4.6.7';
import { requireAdmin } from '../auth-mw.ts';
import { isAuthorizedCronRequest } from '../cron-auth.ts';
import { aiUsageLimit } from '../ai-usage-limit.ts';
import { asyncHandler, ValidationError } from '../error.middleware.ts';
import { createModuleLogger } from '../stderr-logger.ts';
import {
  approve,
  discard,
  drawNext,
  overview,
  redraw,
  runFortnightly,
  setEnabled,
  startNow,
} from './social-artwork-service.ts';

const app = new Hono();
const log = createModuleLogger('social-artwork-routes');

const JobSchema = z.object({ dryRun: z.boolean().default(true) });
const ScheduleSchema = z.object({ enabled: z.boolean() });
const ApproveSchema = z.object({
  assetId: z.string().uuid(),
  headline: z.string().trim().max(80),
  support: z.string().trim().max(160),
  caption: z.string().trim().min(1).max(3000),
});

async function bodyOf<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Validation failed');
  }
  return parsed.data;
}

function idOf(c: Context): string {
  const parsed = z.string().uuid().safeParse(c.req.param('id'));
  if (!parsed.success) throw new ValidationError('Invalid artwork id');
  return parsed.data;
}

const userOf = (c: Context) => c.get('userId') as string;

/** The cron token, or an admin session. The scheduled caller has no session. */
async function requireCronOrAdmin(c: Context, next: Next) {
  if (await isAuthorizedCronRequest(c)) return next();
  return requireAdmin(c, next);
}

app.post(
  '/jobs/fortnightly',
  requireCronOrAdmin,
  aiUsageLimit({ surface: 'social-artwork' }),
  asyncHandler(async (c) => {
    const report = await runFortnightly(await bodyOf(c, JobSchema));
    log.info('Market artwork job finished', { ...report });
    return c.json({ success: true, report });
  }),
);

app.get(
  '/',
  requireAdmin,
  asyncHandler(async (c) => c.json({ success: true, data: await overview() })),
);

app.put(
  '/schedule',
  requireAdmin,
  asyncHandler(async (c) => {
    const { enabled } = await bodyOf(c, ScheduleSchema);
    return c.json({ success: true, data: await setEnabled(enabled, userOf(c)) });
  }),
);

app.post(
  '/run',
  requireAdmin,
  aiUsageLimit({ surface: 'social-artwork' }),
  asyncHandler(async (c) => {
    await startNow(userOf(c));
    return c.json({ success: true });
  }),
);

app.post(
  '/draw',
  requireAdmin,
  aiUsageLimit({ surface: 'social-artwork' }),
  asyncHandler(async (c) => c.json({ success: true, data: await drawNext() })),
);

app.post(
  '/:id/redraw',
  requireAdmin,
  asyncHandler(async (c) => c.json({ success: true, data: await redraw(idOf(c)) })),
);

app.post(
  '/:id/approve',
  requireAdmin,
  asyncHandler(async (c) => {
    const approval = await bodyOf(c, ApproveSchema);
    return c.json({ success: true, data: await approve(idOf(c), approval, userOf(c)) });
  }),
);

app.post(
  '/:id/discard',
  requireAdmin,
  asyncHandler(async (c) => c.json({ success: true, data: await discard(idOf(c), userOf(c)) })),
);

export default app;
