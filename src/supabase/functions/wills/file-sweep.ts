/**
 * POST /wills/jobs/sweep-files   removes issued wills' files no will points to
 *
 * An issued will's PDF is kept in the private `wills` bucket, at the path its
 * row in `wills` records (`will-files.ts`). Two things leave a file there with
 * no row pointing at it:
 *
 *   - deleting a person's account, which deletes their rows in `wills` and
 *     cannot delete their files: Postgres refuses to remove anything in
 *     Storage, so a file goes only when the Storage API is asked;
 *   - an issue whose record got no answer from the database
 *     (`issue-route.ts`), which keeps its file in case the record was written.
 *
 * Neither file can be reached by anyone: the check of a code or a file, and
 * every download, go through the row. So the file is someone's will kept for
 * no reason, and this removes it.
 *
 * A scheduled job calls it nightly (migration `will_files_sweep`), with the
 * shared cron token, so it is registered above the sign-in check and answers
 * only that token (`../server/cron-auth.ts`). The database names the files
 * (`public.will_files_unclaimed`): those with no row, made more than an hour
 * ago, so a will being issued as the job runs keeps its file. One call
 * removes at most `SWEEP_BATCH`; the rest wait for the next night.
 */
import type { Context, Hono } from 'npm:hono';

import { isAuthorizedCronRequest } from '../server/cron-auth.ts';
import { serviceClient } from './service-client.ts';
import type { WillFiles } from './will-files.ts';

/** The most files one call removes. */
export const SWEEP_BATCH = 200;

/** How old a file must be before it counts as having no will: an hour. */
export const SWEEP_GRACE_SECONDS = 3600;

/** The files in the bucket no will points to, oldest first. */
export interface UnclaimedFiles {
  list(limit: number): Promise<string[]>;
}

export function createSupabaseUnclaimedFiles(): UnclaimedFiles {
  return {
    async list(limit) {
      const { data, error } = await serviceClient().rpc('will_files_unclaimed', {
        p_limit: limit,
        p_grace_seconds: SWEEP_GRACE_SECONDS,
      });
      if (error) throw new Error(`Could not list the files no will points to: ${error.message}`);
      return ((data ?? []) as Array<{ path: unknown }>)
        .map((row) => row.path)
        .filter((path): path is string => typeof path === 'string' && path !== '');
    },
  };
}

export interface SweepResult {
  removed: number;
  failed: number;
  /** Whether the batch was full, so more may be waiting for the next run. */
  more: boolean;
}

/** Removes one batch. A file that cannot be removed is logged and left for the next run. */
export async function sweepWillFiles(
  unclaimed: UnclaimedFiles,
  files: WillFiles,
  limit = SWEEP_BATCH,
): Promise<SweepResult> {
  const paths = await unclaimed.list(limit);
  let removed = 0;
  let failed = 0;
  for (const path of paths) {
    try {
      await files.remove(path);
      removed += 1;
    } catch (error: unknown) {
      failed += 1;
      console.error(
        `[WILLS] could not remove a file no will points to (will ${path.split('/')[1] ?? '?'}):`,
        error instanceof Error ? error.message : error,
      );
    }
  }
  return { removed, failed, more: paths.length >= limit };
}

export interface SweepRouteOptions {
  files: WillFiles;
  /** Which files to remove. A test passes its own. */
  unclaimed?: UnclaimedFiles;
  /** Whether the caller holds the cron token. A test passes its own. */
  allow?: (c: Context) => Promise<boolean>;
}

export function registerSweepRoute(app: Hono, options: SweepRouteOptions): void {
  const unclaimed = options.unclaimed ?? createSupabaseUnclaimedFiles();
  const allow = options.allow ?? isAuthorizedCronRequest;

  app.post('/wills/jobs/sweep-files', async (c) => {
    if (!(await allow(c))) {
      return c.json(
        { error: 'Unauthorized — cron auth required', code: 'CRON_AUTH_REQUIRED' },
        401,
      );
    }
    const result = await sweepWillFiles(unclaimed, options.files);
    if (result.removed || result.failed) {
      console.log(
        `[WILLS] file sweep: ${result.removed} removed, ${result.failed} failed${result.more ? ', more waiting' : ''}`,
      );
    }
    return c.json(result);
  });
}
