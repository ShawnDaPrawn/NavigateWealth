-- To-Do slice 5c-2: how many cards each agent has, for Agent Hub → Agents.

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
