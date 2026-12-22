-- An agent whose tasks a super admin switched off (Agent Hub -> Agents -> Change)
-- is not offered a card, and a card it already has says that it cannot work on it.
-- Agents connected before the switch have no value and keep their tasks.
create or replace function public.task_agents()
returns table(agent uuid,label text,open bigint)
language sql stable security invoker set search_path='' as $$
  select (k.value->>'id')::uuid,left(k.value->>'name',80),
    (select count(*) from public.task_agent_work w
      where w.agent_id=(k.value->>'id')::uuid and w.state='given')
  from public.kv_store_91ed8379 k
  where k.key like 'pvault-connection:%' and k.key='pvault-connection:'||(k.value->>'id')
    and k.value->>'status'='active' and nullif(btrim(k.value->>'name'),'') is not null
    and coalesce(k.value->>'tasks','work')<>'off'
    and (k.value->>'expiresAt')::timestamptz>statement_timestamp()
  order by 2;
$$;
