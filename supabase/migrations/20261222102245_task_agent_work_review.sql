-- Two corrections to 20261222090951 (task_agent_work), from its review.

-- An outside agent and Vasco never work on one card at the same time. Giving the
-- card already refuses while Vasco is drafting; this is the other way round.
create or replace function public.start_task_agent(p_task uuid,p_link uuid,p_stamp text,p_agent uuid,p_brief text,p_auto boolean,p_actor uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  new_id uuid;
  label text;
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task::text for update;
  if not found or (p_auto and p_agent is not null) then return null; end if;
  if exists(select 1 from public.task_agent_work where task_id=p_task and state in ('given','review')) then return null; end if;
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

-- The 50 oldest cards the agent can work on now. Cards on hold are left out
-- before counting, so they never hide a newer one.
create or replace function public.agent_tasks(p_agent uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',w.task_id,'title',w.task->>'title','priority',coalesce(w.task->>'priority','medium'),
      'due',left(coalesce(w.task->>'due_date',w.task->>'dueDate'),10),'given_at',w.given_at,
      'opened',w.opened_at is not null,'sent_back_at',w.sent_back_at)) order by w.changed_at),'[]'::jsonb)
  from (select a.*,t.value as task from public.task_agent_work a
    join public.kv_store_91ed8379 t on t.key='task:'||a.task_id::text
      and coalesce(t.value->>'created_at',t.value->>'createdAt')=a.task_created
    where a.agent_id=p_agent and a.state='given' and coalesce(t.value->>'status','new') in ('new','in_progress')
    order by a.changed_at limit 50) w;
$$;
