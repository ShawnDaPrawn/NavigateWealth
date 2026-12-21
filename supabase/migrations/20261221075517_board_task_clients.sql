-- The client each open To-Do task is linked to, for the board's cards. Client
-- identifiers only: the server names a client only to staff who may open it.
-- At most 501 rows, newest link first, so the caller can say when it stopped.
create function public.board_task_clients() returns jsonb
language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',linked.task_id,'clientId',linked.client_id) order by linked.seq desc),'[]'::jsonb)
  from (
    select link.task_id,link.client_id,link.seq
    from (select distinct on (task_id,task_created) task_id,task_created,client_id,seq
      from public.task_activity where kind='client' order by task_id,task_created,seq desc) link
    join public.kv_store_91ed8379 t on t.key='task:'||link.task_id
      and coalesce(t.value->>'created_at',t.value->>'createdAt')=link.task_created
    where link.client_id is not null and coalesce(t.value->>'status','new')<>'archived'
      and coalesce(t.value->>'is_template',t.value->>'isTemplate','false')='false'
    order by link.seq desc limit 501
  ) linked;
$$;
revoke all on function public.board_task_clients() from public,anon,authenticated;
grant execute on function public.board_task_clients() to service_role;
