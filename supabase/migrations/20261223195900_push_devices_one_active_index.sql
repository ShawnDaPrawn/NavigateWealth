-- Keep the original index from 20261212002215. The later push events
-- migration created an identical partial btree under a second name.
-- A busy table, a changed definition or a dependency must stop the change.
do $migration$
declare
  original oid := to_regclass('public.push_devices_last_seen_active_idx');
  duplicate_index oid := to_regclass('public.push_devices_active_last_seen_idx');
begin
  if duplicate_index is null then
    return;
  end if;
  perform set_config('lock_timeout', '2s', true);
  lock table public.push_devices in access exclusive mode;
  if not exists (
    select 1
    from pg_index kept join pg_index redundant on kept.indrelid = redundant.indrelid
    where kept.indrelid = 'public.push_devices'::regclass
      and kept.indexrelid = original
      and redundant.indexrelid = duplicate_index
      and kept.indisvalid and kept.indisready and kept.indislive
      and redundant.indisvalid and redundant.indisready and redundant.indislive
      and not redundant.indisreplident and not redundant.indisclustered
      and not redundant.indisunique and not redundant.indisexclusion
      and not kept.indisunique and not kept.indisexclusion
      and split_part(pg_get_indexdef(original), ' ON ', 2)
        = split_part(pg_get_indexdef(duplicate_index), ' ON ', 2)
  ) then
    raise exception 'Expected two equivalent active-device indexes. Check the schema before retrying.';
  end if;
  drop index public.push_devices_active_last_seen_idx restrict;
end;
$migration$;
