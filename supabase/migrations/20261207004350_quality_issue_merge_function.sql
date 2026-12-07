-- ============================================================================
-- Merging two issues, as one locked step in the database
-- ============================================================================
--
-- WHY THIS EXISTS
-- A merge is a pointer from one issue (the alias) to another (the primary),
-- and pointers must never chain: the list, the counts and the search all
-- follow exactly one pointer (20261206204452, 20261206231043). Until now the
-- Edge Function kept that rule by reading every pointer, working out what to
-- write, and writing it. Two admins merging at the same moment both read the
-- table before either wrote: "A into B" and "B into C" then left A → B and
-- B → C, and A's events were counted under B, an issue the list no longer
-- shows. Opposite merges at once could leave A → B and B → A.
--
-- WHAT IT ADDS
--   merge_quality_issue(p_from, p_into, p_by, p_max)
--     Takes a transaction lock so one merge runs at a time, reads the
--     pointers as they are now, and writes the merge in the same transaction:
--       - merging into an issue that is itself merged goes to its primary;
--       - anything already merged into p_from moves with it;
--       - a merge that would change nothing, or point an issue at itself,
--         answers {"ok": false, "reason": "same"} and writes nothing;
--       - a primary that would hold more than p_max merged issues answers
--         {"ok": false, "reason": "full"} and writes nothing.
--     Otherwise {"ok": true, "primary": ..., "merged": [...]}.
--
-- The Edge Function is the only writer of quality_issue_merges and now merges
-- only through this function. Unmerging is still deleting one row: removing a
-- pointer cannot make a chain. No table, index or existing function changes.
--
-- The function runs as its caller, pins search_path, and is granted to
-- service_role only.
-- ============================================================================

create or replace function public.merge_quality_issue(
  p_from text,
  p_into text,
  p_by uuid default null,
  p_max integer default 25
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_primary text;
  v_from_primary text;
  v_aliases text[];
  v_held integer;
begin
  if p_from is null or p_into is null or p_from = p_into then
    return jsonb_build_object('ok', false, 'reason', 'same');
  end if;

  -- One merge at a time, until this transaction ends. The reads below then
  -- see every merge that finished before this one started.
  perform pg_advisory_xact_lock(hashtext('public.quality_issue_merges'));

  select coalesce(
    (select m.primary_fingerprint
     from public.quality_issue_merges m
     where m.alias_fingerprint = p_into),
    p_into
  ) into v_primary;

  select coalesce(
    (select m.primary_fingerprint
     from public.quality_issue_merges m
     where m.alias_fingerprint = p_from),
    p_from
  ) into v_from_primary;

  if v_primary = p_from or v_from_primary = v_primary then
    return jsonb_build_object('ok', false, 'reason', 'same');
  end if;

  select coalesce(array_agg(m.alias_fingerprint order by m.alias_fingerprint), '{}'::text[])
  into v_aliases
  from public.quality_issue_merges m
  where m.primary_fingerprint = p_from;
  v_aliases := array[p_from] || v_aliases;

  select count(*)::integer into v_held
  from public.quality_issue_merges m
  where m.primary_fingerprint = v_primary;

  if v_held + cardinality(v_aliases) > greatest(coalesce(p_max, 25), 1) then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;

  insert into public.quality_issue_merges as t
    (alias_fingerprint, primary_fingerprint, merged_at, merged_by)
  select a.alias, v_primary, now(), p_by
  from unnest(v_aliases) as a (alias)
  on conflict (alias_fingerprint) do update
    set primary_fingerprint = excluded.primary_fingerprint,
        merged_at = excluded.merged_at,
        merged_by = excluded.merged_by;

  return jsonb_build_object('ok', true, 'primary', v_primary, 'merged', to_jsonb(v_aliases));
end;
$$;

comment on function public.merge_quality_issue(text, text, uuid, integer) is
  'Merges one issue into another under a transaction lock, so pointers in quality_issue_merges never chain. Called by the Edge Function only.';

revoke all on function public.merge_quality_issue(text, text, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.merge_quality_issue(text, text, uuid, integer) to service_role;
