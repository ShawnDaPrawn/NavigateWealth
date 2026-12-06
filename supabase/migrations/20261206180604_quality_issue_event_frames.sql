-- ============================================================================
-- Issue events — store the readable stack
-- ============================================================================
--
-- WHY THIS EXISTS
-- `quality_issue_events` (20261206120846) has had `frames` and `culprit`
-- columns from the start, and nothing filled them: the function that writes
-- an event did not read them from its input. The Edge Function now works out
-- a readable stack for each event (a browser stack through the build's source
-- map, a server stack as Deno printed it) and sends it along.
--
-- WHAT CHANGES
-- `record_quality_issue_event` also stores:
--   frames   a JSON array of at most 40 frames and 20 kB, else nothing;
--   culprit  the top frame in our own code, at most 300 characters.
-- Everything else about the function is as it was, including the hourly cap
-- per issue. An Edge Function revision that sends neither still works.
--
-- No table, column, index or grant changes. `create or replace` keeps the
-- function's owner and privileges; they are restated below so this file says
-- what production has.
-- ============================================================================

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
    frames, culprit,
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
    case
      when jsonb_typeof(p_event -> 'frames') = 'array'
        and jsonb_array_length(p_event -> 'frames') between 1 and 40
        and pg_column_size(p_event -> 'frames') <= 20000
      then p_event -> 'frames'
    end,
    left(p_event ->> 'culprit', 300),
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
