-- Link applicants to To-Do cards, not only approved clients (the owner's choice,
-- 2026-12-24). The server has offered them since then, but this function still
-- asked for an active or approved account, so it refused the link it was sent.
-- It now leaves out the same people as `eligible` in task-client.ts: closed,
-- suspended, deleted or declined. Only the client check changes. The grants on
-- the function are kept.
create or replace function public.set_task_client(p_task text,p_created text,p_actor text,p_client uuid,p_expected text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare current_link jsonb;
begin
  perform 1 from public.kv_store_91ed8379 where key='task:'||p_task and value->>'id'=p_task
    and coalesce(value->>'created_at',value->>'createdAt')=p_created
    and coalesce(value->>'status','new') in ('new','in_progress','blocked','waiting_client','waiting_provider')
    and coalesce(value->>'is_template',value->>'isTemplate','false')='false' for update;
  if not found or nullif(p_actor,'') is null then return false; end if;
  current_link:=public.current_task_client(p_task);
  if (current_link->>'revision') is distinct from p_expected then return false; end if;
  if (current_link->>'clientId') is not distinct from p_client::text then return true; end if;
  if p_client is not null and not exists (
    select 1 from public.kv_store_91ed8379 p
    left join public.kv_store_91ed8379 s on s.key='security:'||p_client::text
    left join public.kv_store_91ed8379 a
      on a.key='application:'||coalesce(p.value->>'applicationId',p.value->>'application_id')
    where p.key='user_profile:'||p_client::text||':personal_info'
      and coalesce(lower(p.value->>'accountStatus'),'') not in ('closed','suspended','rejected','declined')
      and coalesce(lower(p.value->>'applicationStatus'),'') not in ('rejected','declined')
      and coalesce(lower(a.value->>'status'),'') not in ('rejected','declined')
      and coalesce(s.value->>'deleted','false')='false' and coalesce(s.value->>'suspended','false')='false'
      and not exists (select 1 from public.kv_store_91ed8379 where key='personnel:profile:'||p_client::text)
  ) then return false; end if;
  insert into public.task_activity(task_id,task_created,actor_id,kind,client_id,body)
  values(p_task,p_created,p_actor,'client',p_client,case when p_client is null then 'Client unlinked'
    when current_link->>'clientId' is null then 'Client linked' else 'Client link changed' end);
  return true;
end;
$$;
