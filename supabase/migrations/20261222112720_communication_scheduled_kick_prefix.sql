-- ============================================================================
-- communication_scheduled_kick — find the campaign rows
-- ============================================================================
--
-- WHY: 20261222112652 bounded the key range with `key < 'communication:campaigns;'`.
-- That holds in byte order, but this database sorts by en_US.UTF-8, where the
-- range is empty, so the job never found a due message. Caught by its smoke
-- test, before any message had been scheduled.
--
-- WHAT CHANGES: the keys are matched with LIKE, which uses
-- kv_store_91ed8379_key_prefix_idx, and the ISO moments are compared in byte
-- order (collate "C"). Nothing else. Safe to re-run.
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
    where key like 'communication:campaigns:%'
      and (
        (value->>'status' = 'scheduled'
          and (value->'scheduling'->>'startDate') collate "C"
              <= to_char(now() at time zone 'utc', iso))
        or
        (value->>'status' = 'sending'
          and (value->>'sendStartedAt') collate "C"
              < to_char((now() - interval '15 minutes') at time zone 'utc', iso))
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
