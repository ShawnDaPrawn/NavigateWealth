-- ============================================================================
-- funds: keep every fact sheet link on the newest sheet
-- ============================================================================
--
-- WHY: the owner wants fact sheets kept current with as little work, and as
-- little AI, as possible. Most links never change; the rest can be found by
-- plain code on the page where the manager lists its sheets.
--
-- WHAT IT CHANGES
--   funds.link_checked_at, link_check: the last look at the fund's link and
--   what it came to (ok, old, broken or unknown).
--   funds.newer_sheet_url: a newer sheet's address, for a fund that shows
--   figures. The monthly refresh reads it; the link changes when the figures
--   are approved.
--   funds.sheet_searched_at: the last web search for the fund's sheet.
--
--   fund_sheet_worklist(limit): the funds whose sheet has to be searched for.
--   fund_sheet_found(fund, address): records a search, and the sheet if one
--   was found. Both are for the monthly routine, which works through the
--   Supabase connection (docs/architecture/fund-library.md).
--
--   `fund-link-refresh` runs at 22:03 to 22:53 UTC (from 00:03 South African
--   time), before the fact sheet refresh at 01:03 UTC. The function looks at
--   60 links a call and at each link weekly, so 2,000 funds fit.
--
-- Access is unchanged: both functions are closed to anon and authenticated.
-- The cron token is read from Vault at call time. Safe to re-run.
--
-- AFTER APPLYING, CHECK IT RAN (docs/runbooks/scheduled-jobs.md)
--   select link_check, count(*), max(link_checked_at) from public.funds group by 1;
-- ============================================================================

alter table public.funds
  add column if not exists link_checked_at timestamptz,
  add column if not exists link_check text
    check (link_check in ('ok', 'old', 'broken', 'unknown')),
  add column if not exists newer_sheet_url text check (newer_sheet_url ~ '^https://'),
  add column if not exists sheet_searched_at timestamptz;

comment on column public.funds.link_check is
  'What the last look at fact_sheet_url came to: ok, old, broken or unknown (funds/link-refresh.ts).';
comment on column public.funds.newer_sheet_url is
  'A newer sheet found for a fund with figures; the monthly refresh reads it.';
comment on column public.funds.sheet_searched_at is
  'When the monthly routine last searched the web for the fund''s sheet.';

create or replace function public.fund_sheet_worklist(p_limit integer default 20)
returns table (
  id uuid, name text, share_class text, isin text, currency text, manager text,
  why text, current_link text
)
language sql stable security definer set search_path = ''
as $fn$
  select f.id, f.name, f.share_class, f.isin, f.currency, f.manager,
         coalesce(f.link_check, 'no sheet'), f.fact_sheet_url
  from public.funds f
  where f.archived_at is null
    and (f.fact_sheet_url is null or f.link_check in ('old', 'broken'))
    and f.newer_sheet_url is null
    -- Once a month at most.
    and (f.sheet_searched_at is null or f.sheet_searched_at < now() - interval '25 days')
  order by (f.link_check is not distinct from 'broken') desc,
           f.sheet_searched_at asc nulls first, f.name
  limit least(greatest(p_limit, 0), 50);
$fn$;

create or replace function public.fund_sheet_found(p_fund_id uuid, p_url text default null)
returns text
language plpgsql security definer set search_path = ''
as $fn$
declare
  v_url text := nullif(btrim(p_url), '');
  v_fund public.funds%rowtype;
begin
  if v_url is not null and v_url !~ '^https://[^[:space:]]+$' then
    raise exception 'The address must start with https:// and hold no spaces';
  end if;
  select * into v_fund from public.funds
    where id = p_fund_id and archived_at is null for update;
  if not found then
    raise exception 'No fund in use has this id';
  end if;

  if v_url is null or v_url is not distinct from v_fund.fact_sheet_url then
    update public.funds set sheet_searched_at = now() where id = p_fund_id;
    return 'searched';
  end if;
  if v_fund.fact_sheet_date is not null then
    -- Its figures and its sheet change together, when the owner approves them.
    update public.funds set sheet_searched_at = now(), newer_sheet_url = v_url
      where id = p_fund_id;
    return 'waiting to be read';
  end if;
  update public.funds
    set sheet_searched_at = now(), updated_at = now(), fact_sheet_url = v_url,
        newer_sheet_url = null, link_checked_at = null, link_check = null,
        sheet_hash = null, sheet_seen_date = null, fact_sheet_checked_at = null,
        fact_sheet_check = null, fact_sheet_check_note = null
    where id = p_fund_id;
  return 'linked';
end;
$fn$;

revoke all on function public.fund_sheet_worklist(integer) from public, anon, authenticated;
revoke all on function public.fund_sheet_found(uuid, text) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'fund-link-refresh') then
    perform cron.unschedule('fund-link-refresh');
  end if;
end
$$;

select
  cron.schedule(
    'fund-link-refresh',
    '3-53/10 22 * * *',
    $job$
    select net.http_post(
      url := 'https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/funds/jobs/refresh-links',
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
