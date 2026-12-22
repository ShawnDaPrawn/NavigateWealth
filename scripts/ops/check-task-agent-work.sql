-- Synthetic task and vault connections. Always run as one transaction.
-- A call that writes, and the check of what it wrote, stand in separate
-- statements: one statement does not see its own writes.
begin;
set local role service_role;
do $test$
declare
  tid uuid:=gen_random_uuid();
  claude uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid();
  staff uuid:=gen_random_uuid();
  boss uuid:=gen_random_uuid();
  task_key text:='task:'||tid;
  born text:='2026-12-22T08:00:00.000Z';
  conn jsonb;
  card jsonb;
  work uuid;
  sid uuid:=gen_random_uuid();
  lid uuid;
  held uuid;
begin
  if has_table_privilege('anon','public.task_agent_work','SELECT')
    or has_table_privilege('authenticated','public.task_agent_work','SELECT')
    or has_function_privilege('anon','public.open_agent_task(uuid,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.give_task_to_agent(uuid,text,uuid,text,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.send_agent_task(uuid,uuid,text,uuid,boolean)','EXECUTE')
    then raise exception 'grants'; end if;
  conn:=jsonb_build_object('status','active','expiresAt',now()+interval '1 day','tokenHash','PRIVATE','secretHash','PRIVATE');
  insert into public.kv_store_91ed8379(key,value) values
    (task_key,jsonb_build_object('id',tid,'created_at',born,'updated_at',born,'title','Get the statement','status','new','created_by',staff)),
    ('task_checklist:'||tid,'[{"id":"a","text":"Sign in","completed":true},{"id":"b","text":"Download","completed":false}]'),
    ('task_attachments:'||tid,'[{"name":"Request.pdf","size":42,"type":"application/pdf","url":"https://PRIVATE","path":"PRIVATE"}]'),
    ('pvault-connection:'||claude,conn||jsonb_build_object('id',claude,'name','Example agent')),
    ('pvault-connection:'||other,conn||jsonb_build_object('id',other,'name','Another agent'));

  -- Giving
  if public.give_task_to_agent(tid,'other card',claude,'Do it',staff)<>'changed' then raise exception 'reused id'; end if;
  if public.give_task_to_agent(tid,born,staff,'Do it',staff)<>'agent' then raise exception 'not an agent'; end if;
  if public.agent_tasks(claude)<>'[]'::jsonb or public.open_agent_task(claude,tid) is not null then raise exception 'not given yet'; end if;
  if public.give_task_to_agent(tid,born,claude,'  Do it  ',staff)<>'ok' then raise exception 'give'; end if;
  if public.give_task_to_agent(tid,born,other,'Do it',staff)<>'busy' then raise exception 'one agent at a time'; end if;
  card:=public.task_agent_card(tid);
  work:=(card#>>'{work,id}')::uuid;
  if card#>>'{work,agentName}'<>'Example agent' or card#>>'{work,instructions}'<>'Do it' or card#>>'{work,connected}'<>'true'
    or card::text like '%PRIVATE%' or card#>'{work,openedAt}'<>'null'::jsonb then raise exception 'card %',card; end if;
  if not exists(select 1 from jsonb_array_elements(card->'agents') a where a->>'id'=claude::text and a->>'open'='1')
    then raise exception 'open count'; end if;

  -- Only its own agent reaches it
  if public.agent_tasks(other)<>'[]'::jsonb or public.open_agent_task(other,tid) is not null
    or public.add_agent_note(other,tid,'x',false) or public.send_agent_task(other,tid,'x',boss,false) is not null
    then raise exception 'isolation'; end if;
  if jsonb_array_length(public.agent_tasks(claude))<>1 then raise exception 'queue'; end if;
  card:=public.open_agent_task(claude,tid);
  if card#>>'{task,title}'<>'Get the statement' or card#>>'{checklist,1,done}'<>'false' or card#>>'{checklist,0,done}'<>'true'
    or card#>>'{files,0,name}'<>'Request.pdf' or card::text like '%PRIVATE%' then raise exception 'whole card %',card; end if;
  if public.task_agent_card(tid)#>'{work,openedAt}'='null'::jsonb then raise exception 'opened'; end if;

  -- Notes, previewed and saved
  if not public.add_agent_note(claude,tid,'Found it',true) then raise exception 'note preview'; end if;
  if exists(select 1 from public.task_activity where task_id=tid::text and kind='update') then raise exception 'note preview saved'; end if;
  if not public.add_agent_note(claude,tid,'Found it',false) or public.open_agent_task(claude,tid)#>>'{notes,0,by}'<>'Example agent (agent)'
    then raise exception 'note'; end if;

  -- Waiting pauses it
  update public.kv_store_91ed8379 set value=value||'{"status":"waiting_client"}' where key=task_key;
  if public.agent_tasks(claude)<>'[]'::jsonb or public.add_agent_note(claude,tid,'x',false) then raise exception 'waiting'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"in_progress"}' where key=task_key;
  if jsonb_array_length(public.agent_tasks(claude))<>1 then raise exception 'resumed'; end if;

  -- Sending for review: previewed, then once only
  card:=public.send_agent_task(claude,tid,'Done it',boss,true);
  if card<>'{"sent":false,"unticked":1}'::jsonb or (select value->>'status' from public.kv_store_91ed8379 where key=task_key)<>'in_progress'
    then raise exception 'send preview'; end if;
  if public.send_agent_task(claude,tid,repeat('x',501),boss,false) is not null then raise exception 'summary length'; end if;
  card:=public.send_agent_task(claude,tid,'Done it',boss,false);
  if card->>'sent'<>'true' then raise exception 'send'; end if;
  select value into card from public.kv_store_91ed8379 where key=task_key;
  if card->>'status'<>'awaiting_approval' or card->>'reviewer_id'<>boss::text or card->>'waiting_reason'<>'Done it'
    or card->>'updated_at'=born then raise exception 'in review %',card; end if;
  if public.send_agent_task(claude,tid,'Again',boss,false) is not null or public.open_agent_task(claude,tid) is not null
    or public.stop_agent_task(tid,work,staff) then raise exception 'it is the reviewer''s now'; end if;
  if not exists(select 1 from jsonb_array_elements(public.task_history_page(tid::text,born,null)) h
    where h->>'kind'='status' and h->>'authorName'='Example agent (agent)') then raise exception 'history names the agent'; end if;

  -- Sent back: the agent's again, unread
  update public.kv_store_91ed8379 set value=value||'{"status":"in_progress"}' where key=task_key;
  card:=public.agent_tasks(claude);
  if card#>>'{0,opened}'<>'false' or card#>>'{0,sent_back_at}' is null then raise exception 'sent back %',card; end if;
  -- No reviewer worked out: whoever gave it
  perform public.send_agent_task(claude,tid,'Fixed',null,false);
  if (select value->>'reviewer_id' from public.kv_store_91ed8379 where key=task_key)<>staff::text then raise exception 'reviewer fallback'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"completed"}' where key=task_key;
  if (select state from public.task_agent_work where id=work)<>'done' then raise exception 'approved'; end if;
  -- Reopened work is not picked up by the agent on its own
  update public.kv_store_91ed8379 set value=value||'{"status":"in_progress"}' where key=task_key;
  if public.agent_tasks(claude)<>'[]'::jsonb then raise exception 'reopened'; end if;

  -- Taking it back
  if public.give_task_to_agent(tid,born,claude,'Again',staff)<>'ok' then raise exception 'give again'; end if;
  work:=(public.task_agent_card(tid)#>>'{work,id}')::uuid;
  if public.stop_agent_task(gen_random_uuid(),work,staff) or not public.stop_agent_task(tid,work,staff) or public.stop_agent_task(tid,work,staff)
    then raise exception 'stop'; end if;
  if public.add_agent_note(claude,tid,'x',false) or public.agent_tasks(claude)<>'[]'::jsonb then raise exception 'stopped'; end if;

  -- A person finishes it, archives it or deletes it
  perform public.give_task_to_agent(tid,born,claude,'Again',staff);
  update public.kv_store_91ed8379 set value=value||'{"status":"awaiting_approval"}' where key=task_key;
  update public.kv_store_91ed8379 set value=value||'{"status":"in_progress"}' where key=task_key;
  if public.agent_tasks(claude)<>'[]'::jsonb then raise exception 'a person finished it'; end if;
  perform public.give_task_to_agent(tid,born,claude,'Again',staff);
  update public.kv_store_91ed8379 set value=value||'{"status":"archived"}' where key=task_key;
  if exists(select 1 from public.task_agent_work where task_id=tid and state in ('given','review')) then raise exception 'archived'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"new"}' where key=task_key;

  -- An agent that lost its connection is not offered, and its card says so
  perform public.give_task_to_agent(tid,born,claude,'Again',staff);
  update public.kv_store_91ed8379 set value=value||'{"status":"revoked"}' where key='pvault-connection:'||claude;
  card:=public.task_agent_card(tid);
  if card#>>'{work,connected}'<>'false' or exists(select 1 from jsonb_array_elements(card->'agents') a where a->>'id'=claude::text)
    then raise exception 'revoked'; end if;
  delete from public.kv_store_91ed8379 where key=task_key;
  if exists(select 1 from public.task_agent_work where task_id=tid and state in ('given','review')) then raise exception 'deleted'; end if;

  -- One worker at a time: an outside agent or Vasco, whichever came first.
  tid:=gen_random_uuid();
  insert into public.kv_store_91ed8379(key,value) values
    ('task:'||tid,jsonb_build_object('id',tid,'created_at',born,'updated_at',born,'title','Draft it','status','new'));
  insert into public.operating_manual_revisions values(sid,1,'published','{"title":"Procedure","serviceId":null,"agentIds":[],"vasco":true}',staff,now());
  if public.set_task_skill(tid,born,sid,1,null,false,staff)<>'ok' then raise exception 'link a skill'; end if;
  lid:=(public.get_task_skill(tid)#>>'{link,id}')::uuid;
  if public.give_task_to_agent(tid,born,other,'Do it',staff)<>'ok' then raise exception 'give a linked card'; end if;
  if public.start_task_agent(tid,lid,born,null,'Draft it',true,staff) is not null then raise exception 'Vasco joined an agent'; end if;
  work:=(public.task_agent_card(tid)#>>'{work,id}')::uuid;
  if not public.stop_agent_task(tid,work,staff) then raise exception 'take it back'; end if;
  if public.start_task_agent(tid,lid,born,null,'Draft it',true,staff) is null then raise exception 'Vasco alone'; end if;
  if public.give_task_to_agent(tid,born,other,'Do it',staff)<>'busy' then raise exception 'an agent joined Vasco'; end if;

  -- Fifty older cards on hold do not hide the one the agent can work on.
  for n in 1..51 loop
    held:=gen_random_uuid();
    insert into public.kv_store_91ed8379(key,value) values
      ('task:'||held,jsonb_build_object('id',held,'created_at',born,'updated_at',born,'title','Card '||n,'status','new'));
    if public.give_task_to_agent(held,born,other,'Do it',staff)<>'ok' then raise exception 'give many'; end if;
    if n<=50 then update public.kv_store_91ed8379 set value=value||'{"status":"waiting_client"}' where key='task:'||held; end if;
  end loop;
  card:=public.agent_tasks(other);
  if jsonb_array_length(card)<>1 or card#>>'{0,id}'<>held::text then raise exception 'cards on hold hide newer ones'; end if;
end;
$test$;
rollback;
