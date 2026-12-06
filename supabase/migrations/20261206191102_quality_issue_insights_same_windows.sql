-- ============================================================================
-- Issue events — a count and its chart cover the same window
-- ============================================================================
--
-- WHY THIS EXISTS
-- 20261206183626 counted "the last 14 days" as the 336 hours before now and
-- drew the 14-day series as fourteen calendar days. An event from the
-- afternoon fourteen days ago was in the count and in no bar, so the Issues
-- list could show "1" beside an empty chart. The 24-hour count and the hourly
-- series disagreed the same way by up to an hour.
--
-- Both functions now count the windows their series draw:
--
--   the last 14 days   today and the 13 days before it, in Africa/Johannesburg
--   the last 24 hours  this hour and the 23 before it
--
-- so `events14d` is always the sum of the fourteen daily figures and
-- `events24h` the sum of the 24 hourly ones. Nothing else changes: same
-- signatures, same shape, same grants (restated below so this file stands by
-- itself), no table, column or index changes.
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
    -- From midnight thirteen days ago, Johannesburg time: the same fourteen
    -- days the series below has a bar for.
    where e.occurred_at >= (
        ((p_now at time zone 'Africa/Johannesburg')::date - 13)::timestamp
          at time zone 'Africa/Johannesburg'
      )
      and e.occurred_at <= p_now
  ),
  per_day as (
    select r.fingerprint, r.age, count(*)::integer as n
    from recent r
    group by r.fingerprint, r.age
  ),
  totals as (
    select
      r.fingerprint,
      count(*)::integer as events_14d,
      (count(*) filter (
        where r.occurred_at >= date_trunc('hour', p_now) - interval '23 hours'
      ))::integer as events_24h,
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
    -- The same windows as the series: this hour and the 23 before it, and
    -- today and the 13 days before it.
    'events24h', (
      select count(*) from events e
      where e.occurred_at >= date_trunc('hour', p_now) - interval '23 hours'
    ),
    'events14d', (
      select count(*) from events e
      where e.day >= (p_now at time zone 'Africa/Johannesburg')::date - 13
    ),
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
