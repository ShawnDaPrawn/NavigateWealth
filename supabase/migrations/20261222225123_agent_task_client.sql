-- The client linked to a card an agent is working on, for get_task_client on the
-- Agent Hub. Null when the card is not that agent's, or is no longer. It gives
-- identifiers only: the server decides, from the person who gave the card,
-- whether the agent may read that client (vault-task-client.ts).
create function public.agent_task_client(p_agent uuid,p_task uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  w public.task_agent_work;
begin
  w:=public.agent_task_lock(p_agent,p_task);
  if w.id is null then return null; end if;
  return jsonb_build_object('givenBy',w.given_by,
    'clientId',public.current_task_client(p_task::text)->>'clientId');
end;
$$;

revoke all on function public.agent_task_client(uuid,uuid) from public,anon,authenticated;
grant execute on function public.agent_task_client(uuid,uuid) to service_role;
