-- Synthetic task, revision and vault connection. Always run as one transaction.
begin;
set local role service_role;
do $test$
declare
  tid uuid:=gen_random_uuid();
  sid uuid:=gen_random_uuid();
  agent uuid:=gen_random_uuid();
  actor uuid:=gen_random_uuid();
  task_key text:='task:'||tid;
  conn_key text:='pvault-connection:'||agent;
  doc jsonb:=jsonb_build_object('title','Procedure','serviceId','demo','agentIds',jsonb_build_array(agent),'vasco',true);
  lid uuid;
  job uuid;
  result jsonb;
begin
  if has_table_privilege('authenticated','public.task_agent_runs','SELECT')
    or has_function_privilege('anon','public.assigned_task_work(uuid,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.advance_task_agent(uuid,uuid,uuid,uuid,int,text,text,bool)','EXECUTE')
    then raise exception 'grants'; end if;
  insert into public.kv_store_91ed8379(key,value) values
    (task_key,jsonb_build_object('id',tid,'created_at','a','updated_at','a','title','PRIVATE','status','new')),
    (conn_key,jsonb_build_object('id',agent,'name','Example','status','active','expiresAt',now()+interval '1 day',
      'tokenHash','PRIVATE','serviceIds',jsonb_build_array('demo')));
  insert into public.operating_manual_revisions values(sid,1,'published',doc,actor,now());
  if public.set_task_skill(tid,'a',sid,1,null,false,actor)<>'ok' then raise exception 'link'; end if;
  lid:=(public.get_task_skill(tid)#>>'{link,id}')::uuid;
  if public.task_agent_view(tid,false)->'agents'<>'[]'::jsonb
    or public.task_agent_view(tid,true)#>>'{agents,0,id}' is distinct from agent::text
    or public.start_task_agent(tid,lid,'a',actor,'Unassigned',false,actor) is not null
    or public.start_task_agent(tid,lid,'a',agent,'External auto',true,actor) is not null
    or public.start_task_agent(tid,lid,'b',agent,'Wrong version',false,actor) is not null
    then raise exception 'assignment'; end if;
  job:=public.start_task_agent(tid,lid,'a',agent,'Work brief',false,actor);
  select v into result from public.assigned_task_work(agent,null) v;
  if job is null or result->>'runId' is distinct from job::text or result::text like '%PRIVATE%'
    or result->'skill' ? 'agentIds' or exists(select from public.assigned_task_work(actor,null))
    or public.start_task_agent(tid,lid,'a',null,'Duplicate',false,actor) is not null
    or public.advance_task_agent(null,null,actor,job,1,'claim','Wrong agent',false) is not null
    or public.advance_task_agent(null,null,agent,job,1,'submit','Unclaimed',false) is not null
    or public.advance_task_agent(null,null,agent,job,1,'claim','Test',true) is distinct from 2
    or public.advance_task_agent(null,null,agent,job,1,'claim','Reading',false) is distinct from 2
    then raise exception 'isolation / preview'; end if;
  if public.advance_task_agent(null,null,agent,job,1,'claim','Replay',false) is not null
    or public.advance_task_agent(null,null,agent,job,2,'progress','In progress',false) is distinct from 3
    then raise exception 'replay'; end if;
  update public.kv_store_91ed8379 set value=value||'{"serviceIds":[]}' where key=conn_key;
  if exists(select from public.assigned_task_work(agent,null))
    or public.advance_task_agent(null,null,agent,job,3,'submit','Out of scope',false) is not null
    then raise exception 'service'; end if;
  update public.kv_store_91ed8379 set value=value||'{"serviceIds":null,"status":"paused"}' where key=conn_key;
  if exists(select from public.assigned_task_work(agent,null)) then raise exception 'pause'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"active","expiresAt":"2020-01-01"}' where key=conn_key;
  if exists(select from public.assigned_task_work(agent,null)) then raise exception 'expired'; end if;
  update public.kv_store_91ed8379 set value=value||'{"expiresAt":"2099-01-01"}' where key=conn_key;
  if public.advance_task_agent(null,null,agent,job,3,'submit','Draft',false) is distinct from 4
    or public.advance_task_agent(null,null,agent,job,4,'approve','Self approval',false) is not null
    then raise exception 'submit'; end if;
  result:=public.task_agent_view(tid,false);
  if result#>>'{run,state}' is distinct from 'review' or result::text like '%actorId%'
    or public.advance_task_agent(tid,actor,null,job,4,'approve','Checked',false) is distinct from 5
    then raise exception 'approval'; end if;
  if public.get_task_skill(tid)->>'open'<>'false' then raise exception 'closure'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"new","updated_at":"b"}' where key=task_key;
  job:=public.start_task_agent(tid,lid,'b',null,'Internal',true,actor);
  if public.advance_task_agent(null,null,null,job,1,'claim','Reading',false) is distinct from 2
    then raise exception 'Vasco'; end if;
  update public.kv_store_91ed8379 set value=value||'{"updated_at":"c"}' where key=task_key;
  if public.advance_task_agent(null,null,null,job,2,'submit','Stale',false) is not null
    or public.advance_task_agent(tid,actor,null,job,2,'cancel','Edited',false) is distinct from 3
    then raise exception 'changed task'; end if;
  insert into public.kv_store_91ed8379(key,value) values('task_checklist:'||tid,'[{"completed":false}]');
  job:=public.start_task_agent(tid,lid,'c',null,'Internal',true,actor);
  perform public.advance_task_agent(null,null,null,job,1,'claim','Reading',false);
  perform public.advance_task_agent(null,null,null,job,2,'submit','Prepared',false);
  if public.task_agent_view(tid,true)#>>'{run,state}' is distinct from 'review' then raise exception 'checklist'; end if;
  perform public.advance_task_agent(tid,actor,null,job,3,'cancel','Cancelled',false);
  update public.kv_store_91ed8379 set value='[]' where key='task_checklist:'||tid;
  job:=public.start_task_agent(tid,lid,'c',null,'Internal',true,actor);
  perform public.advance_task_agent(null,null,null,job,1,'claim','Reading',false);
  perform public.advance_task_agent(null,null,null,job,2,'submit','Internal document',false);
  if public.task_agent_view(tid,true)#>>'{run,state}' is distinct from 'completed'
    or public.get_task_skill(tid)->>'open'<>'false' then raise exception 'auto-complete'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"new","updated_at":"d"}' where key=task_key;
  job:=public.start_task_agent(tid,lid,'d',agent,'Internal',false,actor);
  insert into public.operating_manual_revisions values(sid,2,'suspended',doc,actor,now());
  if job is null or exists(select from public.assigned_task_work(agent,null))
    or public.advance_task_agent(null,null,agent,job,1,'claim','Withdrawn',false) is not null
    then raise exception 'suspension'; end if;
end;
$test$;
rollback;
