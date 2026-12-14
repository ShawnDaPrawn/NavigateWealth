-- Only a super admin can delegate through the Edge Function. Every read and
-- transition rechecks the publication and the specific connection's current scope.
create table public.task_agent_runs (
  id uuid primary key default gen_random_uuid(),
  link_id uuid not null references public.task_skill_links(id),
  task_stamp text not null,
  started_at timestamptz not null default clock_timestamp(),
  started_by uuid not null,
  agent_id uuid,
  agent_name text not null,
  brief text not null check (length(brief) between 1 and 1200),
  auto_complete boolean not null check (not auto_complete or agent_id is null),
  state text not null default 'queued' check (state in ('queued','working','review','blocked','completed','cancelled')),
  revision int not null default 1,
  events jsonb not null check (revision=jsonb_array_length(events) and revision between 1 and 100)
);
create index task_agent_history_idx on public.task_agent_runs(link_id,started_at desc);
create unique index task_agent_active_idx on public.task_agent_runs(link_id)
  where state not in ('cancelled','completed');
create index task_agent_queue_idx on public.task_agent_runs(agent_id,started_at)
  where state in ('queued','working');
alter table public.task_agent_runs enable row level security;
revoke all on public.task_agent_runs from public,anon,authenticated,service_role;
grant select,insert,update (state,revision,events) on public.task_agent_runs to service_role;

-- A null agent is the internal worker. Never return the vault row or its hashes.
create function public.task_agent_options(p_link uuid)
returns table(agent uuid,label text,skill jsonb,stamp text)
language sql stable security invoker set search_path='' as $$
  with current_skill as (
    select m.skill as grants, t.value as task, public.get_task_skill(l.task_id) as v
    from public.task_skill_links l
    join public.operating_manual_revisions m on (m.id,m.version)=(l.skill_id,l.version)
    join public.kv_store_91ed8379 t on t.key='task:'||l.task_id::text
    where l.id=p_link and l.unlinked_at is null and not exists
      (select 1 from public.kv_store_91ed8379 where key='pvault-settings:global' and value->>'aiPaused'='true')
  )
  select a.agent,a.label,c.v#>'{link,skill}', coalesce(c.task->>'updated_at',c.task->>'updatedAt')
  from current_skill c cross join lateral (
    select null::uuid as agent,'Vasco' as label where c.grants->'vasco'='true'::jsonb
    union all
    select (k.value->>'id')::uuid,k.value->>'name'
    from jsonb_array_elements_text(c.grants->'agentIds') g(id)
    join public.kv_store_91ed8379 k on k.key='pvault-connection:'||g.id
    where k.value->>'id'=g.id and k.value->>'status'='active'
      and (k.value->>'expiresAt')::timestamptz>statement_timestamp()
      and (c.grants->>'serviceId' is null or k.value->'serviceIds'='null'::jsonb
        or k.value->'serviceIds' ? (c.grants->>'serviceId'))
  ) a
  where c.v->>'open'='true' and c.v#>>'{link,id}'=p_link::text
    and c.v#>>'{link,skill,id}' is not null and (c.task->>'status' in ('new','in_progress') or c.task->>'updated_at' is not null);
$$;

