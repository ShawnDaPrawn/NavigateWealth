-- ============================================================================
-- Issue events — the questions the Issues screen asks of them
-- ============================================================================
--
-- WHY THIS EXISTS
-- `quality_issue_events` (20261206120846) records every occurrence of an
-- error. The Issues screen asks two things of it, and each is a count over
-- many rows, which belongs in the database and not in the Edge Function
-- (docs/GUIDELINES.md §21: count and aggregate where the data is).
--
--   quality_issue_overview()   for the list: per issue, how many events in the
--                              last day and fortnight, a 14-day series, how
--                              many people, and the line of code to look at.
--   quality_issue_insights()   for one issue: the totals, an hourly series for
--                              the last day, a daily series for the 90 days
--                              events are kept, and the breakdowns by browser,
--                              system, device, release and page.
--
-- Days are days in Africa/Johannesburg, where the practice and its clients
-- are, so "today" on the chart is the reader's today.
--
-- Both only read (`stable`), run as the caller, pin `search_path`, and are
-- executable by service_role only: the table has RLS on and no policies, and
-- only the Edge Function reads it. No table, column or index changes; both
-- read through `quality_issue_events_occurred_at_idx` and
-- `quality_issue_events_fingerprint_occurred_at_idx`.
-- ============================================================================

create or replace function public.quality_issue_overview(
  p_now timestamptz default now()
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with recent as (
    select
      e.fingerprint,
      (p_now at time zone 'Africa/Johannesburg')::date
        - (e.occurred_at at time zone 'Africa/Johannesburg')::date as age,
      e.occurred_at,
      e.user_id,
      e.culprit
    from public.quality_issue_events e
    where e.occurred_at > p_now - interval '14 days'
      and e.occurred_at <= p_now
  ),
  per_day as (
    select r.fingerprint, r.age, count(*)::integer as n
    from recent r
    where r.age between 0 and 13
    group by r.fingerprint, r.age
  ),
  totals as (
    select
      r.fingerprint,
      count(*)::integer as events_14d,
      (count(*) filter (where r.occurred_at > p_now - interval '24 hours'))::integer as events_24h,
      (count(distinct r.user_id))::integer as users,
      -- The culprit of the newest event that has one.
      (array_agg(r.culprit order by r.occurred_at desc) filter (where r.culprit is not null))[1]
        as culprit
    from recent r
    group by r.fingerprint
  )
  select coalesce(
    jsonb_object_agg(
      t.fingerprint,
      jsonb_build_object(
        'events24h', t.events_24h,
        'events14d', t.events_14d,
        'users', t.users,
        'daily', (
          -- Oldest first, today last: thirteen days ago … today.
          select jsonb_agg(coalesce(p.n, 0) order by g.age desc)
          from generate_series(0, 13) as g (age)
          left join per_day p on p.fingerprint = t.fingerprint and p.age = g.age
        ),
        'culprit', t.culprit
      )
    ),
    '{}'::jsonb
  )
  from totals t;
$$;

create or replace function public.quality_issue_insights(
  p_fingerprint text,
  p_now timestamptz default now()
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with events as materialized (
    select
      e.occurred_at,
      (e.occurred_at at time zone 'Africa/Johannesburg')::date as day,
      e.source, e.user_id, e.anonymous,
      e.browser, e.os, e.device, e.release, e.route, e.path
    from public.quality_issue_events e
    where e.fingerprint = p_fingerprint
      and e.occurred_at <= p_now
  ),
  per_hour as (
    select date_trunc('hour', e.occurred_at) as bucket, count(*)::integer as n
    from events e
    where e.occurred_at >= date_trunc('hour', p_now) - interval '23 hours'
    group by 1
  ),
  hourly as (
    select h.bucket, coalesce(p.n, 0) as n
    from generate_series(
      date_trunc('hour', p_now) - interval '23 hours',
      date_trunc('hour', p_now),
      interval '1 hour'
    ) as h (bucket)
    left join per_hour p on p.bucket = h.bucket
  ),
  per_day as (
    select e.day, count(*)::integer as n
    from events e
    group by e.day
  ),
  daily as (
    select d.day::date as day, coalesce(p.n, 0) as n
    from generate_series(
      (p_now at time zone 'Africa/Johannesburg')::date - 89,
      (p_now at time zone 'Africa/Johannesburg')::date,
      interval '1 day'
    ) as d (day)
    left join per_day p on p.day = d.day::date
  ),
  breakdown as (
    select 'browser' as dimension, coalesce(e.browser, '') as value, count(*)::integer as n
    from events e where e.source = 'runtime-client' group by 2
    union all
    select 'os', coalesce(e.os, ''), count(*)::integer
    from events e where e.source = 'runtime-client' group by 2
    union all
    select 'device', coalesce(e.device, ''), count(*)::integer
    from events e where e.source = 'runtime-client' group by 2
    union all
    select 'release', coalesce(e.release, ''), count(*)::integer
    from events e where e.source = 'runtime-client' group by 2
    union all
    select 'route', coalesce(e.route, e.path, ''), count(*)::integer
    from events e group by 2
  ),
  ranked as (
    select b.*, row_number() over (partition by b.dimension order by b.n desc, b.value) as position
    from breakdown b
  )
  select jsonb_build_object(
    'total', (select count(*) from events),
    'events24h', (select count(*) from events e where e.occurred_at > p_now - interval '24 hours'),
    'events14d', (select count(*) from events e where e.occurred_at > p_now - interval '14 days'),
    'users', (select count(distinct e.user_id) from events e),
    'signedOutEvents', (select count(*) from events e where e.anonymous),
    'firstEventAt', (select min(e.occurred_at) from events e),
    'lastEventAt', (select max(e.occurred_at) from events e),
    'hourly', (select jsonb_agg(jsonb_build_object('t', h.bucket, 'n', h.n) order by h.bucket) from hourly h),
    'daily', (select jsonb_agg(jsonb_build_object('t', d.day, 'n', d.n) order by d.day) from daily d),
    'breakdowns', coalesce(
      (
        select jsonb_object_agg(x.dimension, x.items)
        from (
          select
            r.dimension,
            jsonb_agg(jsonb_build_object('value', r.value, 'n', r.n) order by r.position) as items
          from ranked r
          where r.position <= 8
          group by r.dimension
        ) x
      ),
      '{}'::jsonb
    )
  );
$$;

revoke all on function public.quality_issue_overview(timestamptz) from public, anon, authenticated;
grant execute on function public.quality_issue_overview(timestamptz) to service_role;

revoke all on function public.quality_issue_insights(text, timestamptz) from public, anon, authenticated;
grant execute on function public.quality_issue_insights(text, timestamptz) to service_role;
