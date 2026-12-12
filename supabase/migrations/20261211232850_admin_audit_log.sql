-- ============================================================================
-- admin_audit_log — the audit trail of everything staff do in the admin
-- ============================================================================
--
-- WHY: the audit trail lived in the key-value table under `audit:admin:*`.
-- Three things were wrong with that.
--
--   1. Every read loaded the whole namespace and kept the newest 200, so
--      nothing older could be opened, searched or exported.
--   2. The nightly key-value cleanup deletes `audit:*` rows after 365 days,
--      while the screen said the log was kept for compliance.
--   3. An entry carried a role ("admin"), not a person.
--
-- GUIDELINES §21.1 puts any record a regulator may ask for in a real table.
--
-- APPEND-ONLY. service_role holds SELECT and INSERT only, and a trigger
-- refuses UPDATE, DELETE and TRUNCATE for every role, the owner included. A
-- correction is a new entry. Removing rows on purpose (see the locked module's
-- README) means disabling the trigger in a migration that says why.
--
-- RESTRICTED ENTRIES. `restricted = true` marks an entry that must never be
-- shown on the audit trail screen or in its export. The three read functions
-- below are the only readers and every one of them filters it out, so the
-- rule lives in the database and not in a query a route could get wrong.
-- Entries whose actor is a client are kept but not shown either: the audit
-- trail is the record of what staff, connected agents and scheduled jobs did.
--
-- Access: RLS on, no policies; service_role only. The Edge Function writes
-- rows and reads through the functions.
-- ============================================================================

create table public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  actor_id text not null,
  actor_type text not null check (actor_type in ('staff', 'service', 'system', 'client')),
  actor_role text not null,
  actor_name text,
  category text not null,
  action text not null,
  summary text not null,
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  entity_type text,
  entity_id text,
  metadata jsonb,
  route text,
  request_id text,
  restricted boolean not null default false,
  legacy_key text
);

comment on table public.admin_audit_log is
  'Audit trail of staff, connected-agent and scheduled actions in the admin. Append-only: a trigger refuses UPDATE, DELETE and TRUNCATE. Written by AdminAuditService in the Edge Function, read through admin_audit_page / admin_audit_actors / admin_audit_summary, which never return restricted rows.';
comment on column public.admin_audit_log.actor_name is
  'The staff member''s name when the entry was written. A snapshot, so the entry still names them after their profile changes.';
comment on column public.admin_audit_log.restricted is
  'True for entries that must never appear on the audit trail screen or in its export.';
comment on column public.admin_audit_log.legacy_key is
  'The key-value key (audit:admin:...) an entry was copied from. Makes the copy repeatable.';

create index if not exists admin_audit_log_occurred_at_idx
  on public.admin_audit_log (occurred_at desc, id desc);
create index if not exists admin_audit_log_actor_idx
  on public.admin_audit_log (actor_id, occurred_at desc);
create index if not exists admin_audit_log_category_idx
  on public.admin_audit_log (category, occurred_at desc);
create index if not exists admin_audit_log_entity_idx
  on public.admin_audit_log (entity_type, entity_id, occurred_at desc)
  where entity_id is not null;
create unique index if not exists admin_audit_log_legacy_key_uidx
  on public.admin_audit_log (legacy_key)
  where legacy_key is not null;

alter table public.admin_audit_log enable row level security;
revoke all on table public.admin_audit_log from public, anon, authenticated;
revoke all on table public.admin_audit_log from service_role;
grant select, insert on table public.admin_audit_log to service_role;

-- ----------------------------------------------------------------------------
-- Append-only
-- ----------------------------------------------------------------------------
create or replace function public.admin_audit_log_refuse_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'admin_audit_log is append-only: % is not allowed', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

revoke all on function public.admin_audit_log_refuse_change() from public, anon, authenticated;

create trigger admin_audit_log_no_update_or_delete
  before update or delete on public.admin_audit_log
  for each row execute function public.admin_audit_log_refuse_change();

create trigger admin_audit_log_no_truncate
  before truncate on public.admin_audit_log
  for each statement execute function public.admin_audit_log_refuse_change();

-- ----------------------------------------------------------------------------
-- One page of the audit trail, newest first, with the total that matches.
-- ----------------------------------------------------------------------------
create or replace function public.admin_audit_page(
  p_search text default null,
  p_category text default null,
  p_severity text default null,
  p_actor_id text default null,
  p_entity_type text default null,
  p_entity_id text default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  occurred_at timestamptz,
  actor_id text,
  actor_type text,
  actor_role text,
  actor_name text,
  category text,
  action text,
  summary text,
  severity text,
  entity_type text,
  entity_id text,
  metadata jsonb,
  route text,
  request_id text,
  total_count bigint
)
language sql
stable
set search_path = ''
as $$
  with needle as (
    -- The search is a plain "contains": escape the LIKE wildcards.
    select case
      when p_search is null or btrim(p_search) = '' then null
      else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
    end as pattern
  ),
  matched as (
    select l.*
    from public.admin_audit_log l, needle n
    where l.restricted = false
      and l.actor_type <> 'client'
      and (p_category is null or l.category = p_category)
      and (p_severity is null or l.severity = p_severity)
      and (p_actor_id is null or l.actor_id = p_actor_id)
      and (p_entity_type is null or l.entity_type = p_entity_type)
      and (p_entity_id is null or l.entity_id = p_entity_id)
      and (p_from is null or l.occurred_at >= p_from)
      and (p_to is null or l.occurred_at < p_to)
      and (
        n.pattern is null
        or l.summary ilike n.pattern
        or l.action ilike n.pattern
        or coalesce(l.actor_name, '') ilike n.pattern
        or coalesce(l.entity_type, '') ilike n.pattern
        or coalesce(l.entity_id, '') ilike n.pattern
      )
  )
  select
    m.id, m.occurred_at, m.actor_id, m.actor_type, m.actor_role, m.actor_name,
    m.category, m.action, m.summary, m.severity, m.entity_type, m.entity_id,
    m.metadata, m.route, m.request_id,
    count(*) over () as total_count
  from matched m
  order by m.occurred_at desc, m.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- ----------------------------------------------------------------------------
