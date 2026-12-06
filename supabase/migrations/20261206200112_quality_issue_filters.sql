-- ============================================================================
-- Issue filters — reports the practice has chosen not to store
-- ============================================================================
--
-- WHY THIS EXISTS
-- Some browser errors are not ours to fix: a browser extension, a blocked
-- third-party script, one page already known to be broken. Until now the only
-- way to stop one being filed was a code change to the built-in noise rules.
-- An admin can now add a rule on the Issues screen; a browser report that
-- matches one is dropped before it becomes an issue or an event, and the rule
-- counts what it dropped.
--
-- The rules are an entity with a lifecycle and a counter, so they are a table
-- and not a key in the key-value store (docs/GUIDELINES.md §21).
--
-- WHAT IT ADDS
--   quality_issue_filters                one row per rule: which part of a
--                                        report to look in, the text to look
--                                        for, a note, who added it, and how
--                                        many reports it has dropped.
--   record_quality_issue_filter_drop()   adds one to a rule's counter in a
--                                        single statement, so two reports
--                                        dropped at once are both counted.
--
-- RLS is on with no policies and every grant is to service_role: only the
-- Edge Function reads or writes it. The table is small by construction (the
-- function refuses a 26th rule), so it needs no index beyond its keys.
-- `created_by` is the admin's user id. It is not sent to the screen.
-- ============================================================================

create table if not exists public.quality_issue_filters (
  id uuid primary key default gen_random_uuid(),
  field text not null check (field in ('message', 'page', 'browser')),
  value text not null check (char_length(btrim(value)) between 4 and 200),
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid,
  dropped bigint not null default 0 check (dropped >= 0),
  last_dropped_at timestamptz
);

comment on table public.quality_issue_filters is
  'Rules set on the Issues screen. A browser error report that matches one is dropped before it is stored. Read and written by the Edge Function only.';

-- The same text in the same field is one rule, whatever its case.
create unique index if not exists quality_issue_filters_field_value_key
  on public.quality_issue_filters (field, lower(btrim(value)));

alter table public.quality_issue_filters enable row level security;
revoke all on table public.quality_issue_filters from public, anon, authenticated;
grant select, insert, update, delete on table public.quality_issue_filters to service_role;

create or replace function public.record_quality_issue_filter_drop(p_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.quality_issue_filters
  set dropped = dropped + 1,
      last_dropped_at = now()
  where id = p_id;
$$;

revoke all on function public.record_quality_issue_filter_drop(uuid)
  from public, anon, authenticated;
grant execute on function public.record_quality_issue_filter_drop(uuid) to service_role;
