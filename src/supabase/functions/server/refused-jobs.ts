/**
 * A scheduled job that the server refuses.
 *
 * Every job calls its route from the database (pg_net), and nobody there looks
 * at the answer: pg_cron reports "succeeded" for a 401 or a 404 as well. In
 * August 2026 ten jobs had been refused for weeks and nothing said so
 * (docs/runbooks/scheduled-jobs.md). So a refusal is an entry on the Issues
 * screen, as every failure of the server (5xx) is.
 *
 * Anybody can send a request that looks like one of the database's. So all
 * refusals with one status share one entry, which names the job it saw last
 * and keeps each one as an event, and only so many are written down a minute.
 *
 * No imports: `create-app.ts` loads this when the function starts.
 */
interface Answered {
  req: { header(name: string): string | undefined };
  res: { status: number };
}

/** Whether this answer turned away a call that the database made on a timer. */
export function isRefusedJob({ req, res }: Answered): boolean {
  const refused = res.status >= 400 && res.status < 500;
  return refused && (req.header('user-agent') ?? '').startsWith('pg_net/');
}

/** More than there are jobs, and few enough to do no harm. */
export const MAX_REFUSALS_A_MINUTE = 40;
let written = { minute: 0, count: 0 };

export function mayWriteRefusal(now = Date.now()): boolean {
  const minute = Math.floor(now / 60_000);
  if (written.minute !== minute) written = { minute, count: 0 };
  written.count += 1;
  return written.count <= MAX_REFUSALS_A_MINUTE;
}

const CAUSES: Record<number, string> = {
  401: 'The job sends another token than the server expects.',
  403: 'The job sends another token than the server expects.',
  404: 'The job calls an address that was changed or taken out.',
};

/** What the Issues screen says about it. */
export function describeRefusedJob(job: string, status: number | undefined, message: string) {
  return {
    title: `Scheduled job refused (${status}): ${job}`,
    summary: `The server refused a scheduled job, so it did nothing: ${message.replace(/\.$/, '')}. Job: ${job}.`,
    likelyCause: CAUSES[status ?? 0] ?? 'The job sends something that the address does not accept.',
    area: 'Scheduled jobs',
  };
}
