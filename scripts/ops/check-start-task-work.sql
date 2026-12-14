-- Run as a single transaction. This exercises only fresh, synthetic rows.
begin;
set local role service_role;
do $test$
declare
  tid uuid:=gen_random_uuid();
  sid uuid:=gen_random_uuid();
  actor uuid:=gen_random_uuid();
  k text:='task:'||tid;
  job uuid;
  lid uuid;
  t jsonb;
  waiting text;
begin
  if has_function_privilege('authenticated','public.start_task_work(uuid,text,text)','execute')
    or has_function_privilege('anon','public.start_task_work(uuid,text,text)','execute')
    then raise exception 'public grants'; end if;
  if public.start_task_work(tid,'a','b') is not null then raise exception 'missing'; end if;
  insert into public.kv_store_91ed8379(key,value) values(k,jsonb_build_object(
    'id',tid,'title','Test','assignee_initials','AB','status','new','created_at','a','updated_at','b'));
  if public.start_task_work(tid,'a','c') is not null or public.start_task_work(tid,'c','b') is not null
    then raise exception 'stale'; end if;
  insert into public.operating_manual_revisions values(sid,1,'published','{"title":"Test","vasco":true,"agentIds":[]}',actor,now());
  perform public.set_task_skill(tid,'a',sid,1,null,false,actor);
  lid:=(public.get_task_skill(tid)#>>'{link,id}')::uuid;
  job:=public.start_task_agent(tid,lid,'b',null,'Synthetic',false,actor);
  t:=public.start_task_work(tid,'a','b');
  if job is null or t->>'status' is distinct from 'new' or t->>'updated_at' is distinct from 'b'
    or public.task_agent_view(tid,true)#>>'{run,valid}' is distinct from 'true'
    then raise exception 'invalidated delegation'; end if;
  -- A waiting task cannot be started, picked up or completed by a worker,
  -- even if the worker still knows its old revision.
  foreach waiting in array array['waiting_client','waiting_provider','blocked','awaiting_approval'] loop
    update public.kv_store_91ed8379 set value=value||jsonb_build_object('status',waiting) where key=k;
    if public.start_task_work(tid,'a','b') is not null
      or exists (select 1 from public.task_agent_options(lid))
      or public.advance_task_agent(null,null,null,job,1,'claim','Test',false) is not null
      then raise exception 'active during %', waiting; end if;
  end loop;
  update public.kv_store_91ed8379 set value=value||'{"status":"new"}' where key=k;
  perform public.advance_task_agent(tid,actor,null,job,1,'cancel','Test',false);
  t:=public.start_task_work(tid,'a','b');
  if t->>'status' is distinct from 'in_progress' or t->>'assignee_initials' is distinct from 'AB'
    or t->>'updated_at'='b' or public.start_task_work(tid,'a','b') is distinct from t
    then raise exception 'start or repeat'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"completed","updated_at":"end"}' where key=k;
  if public.start_task_work(tid,'a','end') is not null then raise exception 'reopened'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"new","is_template":true}' where key=k;
  if public.start_task_work(tid,'a','end') is not null then raise exception 'template'; end if;
end;
$test$;
rollback;
