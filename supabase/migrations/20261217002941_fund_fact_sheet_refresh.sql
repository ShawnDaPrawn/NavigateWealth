-- ============================================================================
-- funds — the monthly fact sheet refresh (portal redesign, slice 6b-2)
-- ============================================================================
--
-- WHY: the owner asked for each fund's fact sheet to be read once a month
-- from where its manager publishes it, so the library's figures and returns
-- stay current without anyone typing them in. The `funds` function reads the
-- sheet, checks the reading (`checkReading` and `unattendedProblems` in
-- src/shared/funds/factSheet.ts) and saves it when every check passes.
--
-- WHAT IT ADDS
--   Three columns on `funds`, the refresh's last look at each fund's sheet:
--   fact_sheet_checked_at, fact_sheet_check (updated, current, held, failed)
--   and fact_sheet_check_note (why, in words for the admin). The library
--   shows them, so the job proves it worked by what it wrote
--   (GUIDELINES §21.6).
--
--   `fund-fact-sheet-refresh`, at 01:47, 02:47 … 06:47 UTC (03:47–08:47 South
--   African time): POST /funds/jobs/refresh-fact-sheets. Each call reads at
--   most three due funds: not archived, with a link, a sheet more than a month
--   old or none, and not looked at in the last three days. So each fund is
--   read about once a month, as soon as its new sheet is out, and a sheet not
--   yet published is looked for again three days later.
--
-- WHY THESE MINUTES
-- No other job starts at :47. Clear of kb-link-refresh (:10 and :40),
-- push-devices-stale-sweep (01:41), wills-file-sweep (02:35), the 02:00, 02:17
-- and 02:20 UTC maintenance jobs and the 04:00–06:00 digests.
--
-- AUTH
-- No key or token appears in this file. Each call reads the shared cron token
-- from Vault at call time (secret `navigatewealth_cron_auth_token`, migration
-- 20260825085409) and sends it as `x-nw-cron-auth`; the function checks it
-- through `public.verify_cron_auth_token`.
--
-- Safe to re-run: columns use IF NOT EXISTS, and the job is unscheduled first.
--
-- AFTER APPLYING, CHECK IT RAN (docs/runbooks/scheduled-jobs.md)
--   select jobname, schedule, active from cron.job where jobname = 'fund-fact-sheet-refresh';
--   select name, fact_sheet_checked_at, fact_sheet_check, fact_sheet_check_note
--     from public.funds where fact_sheet_checked_at is not null
--     order by fact_sheet_checked_at desc limit 10;
-- ============================================================================

alter table public.funds
  add column if not exists fact_sheet_checked_at timestamptz,
  add column if not exists fact_sheet_check text
    check (fact_sheet_check is null or fact_sheet_check in ('updated', 'current', 'held', 'failed')),
  add column if not exists fact_sheet_check_note text
    check (fact_sheet_check_note is null or char_length(fact_sheet_check_note) <= 600);

comment on column public.funds.fact_sheet_checked_at is
  'When the monthly refresh last looked at the fund''s fact sheet.';
comment on column public.funds.fact_sheet_check is
  'What that look did: updated (saved), current (already the latest), held (left for an admin), failed (could not read).';
comment on column public.funds.fact_sheet_check_note is
  'Why, in words for the admin.';

create index if not exists funds_fact_sheet_due_idx
  on public.funds (fact_sheet_checked_at nulls first)
  where archived_at is null and fact_sheet_url is not null;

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
    '47 1-6 * * *',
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
