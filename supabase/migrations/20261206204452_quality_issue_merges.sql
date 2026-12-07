-- ============================================================================
-- Issue merges — two issues that are the same fault, shown as one
-- ============================================================================
--
-- WHY THIS EXISTS
-- Two reports are one issue when their fingerprints match, and a fingerprint
-- is built from the error's wording. The same fault worded two ways (Chrome:
-- "Cannot read properties of undefined", Safari: "undefined is not an object")
-- is filed as two issues, each with half the count, each needing its own
-- owner and resolution. An admin can now merge one issue into another.
--
-- A merge is a pointer from one fingerprint (the alias) to another (the
-- primary). Nothing is rewritten: events keep the fingerprint they arrived
-- with, so removing the pointer undoes the merge exactly. A pointer is an
-- entity with a lifecycle, so it is a table and not a key in the key-value
-- store (docs/GUIDELINES.md §21).
--
-- WHAT IT ADDS
--   quality_issue_merges   one row per merged issue: its fingerprint, the
--                          fingerprint it is shown under, when, and who.
--                          An alias has one primary (primary key), cannot
--                          point at itself, and is found from its primary by
--                          index.
--
-- WHAT IT CHANGES
-- The three functions that count events now count a merged issue's events
-- under its primary. Signatures, shapes and grants are unchanged:
--   quality_issue_overview         groups by the primary.
--   quality_issue_insights         reads the fingerprint asked for and every
--                                  alias that points at it.
--   search_quality_issue_events    names the primary for a matching event.
-- With no merges every answer is what it was before.
--
-- RLS is on with no policies and every grant is to service_role: only the
-- Edge Function reads or writes the table. `merged_by` is the admin's user
-- id and is not sent to the screen.
-- ============================================================================

create table if not exists public.quality_issue_merges (
  alias_fingerprint text primary key
    check (char_length(alias_fingerprint) between 1 and 240),
  primary_fingerprint text not null
    check (char_length(primary_fingerprint) between 1 and 240),
  merged_at timestamptz not null default now(),
  merged_by uuid,
  constraint quality_issue_merges_not_itself
    check (alias_fingerprint <> primary_fingerprint)
);

comment on table public.quality_issue_merges is
  'Issues merged on the Issues screen: alias_fingerprint is shown as part of primary_fingerprint. Events are not rewritten. Read and written by the Edge Function only.';

create index if not exists quality_issue_merges_primary_idx
  on public.quality_issue_merges (primary_fingerprint);

alter table public.quality_issue_merges enable row level security;
revoke all on table public.quality_issue_merges from public, anon, authenticated;
grant select, insert, update, delete on table public.quality_issue_merges to service_role;

-- ----------------------------------------------------------------------------
-- quality_issue_overview: as 20261206191102, grouped by the primary.
-- ----------------------------------------------------------------------------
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
      coalesce(m.primary_fingerprint, e.fingerprint) as fingerprint,
      (p_now at time zone 'Africa/Johannesburg')::date
        - (e.occurred_at at time zone 'Africa/Johannesburg')::date as age,
      e.occurred_at,
      e.user_id,
      e.culprit
    from public.quality_issue_events e
    left join public.quality_issue_merges m on m.alias_fingerprint = e.fingerprint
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

-- ----------------------------------------------------------------------------
-- quality_issue_insights: as 20261206191102, over the issue and its aliases.
-- ----------------------------------------------------------------------------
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
    where (
        e.fingerprint = p_fingerprint
        or e.fingerprint in (
          select m.alias_fingerprint
          from public.quality_issue_merges m
          where m.primary_fingerprint = p_fingerprint
        )
      )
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

-- ----------------------------------------------------------------------------
-- search_quality_issue_events: as 20261206201718, naming the primary.
-- ----------------------------------------------------------------------------
create or replace function public.search_quality_issue_events(
  p_terms text[],
  p_limit integer default 200
)
returns table (fingerprint text, events bigint, last_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with terms as (
    select distinct lower(btrim(t.term)) as term
    from unnest(coalesce(p_terms, '{}'::text[])) as t (term)
    where char_length(btrim(t.term)) >= 3
  )
  select coalesce(m.primary_fingerprint, e.fingerprint) as fingerprint,
         count(*)::bigint as events,
         max(e.occurred_at) as last_at
  from public.quality_issue_events e
  left join public.quality_issue_merges m on m.alias_fingerprint = e.fingerprint
  cross join lateral (
    select lower(concat_ws(
      ' ',
      e.message, e.error_name, e.kind, e.culprit, e.release, e.area, e.route,
      e.method, e.path, e.status_code::text, e.browser, e.browser_version,
      e.os, e.device, e.user_id::text, array_to_string(e.request_ids, ' '),
      e.stack
    )) as text
  ) hay
  where exists (select 1 from terms)
    and not exists (
      select 1 from terms where position(terms.term in hay.text) = 0
    )
  group by coalesce(m.primary_fingerprint, e.fingerprint)
  order by max(e.occurred_at) desc, coalesce(m.primary_fingerprint, e.fingerprint)
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

revoke all on function public.quality_issue_overview(timestamptz) from public, anon, authenticated;
grant execute on function public.quality_issue_overview(timestamptz) to service_role;

revoke all on function public.quality_issue_insights(text, timestamptz) from public, anon, authenticated;
grant execute on function public.quality_issue_insights(text, timestamptz) to service_role;

revoke all on function public.search_quality_issue_events(text[], integer)
  from public, anon, authenticated;
grant execute on function public.search_quality_issue_events(text[], integer) to service_role;
