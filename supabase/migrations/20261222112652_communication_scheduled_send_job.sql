-- ============================================================================
-- communication-scheduled-send — sends scheduled Communication messages
-- ============================================================================
--
-- WHY: the Communication screen offered "Schedule", but nothing ever sent a
-- scheduled message. The Edge Function now does
-- (communication-scheduler.ts); this job calls it.
--
-- WHAT IT ADDS
--   private.communication_scheduled_kick(): calls
--   POST /communication/cron/process-scheduled, and only when a message is due
--   or a send has been running for more than 15 minutes (it died, and has to be
--   marked failed). With nothing to do it makes no HTTP call.
--
--   `communication-scheduled-send`, every minute. Each call sends one message.
--
-- startDate and sendStartedAt are ISO text in UTC ("2026-12-24T06:00:00.000Z"),
-- so they are compared as text: one malformed row cannot stop the job.
--
-- AUTH
-- No key or token appears in this file. The call reads the shared cron token
-- from Vault (secret `navigatewealth_cron_auth_token`) and sends it as
-- `x-nw-cron-auth`.
--
-- Safe to re-run.
--
-- AFTER APPLYING, CHECK IT WORKS (docs/runbooks/scheduled-jobs.md)
--   A message scheduled a few minutes ahead moves from 'scheduled' to
--   'completed' in Communication > History.
-- ============================================================================

create or replace function private.communication_scheduled_kick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  iso constant text := 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
begin
  if not exists (
    select 1
    from public.kv_store_91ed8379
    where key >= 'communication:campaigns:'
      and key < 'communication:campaigns;'
      and (
        (value->>'status' = 'scheduled'
          and value->'scheduling'->>'startDate' <= to_char(now() at time zone 'utc', iso))
        or
        (value->>'status' = 'sending'
          and value->>'sendStartedAt' < to_char((now() - interval '15 minutes') at time zone 'utc', iso))
      )
  ) then
    return;
  end if;

  perform net.http_post(
    url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/communication/cron/process-scheduled',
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
    timeout_milliseconds := 150000
  );
end;
$$;

revoke all on function private.communication_scheduled_kick() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'communication-scheduled-send') then
    perform cron.unschedule('communication-scheduled-send');
  end if;
end
$$;

select cron.schedule(
  'communication-scheduled-send',
  '* * * * *',
  'select private.communication_scheduled_kick()'
);
