-- An edit or duplication of the legacy task row cannot grant procedure access.
-- Retain link history, and distinguish a deleted task from a new one with the same id.
create table if not exists public.task_skill_links (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null,
  task_created_at text not null,
  skill_id uuid not null,
  version integer not null,
  linked_by uuid not null,
  linked_at timestamptz not null default now(),
  checklist_created boolean not null,
  unlinked_by uuid,
  unlinked_at timestamptz,
  constraint task_skill_revision_fk foreign key (skill_id,version)
    references public.operating_manual_revisions(id,version),
  constraint task_skill_unlink_pair check ((unlinked_at is null) = (unlinked_by is null))
);
create unique index if not exists task_skill_active_idx
  on public.task_skill_links(task_id,task_created_at) where unlinked_at is null;
create index if not exists task_skill_revision_idx on public.task_skill_links(skill_id,version);
alter table public.task_skill_links enable row level security;
revoke all on public.task_skill_links from public, anon, authenticated, service_role;
grant select, insert, update (unlinked_at,unlinked_by) on public.task_skill_links to service_role;

create or replace function public.get_task_skill(p_task uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'open', coalesce(t.value->>'status','new') in ('new','in_progress')
        and coalesce(t.value->>'is_template', t.value->>'isTemplate','false')='false',
    'link', case when l.id is not null then jsonb_build_object(
      'id',l.id,'skillId',l.skill_id,'version',l.version,'linkedAt',l.linked_at,
      'checklistCreated',l.checklist_created,
      'skill', (select entry from public.operating_manual_search('staff','',l.skill_id) entry
                where (entry->>'version')::integer=l.version)
    ) end
  )
  from public.kv_store_91ed8379 t
  left join public.task_skill_links l on l.task_id=p_task and l.unlinked_at is null
    and l.task_created_at=coalesce(t.value->>'created_at', t.value->>'createdAt')
  where t.key='task:'||p_task::text and t.value->>'id'=p_task::text;
$$;

-- Commit the link and optional fresh checklist together. An occupied checklist, a
-- competing link, or a stale publication must leave the whole operation unchanged.
create or replace function public.set_task_skill(
  p_task uuid, p_created text, p_skill uuid, p_version integer,
  p_expected uuid, p_checklist boolean, p_actor uuid
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  t jsonb;
  release jsonb;
  items jsonb;
begin
  select value into t from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or t->>'id' is distinct from p_task::text then return 'missing'; end if;
  if p_created is null or coalesce(t->>'created_at', t->>'createdAt') is distinct from p_created
    or coalesce(t->>'status','new') not in ('new','in_progress')
    or coalesce(t->>'is_template', t->>'isTemplate','false') <> 'false'
  then return 'changed'; end if;

  if p_expected is not null then
    if p_skill is not null or p_version is not null or p_checklist then return 'changed'; end if;
    update public.task_skill_links set unlinked_by=p_actor, unlinked_at=now()
     where id=p_expected and task_id=p_task and task_created_at=p_created and unlinked_at is null;
    if not found then return 'changed'; end if;
    return 'ok';
  end if;
  if p_skill is null or p_version is null or exists (
    select 1 from public.task_skill_links where task_id=p_task and task_created_at=p_created
      and unlinked_at is null
  ) then return 'changed'; end if;
  select entry into release from public.operating_manual_search('staff','',p_skill) entry
    where (entry->>'version')::integer = p_version;
  if not found then return 'withdrawn'; end if;

  if p_checklist then
    select jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'text',s.step,'completed',false)
                     order by s.number) into items
    from jsonb_array_elements_text(release->'steps') with ordinality as s(step,number);
    if items is null then return 'withdrawn'; end if;
    insert into public.kv_store_91ed8379 as c(key,value)
      values ('task_checklist:'||p_task::text,items)
      on conflict (key) do update set value=excluded.value where c.value='[]'::jsonb;
    if not found then return 'occupied'; end if;
  end if;
  insert into public.task_skill_links(task_id,task_created_at,skill_id,version,linked_by,checklist_created)
    values (p_task,p_created,p_skill,p_version,p_actor,p_checklist);
  return 'ok';
end;
$$;
revoke all on function public.get_task_skill(uuid),
  public.set_task_skill(uuid,text,uuid,integer,uuid,boolean,uuid) from public,anon,authenticated;
grant execute on function public.get_task_skill(uuid),
  public.set_task_skill(uuid,text,uuid,integer,uuid,boolean,uuid) to service_role;
