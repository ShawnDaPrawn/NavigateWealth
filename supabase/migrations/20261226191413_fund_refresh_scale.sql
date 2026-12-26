-- ============================================================================
-- funds — the monthly fact sheet refresh, for a library of 2,000 funds
-- ============================================================================
--
-- WHY: the owner expects over 2,000 funds. Six calls a night of three funds
-- (migration 20261217002941) would take 111 nights to read them once.
--
-- WHAT IT CHANGES
--   funds.sheet_hash: the SHA-256 of the fact sheet file read last. A sheet
--   not replaced yet is looked for every three days, and the same file is not
--   sent to the model again. Cleared when an admin changes the fund.
--
--   `fund-fact-sheet-refresh` runs every ten minutes from 01:03 to 06:53 UTC
--   (03:03-08:53 South African time), 36 calls a night. The function reads at
--   most 12 due funds a call, four at once (REFRESH_BATCH, READ_AT_ONCE), so
--   2,000 funds take five nights. A call with nothing due is one query.
--
-- WHY THESE MINUTES: no other job starts at :03, :13, :23, :33, :43 or :53
-- except those that run every minute or two. A call has 150 seconds, so one is
-- over before the next.
--
-- Access is unchanged. The cron token is read from Vault at call time, as
-- before. Safe to re-run.
--
-- AFTER APPLYING, CHECK IT RAN (docs/runbooks/scheduled-jobs.md)
--   select jobname, schedule, active from cron.job where jobname = 'fund-fact-sheet-refresh';
--   select fact_sheet_check, count(*), max(fact_sheet_checked_at) from public.funds group by 1;
-- ============================================================================

alter table public.funds
  add column if not exists sheet_hash text check (sheet_hash ~ '^[0-9a-f]{64}$');
comment on column public.funds.sheet_hash is
  'SHA-256 of the fact sheet file the monthly refresh read last; the same file is not read again.';

do $$
begin
  if exists (select 1 from cron.job where jobname = 'fund-fact-sheet-refresh') then
    perform cron.unschedule('fund-fact-sheet-refresh');
  end if;
end
$$;

select
  cron.schedule(
    'fund-fact-sheet-refresh',
    '3-53/10 1-6 * * *',
    $job$
    select net.http_post(
      url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/funds/jobs/refresh-fact-sheets',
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
    $job$
  );
