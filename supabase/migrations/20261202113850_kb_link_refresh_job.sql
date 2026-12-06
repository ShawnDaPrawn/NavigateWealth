-- ============================================================================
-- Linked knowledge pages — re-read on a schedule
-- ============================================================================
--
-- WHY THIS EXISTS
-- AI Management → Knowledge can now hold a "Linked web page" entry: an
-- address on another site (e.g. the SARS income tax tables) instead of an
-- uploaded copy. The server fetches the page when the entry is saved and
-- keeps the text; this job re-reads each page when its own refresh interval
-- (a day … a year, chosen per entry) has elapsed, so the tables update
-- without anyone re-uploading them each February.
--
-- WHAT IT SCHEDULES
--   `kb-link-refresh`, at 00:10, 00:40, 01:10 and 01:40 UTC (02:10–03:40
--   South African time): POST /ai-management/jobs/refresh-links. Each call
--   re-reads at most five due pages (a page fetch can take seconds and one
--   request has about two seconds of CPU), oldest first. With nothing due a
--   call reads the entry list and returns. A failed fetch keeps the previous
--   copy in use, records the reason on the entry, and is retried a day later.
--
-- WHY THESE MINUTES
-- Clear of the 23:30 compliance and kv-cleanup jobs and of the 02:00 and
-- 02:20 UTC database-maintenance jobs.
--
-- AUTH
-- No key or token appears in this file. Each call reads the shared cron token
-- from Vault at call time (secret `navigatewealth_cron_auth_token`, migration
-- 20260825085409) and sends it as `x-nw-cron-auth`; the function checks it
-- through `public.verify_cron_auth_token`, as the other scheduled jobs do.
--
-- Safe to re-run: the job is unscheduled first if it exists, then scheduled.
--
-- AFTER APPLYING, CHECK IT RAN (docs/runbooks/scheduled-jobs.md)
--   select jobname, schedule, active from cron.job where jobname = 'kb-link-refresh';
--   select status_code, left(content::text, 300), created
--     from net._http_response order by created desc limit 10;
-- ============================================================================

do $$
begin
  if exists (select 1 from cron.job where jobname = 'kb-link-refresh') then
    perform cron.unschedule('kb-link-refresh');
  end if;
end
$$;

select
  cron.schedule(
    'kb-link-refresh',
    '10,40 0-1 * * *',
    $job$
    select net.http_post(
      url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/ai-management/jobs/refresh-links',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-nw-cron-auth', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'navigatewealth_cron_auth_token'
          order by created_at desc
          limit 1
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 120000
    );
    $job$
  );
