-- ============================================================================
-- Issue events — the search names a merged issue by the one it was merged into
-- ============================================================================
--
-- WHY THIS EXISTS
-- Two migrations each replaced `search_quality_issue_events`, and the later
-- one undid part of the earlier:
--   20261206204452 (issue merges) made it name a merged issue's events under
--                  the issue it was merged into.
--   20261206230552 (readable stack frames) was written for the search before
--                  merges existed in the repository, and replaced the function
--                  without that.
-- This puts the two together: the frames are searched, and a merged issue is
-- named, and counted, under its primary.
--
-- WHAT IT CHANGES
--   search_quality_issue_events(p_terms, p_limit)
--     As 20261206230552, grouped by the primary fingerprint. The limit counts
--     issues after merging. With no merges every answer is what it was.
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
  group by coalesce(m.primary_fingerprint, e.fingerprint)
  order by max(e.occurred_at) desc, coalesce(m.primary_fingerprint, e.fingerprint)
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

revoke all on function public.search_quality_issue_events(text[], integer)
  from public, anon, authenticated;
grant execute on function public.search_quality_issue_events(text[], integer) to service_role;
