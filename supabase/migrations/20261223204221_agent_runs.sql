-- How an agent runs, for the people who give it cards: which tool it is, how
-- often it runs (`runs`, set under Agent Hub -> Agents) and when it last
-- checked its tasks.

-- Notes a call on the agent's connection. It changes only the times: rewriting
-- the whole record could put back a switch a super admin had just turned off.
create or replace function public.touch_agent(p_agent uuid,p_tasks boolean)
returns void language sql volatile security invoker set search_path='' as $$
  update public.kv_store_91ed8379 k
    set value=k.value||jsonb_build_object('lastUsed',t.at)
      ||case when p_tasks then jsonb_build_object('tasksCheckedAt',t.at) else '{}'::jsonb end
  from (select to_char(clock_timestamp() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at) t
  where k.key='pvault-connection:'||p_agent::text and k.value->>'status'<>'revoked';
$$;

revoke all on function public.touch_agent(uuid,boolean) from public,anon,authenticated;
grant execute on function public.touch_agent(uuid,boolean) to service_role;

create or replace function public.task_agent_card(p_task uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'agents',coalesce((select jsonb_agg(jsonb_build_object('id',a.agent,'name',a.label,'open',a.open,
        'tool',k.value->>'tool','runs',left(k.value->>'runs',120),'checkedAt',k.value->>'tasksCheckedAt')
      order by a.label) from public.task_agents() a
        join public.kv_store_91ed8379 k on k.key='pvault-connection:'||a.agent::text),'[]'::jsonb),
    'work',(select jsonb_build_object('id',w.id,'agentId',w.agent_id,'agentName',w.agent_name,
        'instructions',w.instructions,'givenBy',w.given_by,'givenAt',w.given_at,'state',w.state,
        'openedAt',w.opened_at,'sentBackAt',w.sent_back_at,
        'question',w.question,'askedAt',w.asked_at,'answeredAt',w.answered_at,'changedAt',w.changed_at,
        'connected',exists(select 1 from public.task_agents() a where a.agent=w.agent_id))
      from public.task_agent_work w
      where w.task_id=p_task and w.task_created=coalesce(t.value->>'created_at',t.value->>'createdAt')
        and w.state<>'stopped'
      order by w.given_at desc limit 1))
  from public.kv_store_91ed8379 t
  where t.key='task:'||p_task::text and t.value->>'id'=p_task::text;
$$;
