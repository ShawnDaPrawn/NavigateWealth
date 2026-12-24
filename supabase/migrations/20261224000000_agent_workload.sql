-- To-Do slice 5c-2: how many cards each agent has, for Agent Hub → Agents, and
-- the end of the first version of drafts by Vasco (20261214110029), which was
-- never used: 20261223224923 gives Vasco a card like any other agent.

-- An agent's open cards, counted as the list on a card counts them, and when it
-- last started one. An agent that never had a card is not in it.
create function public.agent_workload()
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_object_agg(w.agent_id,jsonb_build_object('open',w.open,'startedAt',w.started)),'{}'::jsonb)
  from (select agent_id,count(*) filter (where state='given') as open,max(opened_at) as started
    from public.task_agent_work group by agent_id) w;
$$;
revoke all on function public.agent_workload() from public,anon,authenticated;
grant execute on function public.agent_workload() to service_role;

-- As before, without looking for an old draft.
create or replace function public.give_task_to_agent(
  p_task uuid,p_created text,p_agent uuid,p_instructions text,p_actor uuid
) returns text language plpgsql security invoker set search_path='' as $$
declare
  t jsonb;
  label text;
  given uuid;
begin
  select value into t from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or t->>'id' is distinct from p_task::text or p_created is null
    or coalesce(t->>'created_at',t->>'createdAt') is distinct from p_created
    or coalesce(t->>'status','new') not in ('new','in_progress')
    or coalesce(t->>'is_template',t->>'isTemplate','false')<>'false' then return 'changed'; end if;
  select a.label into label from public.task_agents() a where a.agent=p_agent;
  if not found then return 'agent'; end if;
  insert into public.task_agent_work(task_id,task_created,agent_id,agent_name,instructions,given_by)
    values(p_task,p_created,p_agent,label,btrim(p_instructions),p_actor)
    on conflict do nothing returning id into given;
  if given is null then return 'busy'; end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,body)
    values(p_task::text,p_created,p_actor::text,'assigned','Given to '||label||' (agent)');
  return 'ok';
end;
$$;

create or replace function public.start_task_work(p_task uuid, p_created text, p_updated text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  t jsonb;
begin
  select value into t from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or t->>'id' is distinct from p_task::text or p_created is null or p_updated is null
    or coalesce(t->>'created_at',t->>'createdAt') is distinct from p_created
    or coalesce(t->>'is_template',t->>'isTemplate','false') <> 'false'
    or coalesce(t->>'status','new') not in ('new','in_progress') then return null; end if;

  -- A second start may open work but must not update its stamp again.
  if t->>'status'='in_progress' then return t; end if;
  if coalesce(t->>'updated_at',t->>'updatedAt') is distinct from p_updated then return null; end if;

  update public.kv_store_91ed8379 set value=(value-'completedAt')||jsonb_build_object(
    'status','in_progress','updated_at',clock_timestamp(),'completed_at',null)
    where key='task:'||p_task::text returning value into t;
  return t;
end;
$$;

-- Nothing is lost: this stops if anyone ever made a draft the old way.
do $$ begin
  lock table public.task_agent_runs in access exclusive mode;
  if exists(select 1 from public.task_agent_runs) then
    raise exception 'task_agent_runs holds drafts: settle them first';
  end if;
end $$;

drop function public.advance_task_agent(uuid,uuid,uuid,uuid,integer,text,text,boolean);
drop function public.assigned_task_work(uuid,uuid);
drop function public.start_task_agent(uuid,uuid,text,uuid,text,boolean,uuid);
drop function public.task_agent_view(uuid,boolean);
drop function public.task_agent_options(uuid);
drop table public.task_agent_runs;
