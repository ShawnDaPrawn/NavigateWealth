-- ============================================================================
-- Issue events — search across them
-- ============================================================================
--
-- WHY THIS EXISTS
-- The Issues list could search only what an issue says about itself: its
-- title, area and owner. What the events know (the browser, the release, the
-- page, a line of the stack, a request id, a user id) could not be searched,
-- so "which issues did this request id hit" or "what breaks on Safari" had no
-- answer on the screen.
--
-- WHAT IT ADDS
--   search_quality_issue_events(p_terms, p_limit)
--     One row per issue that has an event containing every term: the
--     fingerprint, how many of its events match, and when the newest one
--     happened. Newest first.
--
-- HOW IT MATCHES
-- Each term is looked for, whatever its case, in the text of one event: its
-- message, error name, kind, culprit, release, area, page, request (method,
-- path, status), browser, system, device, user id, request ids and stack.
-- Every term has to be found in the same event. Terms are matched as plain
-- text (`position`), so nothing a person types is read as a pattern. A term
-- under three characters is left out; with no terms nothing matches.
--
-- It reads the whole table. That is bounded: events are kept 90 days and one
-- issue stores at most 120 an hour. If the table grows past what a scan
-- answers quickly, the answer is a trigram index on the same expression.
--
-- Read-only, `search_path` pinned, and executable by service_role only: the
-- Edge Function is the one caller, behind its admin check.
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
      e.stack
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
