-- ============================================================================
-- The will builder: remove issued wills' files that no will points to
-- ============================================================================
--
-- WHY THIS EXISTS
-- An issued will's PDF is kept in the private `wills` bucket at the path its
-- row records (`wills.pdf_path`). Deleting a person's account deletes their
-- rows (`on delete cascade`, migration 20261212013658) but cannot delete their
-- files: Storage refuses a DELETE on `storage.objects` from SQL
-- (`storage.protect_delete`), so a file goes only through the Storage API. An
-- issue whose record got no answer from the database also keeps its file, in
-- case the record was written. Either way the file is someone's will that
-- nothing can reach.
--
-- WHAT IT ADDS
--   `public.will_files_unclaimed(p_limit, p_grace_seconds)`: the files in the
--   bucket that no row points to, made more than an hour ago (never less, so a
--   will being issued as the job runs keeps its file), oldest first.
--   SECURITY DEFINER, callable by `service_role` only.
--
--   `wills-file-sweep`, at 02:35 UTC (04:35 South African time): POST
--   /functions/v1/wills/jobs/sweep-files, which asks for those files and
--   removes them through the Storage API, at most 200 a night
--   (`src/supabase/functions/wills/file-sweep.ts`). Clear of the 02:00, 02:17
--   and 02:20 UTC maintenance jobs.
--
-- AUTH
-- No key or token appears in this file. The call reads the shared cron token
-- from Vault at call time (secret `navigatewealth_cron_auth_token`) and sends
-- it as `x-nw-cron-auth`; the function checks it through
-- `public.verify_cron_auth_token`, as the other scheduled jobs do.
--
-- Safe to re-run.
--
-- AFTER APPLYING, CHECK IT RAN (docs/runbooks/scheduled-jobs.md)
--   select jobname, schedule, active from cron.job where jobname = 'wills-file-sweep';
--   select status_code, left(content::text, 300), created
--     from net._http_response order by created desc limit 10;
-- ============================================================================

-- The lookup the sweep makes for each file.
create index if not exists wills_pdf_path_idx
  on public.wills (pdf_path)
  where pdf_path is not null;

create or replace function public.will_files_unclaimed(
  p_limit integer default 200,
  p_grace_seconds integer default 3600
)
returns table (path text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'wills'
    and o.created_at < now() - make_interval(secs => greatest(coalesce(p_grace_seconds, 3600), 3600))
    and not exists (select 1 from public.wills w where w.pdf_path = o.name)
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
$$;

comment on function public.will_files_unclaimed(integer, integer) is
  'Files in the wills bucket that no row of public.wills points to, older than an hour. Read by the wills Edge Function''s nightly sweep, which removes them through the Storage API.';

revoke all on function public.will_files_unclaimed(integer, integer) from public, anon, authenticated;
grant execute on function public.will_files_unclaimed(integer, integer) to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'wills-file-sweep') then
    perform cron.unschedule('wills-file-sweep');
  end if;
end
$$;

select
  cron.schedule(
    'wills-file-sweep',
    '35 2 * * *',
    $job$
    select net.http_post(
      url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/wills/jobs/sweep-files',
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