-- Everyone who appears on the audit trail, for the "person" filter.
-- ----------------------------------------------------------------------------
create or replace function public.admin_audit_actors()
returns table (
  actor_id text,
  actor_type text,
  actor_role text,
  actor_name text,
  entries bigint,
  last_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select
    l.actor_id,
    (array_agg(l.actor_type order by l.occurred_at desc))[1] as actor_type,
    (array_agg(l.actor_role order by l.occurred_at desc))[1] as actor_role,
    (array_agg(l.actor_name order by l.occurred_at desc) filter (where l.actor_name is not null))[1]
      as actor_name,
    count(*) as entries,
    max(l.occurred_at) as last_at
  from public.admin_audit_log l
  where l.restricted = false
    and l.actor_type <> 'client'
  group by l.actor_id
  order by count(*) desc, l.actor_id
$$;

-- ----------------------------------------------------------------------------
-- Entries per category since a point in time.
-- ----------------------------------------------------------------------------
create or replace function public.admin_audit_summary(p_since timestamptz)
returns table (category text, entries bigint)
language sql
stable
set search_path = ''
as $$
  select l.category, count(*) as entries
  from public.admin_audit_log l
  where l.restricted = false
    and l.actor_type <> 'client'
    and l.occurred_at >= p_since
  group by l.category
$$;

revoke all on function public.admin_audit_page(
  text, text, text, text, text, text, timestamptz, timestamptz, integer, integer
) from public, anon, authenticated;
revoke all on function public.admin_audit_actors() from public, anon, authenticated;
revoke all on function public.admin_audit_summary(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_audit_page(
  text, text, text, text, text, text, timestamptz, timestamptz, integer, integer
) to service_role;
grant execute on function public.admin_audit_actors() to service_role;
grant execute on function public.admin_audit_summary(timestamptz) to service_role;

-- ----------------------------------------------------------------------------
-- Copy the existing entries across.
--
-- Repeatable: `legacy_key` is unique, so a second run adds only entries the
-- old code wrote after the first. It is run once more after the Edge Function
-- that writes to this table is deployed.
--
-- The actor's name comes from their staff record. 626 older entries were
-- written with the actor "system" and the role "admin" (article publish,
-- update and delete); nobody is named on those and nobody can be.
--
-- The locked module's entries are copied as restricted.
-- ----------------------------------------------------------------------------
insert into public.admin_audit_log (
  occurred_at, actor_id, actor_type, actor_role, actor_name, category, action,
  summary, severity, entity_type, entity_id, metadata, restricted, legacy_key
)
select
  (k.value ->> 'timestamp')::timestamptz,
  coalesce(nullif(k.value ->> 'actorId', ''), 'unknown'),
  case
    when k.value ->> 'actorRole' = 'client' then 'client'
    when k.value ->> 'actorRole' = 'service'
      or (k.value ->> 'actorId') ~ '^(connection|agent|api):' then 'service'
    when k.value ->> 'actorRole' = 'system'
      or (k.value ->> 'actorId') in ('scheduled', 'cron') then 'system'
    else 'staff'
  end,
  coalesce(nullif(k.value ->> 'actorRole', ''), 'unknown'),
  nullif(btrim(concat_ws(' ', p.value ->> 'firstName', p.value ->> 'lastName')), ''),
  coalesce(nullif(k.value ->> 'category', ''), 'system'),
  coalesce(nullif(k.value ->> 'action', ''), 'unknown'),
  coalesce(nullif(k.value ->> 'summary', ''), k.value ->> 'action', 'Action recorded'),
  case
    when k.value ->> 'severity' in ('info', 'warning', 'critical') then k.value ->> 'severity'
    else 'info'
  end,
  nullif(k.value ->> 'entityType', ''),
  nullif(k.value ->> 'entityId', ''),
  case when jsonb_typeof(k.value -> 'metadata') = 'object' then k.value -> 'metadata' end,
  (
    coalesce(k.value ->> 'entityType', '') in
      ('refund_cluster', 'refund_entity', 'refund_manager', 'treasury', 'issuing')
    or coalesce(k.value ->> 'action', '') ~ '^(refund_|treasury_|issuing_)'
  ),
  k.key
from public.kv_store_91ed8379 k
left join public.kv_store_91ed8379 p
  on p.key = 'personnel:profile:' || (k.value ->> 'actorId')
where k.key like 'audit:admin:%'
  and jsonb_typeof(k.value) = 'object'
  and (k.value ->> 'timestamp') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}'
on conflict (legacy_key) where legacy_key is not null do nothing;
