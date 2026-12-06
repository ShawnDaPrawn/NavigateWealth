-- ============================================================================
-- quality_issue_events — one row for every error the Issues screen is told of
-- ============================================================================
--
-- WHY: the Issues screen (the app's in-house "Sentry") kept one row per issue
-- with a counter. Each new report overwrote the last one's stack, browser and
-- breadcrumbs, so there was no way to see how often an error happens, in which
-- browsers, on which pages, in which release, or what the fifth occurrence
-- looked like compared with the first. The counters themselves lived in shared
-- key-value rows written read-modify-write, which can drop an increment
-- (SECURITY-AUDIT A17).
--
-- This table keeps each occurrence. The per-issue rows stay in the key-value
-- table (they are a summary, and the workflow beside them is edited there);
-- this is the record they summarise, and what trends, breakdowns and search
-- read.
--
-- WHAT IS STORED: the error, where it happened, the release, a browser family
-- parsed from the user agent, the reporter's user id when signed in, and the
-- request ids that tie a browser error to the server error behind it. URLs are
-- already reduced to origin + path before they get here
-- (quality-issues-runtime-client.ts), and no email address is stored.
--
-- BOUNDS: `record_quality_issue_event` refuses more than p_hourly_cap rows an
-- hour for one issue, so a render loop cannot fill the table; the per-issue
-- counter still counts every report. Rows are deleted after 90 days by the
-- pg_cron job at the end of this file.
--
-- Access: RLS on, no policies; service_role only. The Edge Function writes
-- through the function below.
-- ============================================================================

create table if not exists public.quality_issue_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  fingerprint text not null,
  source text not null check (source in ('runtime-client', 'runtime-server')),
  kind text not null default '',
  error_name text,
  message text not null default '',
  stack text,
  component_stack text,
  -- Readable frames and the first frame in our own code, filled in once the
  -- stack has been resolved against the release's source maps.
  frames jsonb,
  culprit text,
  release text,
  area text,
  route text,
  url text,
  method text,
  path text,
  status_code integer,
  browser text,
  browser_version text,
  os text,
  device text,
  user_id uuid,
  anonymous boolean not null default false,
  breadcrumbs jsonb,
  request_ids text[]
);

comment on table public.quality_issue_events is
  'Every error occurrence reported to the admin Issues screen, written by the Edge Function. Deleted after 90 days.';

create index if not exists quality_issue_events_fingerprint_occurred_at_idx
  on public.quality_issue_events (fingerprint, occurred_at desc);
create index if not exists quality_issue_events_occurred_at_idx
  on public.quality_issue_events (occurred_at desc);
create index if not exists quality_issue_events_request_ids_idx
  on public.quality_issue_events using gin (request_ids)
  where request_ids is not null;

alter table public.quality_issue_events enable row level security;
revoke all on table public.quality_issue_events from public, anon, authenticated;
grant select, insert, update, delete on table public.quality_issue_events to service_role;

-- ----------------------------------------------------------------------------
-- Write one occurrence. Returns its id, or null when the issue has already
-- had p_hourly_cap rows in the last hour (or the payload names no issue).
-- ----------------------------------------------------------------------------
create or replace function public.record_quality_issue_event(
  p_event jsonb,
  p_hourly_cap integer default 120
)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_fingerprint text := nullif(btrim(p_event ->> 'fingerprint'), '');
  v_source text := p_event ->> 'source';
  v_recent integer;
  v_id bigint;
begin
  if v_fingerprint is null or v_source not in ('runtime-client', 'runtime-server') then
    return null;
  end if;

  select count(*)
    into v_recent
    from public.quality_issue_events e
   where e.fingerprint = v_fingerprint
     and e.occurred_at > now() - interval '1 hour';

  if v_recent >= greatest(coalesce(p_hourly_cap, 120), 1) then
    return null;
  end if;

  insert into public.quality_issue_events (
    fingerprint, source, kind, error_name, message, stack, component_stack,
    release, area, route, url, method, path, status_code,
    browser, browser_version, os, device,
    user_id, anonymous, breadcrumbs, request_ids
  )
  values (
    v_fingerprint,
    v_source,
    coalesce(left(p_event ->> 'kind', 80), ''),
    left(p_event ->> 'error_name', 120),
    coalesce(left(p_event ->> 'message', 2000), ''),
    left(p_event ->> 'stack', 6000),
    left(p_event ->> 'component_stack', 3000),
    left(p_event ->> 'release', 80),
    left(p_event ->> 'area', 120),
    left(p_event ->> 'route', 240),
    left(p_event ->> 'url', 500),
    left(p_event ->> 'method', 10),
    left(p_event ->> 'path', 400),
    case
      when (p_event ->> 'status_code') ~ '^[0-9]{3}$' then (p_event ->> 'status_code')::integer
    end,
    left(p_event ->> 'browser', 40),
    left(p_event ->> 'browser_version', 20),
    left(p_event ->> 'os', 40),
    left(p_event ->> 'device', 20),
    case
      when (p_event ->> 'user_id')
        ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (p_event ->> 'user_id')::uuid
    end,
    coalesce((p_event ->> 'anonymous')::boolean, false),
    case when jsonb_typeof(p_event -> 'breadcrumbs') = 'array' then p_event -> 'breadcrumbs' end,
    case
      when jsonb_typeof(p_event -> 'request_ids') = 'array'
        and jsonb_array_length(p_event -> 'request_ids') > 0
      then array(
        select left(value, 80)
          from jsonb_array_elements_text(p_event -> 'request_ids') as t (value)
         limit 10
      )
    end
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.record_quality_issue_event(jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.record_quality_issue_event(jsonb, integer) to service_role;

-- ----------------------------------------------------------------------------
-- Retention: 90 days. A plain delete, not an HTTP call, so the job's own
-- status in cron.job_run_details says whether it ran.
--
-- AFTER APPLYING, CHECK IT IS SCHEDULED (docs/runbooks/scheduled-jobs.md)
--   select jobname, schedule, active from cron.job
--    where jobname = 'quality-issue-events-retention';
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from cron.job where jobname = 'quality-issue-events-retention') then
    perform cron.unschedule('quality-issue-events-retention');
  end if;
end
$$;

select
  cron.schedule(
    'quality-issue-events-retention',
    '17 2 * * *',
    $job$
    delete from public.quality_issue_events
     where occurred_at < now() - interval '90 days';
    $job$
  );
