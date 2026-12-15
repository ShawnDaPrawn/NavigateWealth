-- Start from the exact saved card. Serialise with start_task_agent and
-- advance_task_agent. A timestamp change would revoke a live delegation.
create function public.start_task_work(p_task uuid, p_created text, p_updated text)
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
  if exists(
    select 1 from public.task_skill_links l join public.task_agent_runs r on r.link_id=l.id
    where l.task_id=p_task and l.task_created_at=p_created and l.unlinked_at is null
      and r.state not in ('cancelled','completed')
  ) then return t; end if;

  update public.kv_store_91ed8379 set value=(value-'completedAt')||jsonb_build_object(
    'status','in_progress','updated_at',clock_timestamp(),'completed_at',null)
    where key='task:'||p_task::text returning value into t;
  return t;
end;
$$;
revoke all on function public.start_task_work(uuid,text,text) from public,anon,authenticated;
grant execute on function public.start_task_work(uuid,text,text) to service_role;
