-- ============================================================================
-- Compliance nightly job — due reviews, re-screening after a list changes,
-- the stale sanctions list check and the approvers' digest, on a schedule
-- ============================================================================
--
-- WHY THIS EXISTS
-- Until now Compliance did nothing while nobody was signed in. Review drafts
-- were started when someone opened the RMCP tab, everyone was screened against
-- a changed list only when a person pressed a button and kept the window open,
-- and nothing told the compliance officer that anything was waiting. FICA
-- s26A wants screening against a changed sanctions list "without delay".
--
-- WHAT IT SCHEDULES
--   1. `compliance-nightly`, 23:30 UTC (01:30 South African time), every day:
--      POST /compliance/jobs/nightly. In order, each step on its own: start
--      due review drafts; screen everyone against every list that changed
--      since it was last screened; check the required sanctions list is loaded
--      and current; email the approvers one digest when something needs
--      attention. It writes a heartbeat (KV `compliance:job:nightly`) that
--      RMCP → Automation shows.
--   2. `compliance-rescreen-continue`, every 5 minutes from 00:00 to 03:55 UTC
--      (02:00 to 05:55 South African time): POST /compliance/jobs/rescreen.
--      Comparing names is CPU work and one Edge Function request has about two
--      seconds of it, so one call screens a bounded slice (about 40 people
--      against a 1,000-entry list) and saves where it stopped. This job calls
--      again until every list is done. With nothing left to do, a call reads
--      the lists and the run history and returns: no screening, no email.
--      A pass too long for one night carries on the next night.
--
-- WHY 23:30 UTC
-- The middle of the South African night, clear of the working day and of the
-- 02:00 and 02:20 UTC database-maintenance jobs. `kv-cleanup-nightly` runs at
-- the same minute; the two are separate requests and share nothing.
--
-- TIMEOUTS
-- pg_net's timeout only bounds how long it waits for the answer; the function
-- finishes either way. The nightly call may send several emails (15 s limit
-- each), so it waits up to 120 s. A continuation call sends none: 60 s.
--
-- AUTH
-- No key or token appears in this file. Each call reads the shared cron token
-- from Vault at call time (secret `navigatewealth_cron_auth_token`, migration
-- 20260825085409) and sends it as `x-nw-cron-auth`; the function checks it
-- through `public.verify_cron_auth_token`. No Authorization header: the
-- function runs with verify_jwt = false, as the other scheduled jobs do.
--
-- Safe to re-run: each job is unscheduled first if it exists, then scheduled.
-- The URL is this project's; a copy of the schema elsewhere needs its own.
--
-- AFTER APPLYING, CHECK IT RAN (docs/runbooks/scheduled-jobs.md)
--   select jobname, schedule, active from cron.job where jobname like 'compliance-%';
--   -- after 23:30 UTC, the function's own answer (pg_cron reports "succeeded"
--   -- as soon as the request is queued, so this is the one that counts):
--   select status_code, left(content::text, 300), created
--     from net._http_response order by created desc limit 10;
--   -- and the heartbeat the job writes:
--   select value->>'finishedAt', value->'errors'
--     from kv_store_91ed8379 where key = 'compliance:job:nightly';
-- ============================================================================

do $$
begin
  if exists (select 1 from cron.job where jobname = 'compliance-nightly') then
    perform cron.unschedule('compliance-nightly');
  end if;
  if exists (select 1 from cron.job where jobname = 'compliance-rescreen-continue') then
    perform cron.unschedule('compliance-rescreen-continue');
  end if;
end
$$;

select
  cron.schedule(
    'compliance-nightly',
    '30 23 * * *',
    $job$
    select net.http_post(
      url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/compliance/jobs/nightly',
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

select
  cron.schedule(
    'compliance-rescreen-continue',
    '*/5 0-3 * * *',
    $job$
    select net.http_post(
      url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/compliance/jobs/rescreen',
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
      timeout_milliseconds := 60000
    );
    $job$
  );