create function public.task_agent_view(p_task uuid,p_manage boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  with link as (select (public.get_task_skill(p_task)#>>'{link,id}')::uuid as id),
  choices as (select o.* from link l cross join lateral public.task_agent_options(l.id) o)
  select jsonb_build_object(
    'vasco', p_manage and exists(select 1 from choices where agent is null),
    'agents',coalesce((select jsonb_agg(jsonb_build_object('id',agent,'name',label) order by label)
      from choices where p_manage and agent is not null),'[]'::jsonb),
    'run',(select jsonb_build_object(
      'id',r.id,'linkId',r.link_id,'revision',r.revision,'state',r.state,'agentId',r.agent_id,
      'agentName',r.agent_name,'brief',r.brief,'autoComplete',r.auto_complete,
      'valid',exists(select 1 from choices where agent is not distinct from r.agent_id and stamp=r.task_stamp),
      'events',(select jsonb_agg(e-'actorId' order by n) from jsonb_array_elements(r.events) with ordinality a(e,n))
    ) from public.task_agent_runs r join link l on r.link_id=l.id order by started_at desc limit 1)
  );
$$;

create function public.start_task_agent(p_task uuid,p_link uuid,p_stamp text,p_agent uuid,p_brief text,p_auto boolean,p_actor uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  new_id uuid;
  label text;
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or (p_auto and p_agent is not null) then return null; end if;
  select o.label into label from public.task_skill_links l cross join lateral public.task_agent_options(l.id) o
    where l.id=p_link and l.task_id=p_task and o.agent is not distinct from p_agent and o.stamp=p_stamp;
  if not found then return null; end if;
  insert into public.task_agent_runs(link_id,task_stamp,started_by,agent_id,agent_name,brief,auto_complete,events)
    values(p_link,p_stamp,p_actor,p_agent,label,p_brief,p_auto,jsonb_build_array(jsonb_build_object(
      'at',clock_timestamp(),'actor','Super admin','actorId',p_actor,'action','start','note','Assigned to '||label)))
    on conflict do nothing returning id into new_id;
  return new_id;
end;
$$;

-- For MCP the authenticated connection is mandatory. Vasco may fetch one specific run only.
create function public.assigned_task_work(p_agent uuid,p_run uuid)
returns setof jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('runId',r.id,'revision',r.revision,'state',r.state,'brief',r.brief,'skill',o.skill)
  from public.task_agent_runs r cross join lateral public.task_agent_options(r.link_id) o
  where r.state in ('queued','working') and o.stamp=r.task_stamp
    and (p_agent is not null or p_run is not null) and (p_run is null or p_run=r.id)
    and r.agent_id is not distinct from p_agent and o.agent is not distinct from p_agent
  order by (r.state='queued') desc,r.started_at limit 10;
$$;

-- Identity is supplied only by the server. A revision is a single-use action token.
-- Staff can stop stale work. No other operation can revive a stale assignment.
create function public.advance_task_agent(p_task uuid,p_staff uuid,p_agent uuid,p_run uuid,
  p_revision int,p_action text,p_note text,p_preview boolean)
returns integer language plpgsql security invoker set search_path='' as $$
declare
  tid uuid;
  r public.task_agent_runs;
  next_state text;
  stamp timestamptz:=clock_timestamp();
begin
  select l.task_id into tid from public.task_agent_runs j join public.task_skill_links l on l.id=j.link_id where j.id=p_run;
  if not found then return null; end if;
  perform 1 from public.kv_store_91ed8379 where key='task:'||tid::text for update;
  if not found then return null; end if;
  select * into r from public.task_agent_runs where id=p_run for update;
  if r.revision is distinct from p_revision or r.state in ('cancelled','completed')
     or (public.get_task_skill(tid)#>>'{link,id}') is distinct from r.link_id::text
     or coalesce(length(btrim(p_note)),0) not between 1 and 4000 then return null; end if;
  if p_staff is not null then
    if p_task is distinct from tid or p_agent is not null then return null; end if;
    next_state:=case when p_action='cancel' then 'cancelled'
                     when p_action='approve' and r.state='review' then 'completed' end;
  else
    if p_task is not null or p_agent is distinct from r.agent_id then return null; end if;
    next_state:=case when p_action='claim' and r.state='queued' then 'working'
      when p_action='progress' and r.state='working' and r.revision<98 then 'working'
      when p_action='block' and r.state='working' then 'blocked'
      when p_action='submit' and r.state='working' then 'review' end;
  end if;
  if next_state is null or (next_state<>'cancelled' and not exists (
    select 1 from public.task_agent_options(r.link_id) o where o.agent is not distinct from r.agent_id and o.stamp=r.task_stamp
  )) then return null; end if;
  if p_preview is not false then return r.revision+1; end if;
  -- A draft can be the entire task only by advance opt-in, never with unchecked steps.
  if next_state='review' and r.auto_complete and not exists(
    select 1 from public.kv_store_91ed8379 c cross join lateral jsonb_array_elements(c.value) step
      where c.key='task_checklist:'||tid::text and step->'completed' is distinct from 'true'::jsonb
  ) then next_state:='completed'; end if;
  if next_state='completed' then
    update public.kv_store_91ed8379 set value=value||jsonb_build_object(
      'status','completed','completed_at',stamp,'updated_at',stamp)
      where key='task:'||tid::text;
  end if;
  update public.task_agent_runs set state=next_state,revision=revision+1,
    events=events||jsonb_build_array(jsonb_build_object('action',p_action,'note',p_note,'at',stamp,
      'actorId',coalesce(p_staff,p_agent),'actor',case when p_staff is null then r.agent_name else 'Super admin' end))
    where id=p_run;
  return r.revision+1;
end;
$$;

revoke all on function public.task_agent_options(uuid),public.task_agent_view(uuid,boolean),
 public.start_task_agent(uuid,uuid,text,uuid,text,boolean,uuid),public.assigned_task_work(uuid,uuid),
 public.advance_task_agent(uuid,uuid,uuid,uuid,integer,text,text,boolean) from public,anon,authenticated;
grant execute on function public.task_agent_options(uuid),public.task_agent_view(uuid,boolean),
 public.start_task_agent(uuid,uuid,text,uuid,text,boolean,uuid),public.assigned_task_work(uuid,uuid),
 public.advance_task_agent(uuid,uuid,uuid,uuid,integer,text,text,boolean) to service_role;
