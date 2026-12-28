-- ============================================================================
-- fund_sheet_worklist: a found sheet that is now the fund's link is not pending
-- ============================================================================
--
-- WHY: migration 20261228132805 leaves out a fund whose newer_sheet_url is set,
-- because that sheet still has to be read and approved. Approving it makes it
-- the fund's link but keeps newer_sheet_url, so a fund whose link later broke
-- was never searched for again.
--
-- WHAT IT CHANGES
--   Only that condition. Access is unchanged. Safe to re-run.
-- ============================================================================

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
    and (f.newer_sheet_url is null or f.newer_sheet_url = f.fact_sheet_url)
    -- Once a month at most.
    and (f.sheet_searched_at is null or f.sheet_searched_at < now() - interval '25 days')
  order by (f.link_check is not distinct from 'broken') desc,
           f.sheet_searched_at asc nulls first, f.name
  limit least(greatest(p_limit, 0), 50);
$fn$;

revoke all on function public.fund_sheet_worklist(integer) from public, anon, authenticated;
