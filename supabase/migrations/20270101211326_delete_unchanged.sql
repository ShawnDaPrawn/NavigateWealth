-- ============================================================================
-- delete old rows only as they were read
-- ============================================================================
--
-- WHY: the nightly cleanup reads rows, judges which of them are over, and then
-- deleted those by their key. What somebody wrote in between was deleted with
-- them: a newsletter subscription confirmed in that moment, or a limit that had
-- just been used.
--
-- WHAT IT ADDS
--   delete_unchanged_91ed8379(p_rows) deletes each row of a list such as
--     [{ "key": "newsletter:…", "value": { … } }]
--   that still holds this value, and answers the keys of those it deleted. If
--   another request is just writing a row, it waits and looks at the row again.
--
-- ACCESS: the server's own role only. It runs with that role's rights.
-- Safe to re-run.
-- ============================================================================

create or replace function public.delete_unchanged_91ed8379(p_rows jsonb)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  with gone as (
    delete from public.kv_store_91ed8379 store
    using jsonb_array_elements(p_rows) was
    where store.key = was ->> 'key' and store.value = was -> 'value'
    returning store.key
  )
  select coalesce(jsonb_agg(gone.key), '[]') from gone;
$$;

revoke all on function public.delete_unchanged_91ed8379(jsonb) from public, anon, authenticated;
grant execute on function public.delete_unchanged_91ed8379(jsonb) to service_role;
