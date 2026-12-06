-- ============================================================================
-- Issue events — the search reads the readable stack too
-- ============================================================================
--
-- WHY THIS EXISTS
-- An event keeps its stack twice: `stack` as the runtime printed it, and
-- `frames` as the Issues screen shows it, with the source file, line and
-- function of each frame. For an error in the production browser bundle the
-- two differ: `stack` names minified functions in a bundle file, `frames`
-- names `src/…/IssueTable.tsx:42 in renderRow`. The search added in
-- 20261206201718 read `stack` and the first application frame (`culprit`)
-- only, so a file or function shown further down an event's stack on the
-- screen could not be found by searching for it.
--
-- WHAT IT CHANGES
--   search_quality_issue_events(p_terms, p_limit)
--     Also looks in each frame of `frames`: its function, and its file and
--     line written the way the screen writes them (`file:line`). Only those
--     values are read, never the JSON around them, so a search for "mapped"
--     or "true" does not match every event that has frames. An event with no
--     frames, or with something other than a list in `frames`, is searched as
--     before.
--
-- The signature, the answer's shape, the matching rules and the grants are
-- unchanged. No table or index changes.
-- ============================================================================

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
  select e.fingerprint,
         count(*)::bigint as events,
         max(e.occurred_at) as last_at
  from public.quality_issue_events e
  cross join lateral (
    select lower(concat_ws(
      ' ',
      e.message, e.error_name, e.kind, e.culprit, e.release, e.area, e.route,
      e.method, e.path, e.status_code::text, e.browser, e.browser_version,
      e.os, e.device, e.user_id::text, array_to_string(e.request_ids, ' '),
      e.stack,
      (
        select string_agg(
          concat_ws(
            ' ',
            f.frame ->> 'function',
            concat(f.frame ->> 'file', ':', f.frame ->> 'line')
          ),
          ' '
        )
        from jsonb_array_elements(
          case when jsonb_typeof(e.frames) = 'array' then e.frames else '[]'::jsonb end
        ) as f (frame)
      )
    )) as text
  ) hay
  where exists (select 1 from terms)
    and not exists (
      select 1 from terms where position(terms.term in hay.text) = 0
    )
  group by e.fingerprint
  order by max(e.occurred_at) desc, e.fingerprint
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

revoke all on function public.search_quality_issue_events(text[], integer)
  from public, anon, authenticated;
grant execute on function public.search_quality_issue_events(text[], integer) to service_role;
