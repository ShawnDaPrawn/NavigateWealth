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
  client uuid:=gen_random_uuid();
  task_key text:='task:'||tid;
  born text:='2026-12-22T08:00:00.000Z';
  conn jsonb;
  card jsonb;
  made jsonb;
  list jsonb;
  work uuid;
  sid uuid:=gen_random_uuid();
  lid uuid;
  held uuid;
  vasco uuid;
  n_open bigint;
begin
  if has_table_privilege('anon','public.task_agent_work','SELECT')
    or has_table_privilege('authenticated','public.task_agent_work','SELECT')
    or has_function_privilege('anon','public.open_agent_task(uuid,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.give_task_to_agent(uuid,text,uuid,text,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.send_agent_task(uuid,uuid,text,uuid,boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.save_task_checklist(text,jsonb,jsonb,text)','EXECUTE')
    or has_function_privilege('authenticated','public.answer_agent_task(uuid,uuid,timestamptz,text,uuid,text)','EXECUTE')
    or has_function_privilege('anon','public.board_task_agents()','EXECUTE')
    or has_function_privilege('anon','public.use_agent_upload(text)','EXECUTE')
    or has_function_privilege('authenticated','public.add_task_file(text,jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.agent_task_file(uuid,uuid,text)','EXECUTE')
    or has_function_privilege('anon','public.agent_task_client(uuid,uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.agent_task_client(uuid,uuid)','EXECUTE')
    or has_function_privilege('anon','public.touch_agent(uuid,boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.touch_agent(uuid,boolean)','EXECUTE')
    or has_function_privilege('anon','public.claim_vasco_task(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.agent_workload()','EXECUTE')
    or has_function_privilege('anon','public.check_new_card(uuid,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.check_new_card(uuid,text,text)','EXECUTE')
    or has_function_privilege('anon','public.create_agent_card(uuid,jsonb,jsonb,boolean,integer,boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.create_agent_card(uuid,jsonb,jsonb,boolean,integer,boolean)','EXECUTE')
    or has_function_privilege('authenticated','public.claim_vasco_task(uuid)','EXECUTE')
    or has_function_privilege('authenticated','public.finish_vasco_task(uuid,timestamptz,text,text,uuid)','EXECUTE')
    or has_table_privilege('authenticated','public.task_agent_uploads','SELECT')
    then raise exception 'grants'; end if;
  conn:=jsonb_build_object('status','active','expiresAt',now()+interval '1 day','tokenHash','PRIVATE','secretHash','PRIVATE');
  insert into public.kv_store_91ed8379(key,value) values
    (task_key,jsonb_build_object('id',tid,'created_at',born,'updated_at',born,'title','Get the statement','status','new','created_by',staff)),
    ('task_checklist:'||tid,'[{"id":"a","text":"Sign in","completed":true},{"id":"b","text":"Download","completed":false}]'),
    ('task_attachments:'||tid,'[{"id":"f1","name":"Request.pdf","size":42,"type":"application/pdf","url":"https://PRIVATE","path":"PRIVATE"}]'),
    ('pvault-connection:'||claude,conn||jsonb_build_object('id',claude,'name','Example agent')),
    ('pvault-connection:'||other,conn||jsonb_build_object('id',other,'name','Another agent'));

  -- Giving
  if public.give_task_to_agent(tid,'other card',claude,'Do it',staff)<>'changed' then raise exception 'reused id'; end if;
  if public.give_task_to_agent(tid,born,staff,'Do it',staff)<>'agent' then raise exception 'not an agent'; end if;
  update public.kv_store_91ed8379 set value=value||'{"tasks":"off"}' where key='pvault-connection:'||claude;
  if public.give_task_to_agent(tid,born,claude,'Do it',staff)<>'agent' then raise exception 'tasks switched off'; end if;
  update public.kv_store_91ed8379 set value=value||'{"tasks":"work"}' where key='pvault-connection:'||claude;
  if public.agent_tasks(claude)<>'[]'::jsonb or public.open_agent_task(claude,tid) is not null then raise exception 'not given yet'; end if;
  if public.give_task_to_agent(tid,born,claude,'  Do it  ',staff)<>'ok' then raise exception 'give'; end if;
  if public.give_task_to_agent(tid,born,other,'Do it',staff)<>'busy' then raise exception 'one agent at a time'; end if;
  card:=public.task_agent_card(tid);
  work:=(card#>>'{work,id}')::uuid;
  if card#>>'{work,agentName}'<>'Example agent' or card#>>'{work,instructions}'<>'Do it' or card#>>'{work,connected}'<>'true'
    or card::text like '%PRIVATE%' or card#>'{work,openedAt}'<>'null'::jsonb then raise exception 'card %',card; end if;
  if not exists(select 1 from jsonb_array_elements(card->'agents') a where a->>'id'=claude::text and a->>'open'='1')
    then raise exception 'open count'; end if;
  update public.kv_store_91ed8379 set value=value||'{"tasks":"off"}' where key='pvault-connection:'||claude;
  if public.task_agent_card(tid)#>>'{work,connected}'<>'false' then raise exception 'switched off while it has a card'; end if;
  update public.kv_store_91ed8379 set value=value-'tasks' where key='pvault-connection:'||claude;
  if public.task_agent_card(tid)#>>'{work,connected}'<>'true' then raise exception 'connected before the switch'; end if;

  -- How an agent runs, and when it last looked, beside its name
  update public.kv_store_91ed8379 set value=value||'{"tool":"claude","runs":"Every hour","passwords":"ask"}' where key='pvault-connection:'||claude;
  perform public.touch_agent(claude,false);
  select value into conn from public.kv_store_91ed8379 where key='pvault-connection:'||claude;
  if conn->>'lastUsed' !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$' or abs(extract(epoch from (conn->>'lastUsed')::timestamptz-now()))>60
    or conn ? 'tasksCheckedAt' or conn->>'passwords'<>'ask' or conn->>'tokenHash'<>'PRIVATE' then raise exception 'touched %',conn; end if;
  perform public.touch_agent(claude,true);
  select a into card from jsonb_array_elements(public.task_agent_card(tid)->'agents') a where a->>'id'=claude::text;
  if card->>'tool'<>'claude' or card->>'runs'<>'Every hour' or (card->>'checkedAt')::timestamptz is null
    or card ? 'passwords' or card::text like '%PRIVATE%' then raise exception 'how it runs %',card; end if;
  select a into card from jsonb_array_elements(public.task_agent_card(tid)->'agents') a where a->>'id'=other::text;
  if card->>'runs' is not null or card->>'checkedAt' is not null then raise exception 'no schedule %',card; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"revoked","lastUsed":null}' where key='pvault-connection:'||other;
  perform public.touch_agent(other,true);
  if (select value->>'lastUsed' is not null or value ? 'tasksCheckedAt' from public.kv_store_91ed8379 where key='pvault-connection:'||other)
    then raise exception 'touched a disconnected agent'; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"active"}' where key='pvault-connection:'||other;

  -- Only its own agent reaches it
  if public.agent_tasks(other)<>'[]'::jsonb or public.open_agent_task(other,tid) is not null
    or public.add_agent_note(other,tid,'x',false) or public.send_agent_task(other,tid,'x',boss,false) is not null
    then raise exception 'isolation'; end if;
  if jsonb_array_length(public.agent_tasks(claude))<>1 then raise exception 'queue'; end if;
  card:=public.open_agent_task(claude,tid);
  if card#>>'{task,title}'<>'Get the statement' or card#>>'{checklist,1,done}'<>'false' or card#>>'{checklist,0,done}'<>'true'
    or card#>>'{files,0,name}'<>'Request.pdf' or card#>>'{files,0,id}' is distinct from 'f1' or card::text like '%PRIVATE%' then raise exception 'whole card %',card; end if;
  if public.task_agent_card(tid)#>'{work,openedAt}'='null'::jsonb then raise exception 'opened'; end if;

  -- Notes, previewed and saved
  if not public.add_agent_note(claude,tid,'Found it',true) then raise exception 'note preview'; end if;
  if exists(select 1 from public.task_activity where task_id=tid::text and kind='update') then raise exception 'note preview saved'; end if;
  if not public.add_agent_note(claude,tid,'Found it',false) or public.open_agent_task(claude,tid)#>>'{notes,0,by}'<>'Example agent (agent)'
    then raise exception 'note'; end if;

  -- Ticking: the agent's own name and time, never a person's tick undone by it.
  update public.kv_store_91ed8379 set value='[{"id":"a","text":"Sign in","completed":true,"done_by":"Example Person"},{"id":"b","text":"Download","completed":false}]' where key='task_checklist:'||tid;
  if public.tick_agent_step(other,tid,'b',true,false) is not null then raise exception 'tick isolation'; end if;
  if public.tick_agent_step(claude,tid,'zz',true,false)->>'result'<>'no_step' then raise exception 'no such step'; end if;
  if public.tick_agent_step(claude,tid,'a',false,false)->>'result'<>'not_yours' then raise exception 'a person''s tick'; end if;
  if public.tick_agent_step(claude,tid,'b',true,true)<>'{"result":"ok","done":2,"total":2}'::jsonb then raise exception 'tick preview'; end if;
  if (select value#>>'{1,completed}' from public.kv_store_91ed8379 where key='task_checklist:'||tid)<>'false' then raise exception 'tick preview saved'; end if;
  perform public.tick_agent_step(claude,tid,'b',true,false);
  select value into list from public.kv_store_91ed8379 where key='task_checklist:'||tid;
  if list#>>'{1,completed}'<>'true' or list#>>'{1,done_by}'<>'Example agent (agent)' or list#>>'{1,done_at}' is null
    or list#>>'{0,done_by}'<>'Example Person' then raise exception 'tick'; end if;
  -- A person's save: refused on an old list, and it never says who ticked what.
  if public.save_task_checklist(tid::text,'[]','[{"id":"a","text":"Sign in","completed":true},{"id":"b","text":"Download","completed":false}]','Example Person') is not null
    then raise exception 'old list'; end if;
  card:=public.save_task_checklist(tid::text,'[{"id":"b","text":"Download","completed":true,"done_by":"Forged"},{"id":"a","text":"Sign in","completed":false,"done_by":"Forged"},{"id":"c","text":"File it","completed":true,"done_by":"Forged"}]',list,'Second Person');
  if card#>>'{0,done_by}'<>'Example agent (agent)' or card#>'{0,done_at}'<>list#>'{1,done_at}' or card->1 ? 'done_by'
    or card#>>'{0,done_by_id}' is distinct from claude::text or card->2 ? 'done_by_id'
    or card#>>'{2,done_by}'<>'Second Person' then raise exception 'who ticked'; end if;
  if public.tick_agent_step(claude,tid,'b',false,false)->>'done'<>'1' then raise exception 'untick'; end if;
  if (select value->0 ? 'done_by' from public.kv_store_91ed8379 where key='task_checklist:'||tid) then raise exception 'unticked by nobody'; end if;
  if public.save_task_checklist(gen_random_uuid()::text,'[]',null,'Example Person') is not null then raise exception 'no task'; end if;
  update public.kv_store_91ed8379 set value='[{"id":"a","text":"Sign in","completed":true},{"id":"b","text":"Download","completed":false}]' where key='task_checklist:'||tid;
  -- Help: one open question, answered by a person who has seen it.
  if (select a->>'state' from jsonb_array_elements(public.board_task_agents()) a where a->>'task'=tid::text)<>'working' then raise exception 'board working'; end if;
  if public.ask_agent_help(other,tid,'Which one?',false) or not public.ask_agent_help(claude,tid,'Which one?',true)
    then raise exception 'ask preview'; end if;
  if public.task_agent_card(tid)#>>'{work,question}' is not null then raise exception 'ask preview saved'; end if;
  if public.ask_agent_help(claude,tid,repeat('x',1001),false) or not public.ask_agent_help(claude,tid,'Which one?',false) then raise exception 'ask'; end if;
  card:=public.task_agent_card(tid);
  if card#>>'{work,question}'<>'Which one?' or public.agent_tasks(claude)#>>'{0,asked}'<>'true'
    or (select a->>'state' from jsonb_array_elements(public.board_task_agents()) a where a->>'task'=tid::text)<>'help' then raise exception 'asked'; end if;
  if public.answer_agent_task(tid,work,now()-interval '1 day','The first',staff,'Example Person') then raise exception 'another question'; end if;
  if not public.answer_agent_task(tid,work,(card#>>'{work,askedAt}')::timestamptz,'The first',staff,'Example Person')
    or public.answer_agent_task(tid,work,(card#>>'{work,askedAt}')::timestamptz,'The second',staff,'Example Person') then raise exception 'answer'; end if;
  card:=public.agent_tasks(claude);
  if card#>>'{0,asked}'<>'false' or card#>>'{0,opened}'<>'false' or card#>>'{0,answered_at}' is null
    or (select a->>'state' from jsonb_array_elements(public.board_task_agents()) a where a->>'task'=tid::text)<>'given' then raise exception 'answered'; end if;
  card:=public.open_agent_task(claude,tid);
  if card#>>'{notes,0,text}'<>'Answer for Example agent: The first' or card#>>'{notes,0,by}'<>'Example Person'
    or card#>>'{notes,1,text}'<>'Needs help: Which one?' then raise exception 'question and answer in the history'; end if;
  perform public.ask_agent_help(claude,tid,'And now?',false);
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
  if public.task_agent_card(tid)#>>'{work,question}' is not null
    or (select a->>'state' from jsonb_array_elements(public.board_task_agents()) a where a->>'task'=tid::text)<>'review' then raise exception 'board review'; end if;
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
  if (select a->>'state' from jsonb_array_elements(public.board_task_agents()) a where a->>'task'=tid::text)<>'done' then raise exception 'board done'; end if;
  -- Reopened work is not picked up by the agent on its own
  update public.kv_store_91ed8379 set value=value||'{"status":"in_progress"}' where key=task_key;
  if public.agent_tasks(claude)<>'[]'::jsonb or public.task_agent_card(tid)->'work'<>'null'::jsonb then raise exception 'reopened'; end if;

  if public.give_task_to_agent(tid,born,claude,'Again',staff)<>'ok' then raise exception 'give again'; end if;

  -- The client: only for the agent holding the card, and the one linked now.
  if public.agent_task_client(other,tid) is not null
    or public.agent_task_client(claude,tid) is distinct from jsonb_build_object('givenBy',staff,'clientId',null)
    then raise exception 'a card with no client'; end if;
  insert into public.task_activity(task_id,task_created,kind,body,client_id) values
    (tid::text,born,'client','Linked',gen_random_uuid()),(tid::text,born,'client','Linked',client),
    (tid::text,'another card with this id','client','Linked',gen_random_uuid());
  if public.agent_task_client(claude,tid)->>'clientId' is distinct from client::text
    or public.agent_task_client(other,tid) is not null then raise exception 'the client linked now'; end if;
  insert into public.task_activity(task_id,task_created,kind,body) values (tid::text,born,'client','Unlinked');
  if public.agent_task_client(claude,tid)->'clientId'<>'null'::jsonb then raise exception 'the client was unlinked'; end if;

  -- Files: only on its own card, named as added by the agent, and never its path in get_task.
  if public.agent_task_file(other,tid,'f1') is not null or public.agent_task_file(claude,tid,'f9') is distinct from '{}'::jsonb
    or public.agent_task_file(claude,tid,'f1')->>'path' is distinct from 'PRIVATE' then raise exception 'read a file'; end if;
  if public.add_agent_file(other,tid,'{"id":"f2"}',false) is not null or public.add_agent_file(claude,tid,'{"id":"f2"}',true) is distinct from 'ok'
    then raise exception 'file preview'; end if;
  if public.open_agent_upload(other,tid,repeat('a',64),'Statement.pdf') is not null
    or public.open_agent_upload(claude,tid,repeat('a',64),'Statement.pdf') is distinct from 'ok' then raise exception 'open an address'; end if;
  if public.use_agent_upload(repeat('b',64)) is not null then raise exception 'unknown address'; end if;
  if public.use_agent_upload(repeat('a',64)) is distinct from
      jsonb_build_object('agent',claude,'agentName','Example agent','task',tid,'name','Statement.pdf') then raise exception 'address'; end if;
  if public.use_agent_upload(repeat('a',64)) is not null then raise exception 'used twice'; end if;
  insert into public.task_agent_uploads
    values(repeat('c',64),(public.task_agent_card(tid)#>>'{work,id}')::uuid,'Old.pdf',now()-interval '1 second');
  if public.use_agent_upload(repeat('c',64)) is not null then raise exception 'too old'; end if;
  if public.add_agent_file(claude,tid,'{"id":"f2","name":"Statement.pdf","path":"PRIVATE","uploadedBy":"Example Person"}',false) is distinct from 'ok'
    then raise exception 'add a file'; end if;
  perform public.add_task_file(tid::text,'{"id":"f3","name":"Form.pdf","uploadedBy":"Example Person"}');
  card:=public.open_agent_task(claude,tid);
  if jsonb_array_length(card->'files')<>3 or card#>>'{files,1,added_by}' is distinct from 'Example agent (agent)'
    or card#>>'{files,2,added_by}' is distinct from 'Example Person' or card::text like '%PRIVATE%' then raise exception 'files %',card->'files'; end if;
  if public.remove_task_file(tid::text,'f9') is not null or public.remove_task_file(tid::text,'f3')->>'name' is distinct from 'Form.pdf'
    or jsonb_array_length(public.open_agent_task(claude,tid)->'files')<>2 then raise exception 'remove a file'; end if;
  perform public.add_task_file(tid::text,jsonb_build_object('id','n'||x)) from generate_series(1,48) x;
  if public.add_agent_file(claude,tid,'{"id":"f4"}',false) is distinct from 'full' or public.open_agent_upload(claude,tid,repeat('a',64),'x.pdf') is distinct from 'full'
    then raise exception 'full'; end if;
  perform public.remove_task_file(tid::text,'n'||x) from generate_series(1,48) x;
  perform public.open_agent_upload(claude,tid,repeat('a',64),'Late.pdf');

  -- Taking it back
  work:=(public.task_agent_card(tid)#>>'{work,id}')::uuid;
  perform public.tick_agent_step(claude,tid,'b',true,false);
  if public.stop_agent_task(gen_random_uuid(),work,staff) or not public.stop_agent_task(tid,work,staff) or public.stop_agent_task(tid,work,staff)
    then raise exception 'stop'; end if;
  -- Another connection with the same name has the card next. The tick is not its own.
  update public.kv_store_91ed8379 set value=value||'{"name":"Example agent"}' where key='pvault-connection:'||other;
  if public.give_task_to_agent(tid,born,other,'Again',staff)<>'ok' then raise exception 'give to a namesake'; end if;
  if public.tick_agent_step(other,tid,'b',false,false)->>'result'<>'not_yours' then raise exception 'a namesake''s tick'; end if;
  if not public.stop_agent_task(tid,(public.task_agent_card(tid)#>>'{work,id}')::uuid,staff) then raise exception 'stop the namesake'; end if;
  if public.add_agent_note(claude,tid,'x',false) or public.agent_tasks(claude)<>'[]'::jsonb
    or public.agent_task_file(claude,tid,'f1') is not null or public.agent_task_client(claude,tid) is not null
    or public.use_agent_upload(repeat('a',64)) is not null then raise exception 'stopped'; end if;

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

  -- The Agent Hub counts them as the list on a card does, those on hold too,
  -- and still counts them for an agent that is paused.
  select a.open into n_open from public.task_agents() a where a.agent=other;
  list:=public.agent_workload()->other::text;
  if n_open<>51 or list->>'open' is distinct from '51' or list->>'startedAt' is not null then raise exception 'workload % %',n_open,list; end if;
  perform public.open_agent_task(other,held);
  update public.kv_store_91ed8379 set value=value||'{"status":"paused"}' where key='pvault-connection:'||other;
  list:=public.agent_workload()->other::text;
  if list->>'open' is distinct from '51' or list->>'startedAt' is null then raise exception 'workload of a paused agent %',list; end if;
  update public.kv_store_91ed8379 set value=value||'{"status":"active"}' where key='pvault-connection:'||other;
  perform public.stop_agent_task(held,(public.task_agent_card(held)#>>'{work,id}')::uuid,staff);
  if public.agent_workload()#>>array[other::text,'open'] is distinct from '50' then raise exception 'workload after taking one back'; end if;

  -- Vasco: in the same list, unless all AI is paused. One claim, one result, always to Review.
  vasco:=public.vasco_agent();
  tid:=gen_random_uuid();
  task_key:='task:'||tid;
  insert into public.kv_store_91ed8379(key,value) values
    (task_key,jsonb_build_object('id',tid,'created_at',born,'updated_at',born,'title','Draft a reply','status','new'));
  delete from public.kv_store_91ed8379 where key='pvault-settings:global';
  insert into public.kv_store_91ed8379(key,value) values('pvault-settings:global','{"aiPaused":true}');
  if public.give_task_to_agent(tid,born,vasco,'Draft it',staff)<>'agent' then raise exception 'Vasco while AI is paused'; end if;
  update public.kv_store_91ed8379 set value='{"aiPaused":false}' where key='pvault-settings:global';
  select a into card from jsonb_array_elements(public.task_agent_card(tid)->'agents') a where a->>'id'=vasco::text;
  if card->>'name' is distinct from 'Vasco' or card->>'open' is distinct from '0' then raise exception 'Vasco in the list %',card; end if;
  if public.claim_vasco_task(tid) is not null then raise exception 'claimed before it was given'; end if;
  if public.give_task_to_agent(tid,born,vasco,'Draft it',staff)<>'ok' then raise exception 'give to Vasco'; end if;
  if public.give_task_to_agent(tid,born,other,'Do it',staff)<>'busy' then raise exception 'an agent joined Vasco''s card'; end if;
  card:=public.claim_vasco_task(tid);
  if card->>'instructions' is distinct from 'Draft it' or card#>>'{task,title}' is distinct from 'Draft a reply'
    or card->>'openedAt' is null then raise exception 'claim %',card; end if;
  if public.claim_vasco_task(tid) is not null then raise exception 'claimed twice'; end if;
  if public.task_agent_card(tid)#>>'{work,openedAt}' is distinct from card->>'openedAt' then raise exception 'working'; end if;
  -- Taken back and given again: the first draft is late, and is dropped.
  if not public.stop_agent_task(tid,(public.task_agent_card(tid)#>>'{work,id}')::uuid,staff) then raise exception 'take it back from Vasco'; end if;
  if public.finish_vasco_task(tid,(card->>'openedAt')::timestamptz,'Late','Check it',boss) then raise exception 'finished after it was taken back'; end if;
  perform public.give_task_to_agent(tid,born,vasco,'Draft it shorter',staff);
  list:=public.claim_vasco_task(tid);
  if public.finish_vasco_task(tid,(card->>'openedAt')::timestamptz,'Late','Check it',boss) then raise exception 'an old draft on new work'; end if;
  -- It asks, and goes on once someone answers.
  if not public.finish_vasco_task(tid,(list->>'openedAt')::timestamptz,null,'Which fund?',boss) then raise exception 'Vasco asks'; end if;
  card:=public.task_agent_card(tid);
  if card#>>'{work,question}' is distinct from 'Which fund?' or public.claim_vasco_task(tid) is not null then raise exception 'waiting for an answer'; end if;
  perform public.answer_agent_task(tid,(card#>>'{work,id}')::uuid,(card#>>'{work,askedAt}')::timestamptz,'The first',staff,'Example Person');
  card:=public.claim_vasco_task(tid);
  if card#>>'{notes,0,text}' is distinct from 'Answer for Vasco: The first' then raise exception 'goes on after the answer %',card; end if;
  -- A run that never came back can be taken over after five minutes.
  update public.task_agent_work set opened_at=clock_timestamp()-interval '6 minutes' where task_id=tid and state='given';
  list:=public.claim_vasco_task(tid);
  if list is null or public.finish_vasco_task(tid,(card->>'openedAt')::timestamptz,'Late','Check it',boss) then raise exception 'taken over'; end if;
  if exists(select 1 from public.task_activity where task_id=tid::text and body='Late') then raise exception 'a late draft was kept'; end if;
  if not public.finish_vasco_task(tid,(list->>'openedAt')::timestamptz,'Dear client','Check the date',boss) then raise exception 'draft'; end if;
  select value into card from public.kv_store_91ed8379 where key=task_key;
  if card->>'status'<>'awaiting_approval' or card->>'reviewer_id'<>boss::text or card->>'waiting_reason'<>'Check the date'
    then raise exception 'Vasco''s card in review %',card; end if;
  if (select count(*) from jsonb_array_elements(public.task_history_page(tid::text,born,null)) h
    where h->>'authorName'='Vasco (agent)' and (h->>'kind'='status' or h->>'text'='Dear client'))<>2 then raise exception 'history names Vasco'; end if;
  -- Sent back, it is Vasco's again.
  update public.kv_store_91ed8379 set value=value||'{"status":"in_progress"}' where key=task_key;
  if public.claim_vasco_task(tid)->>'sentBackAt' is null then raise exception 'sent back to Vasco'; end if;

  -- Cards made from an email, by create_task and by the routine before it
  insert into public.kv_store_91ed8379(key,value) values
    ('task:made-'||tid,jsonb_build_object('id','made','sort_order',7,'title','Send the form','status','completed','created_by',claude,'tags','[]'::jsonb,
      'created_at',to_char(now() at time zone 'utc','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'source',jsonb_build_object('kind','email','ref','mail-1-'||tid,'thread','talk-'||tid))),
    ('task:before-'||tid,jsonb_build_object('id','before','sort_order',-3,'title','Call back','created_by','','created_at','2026-12-01T06:00:00.000Z','tags',jsonb_build_array('email','outlook:talk-'||tid))),
    ('task:old-'||tid,jsonb_build_object('id','old','sort_order','last','title','Old one','status','new','created_by',claude,'created_at','2026-12-01T06:00:00.000Z')),
    ('task:note-'||tid,jsonb_build_object('id','note','title','A note','status','new','created_by',other,'created_at',born,'source',jsonb_build_object('kind','note','ref','mail-1-'||tid)));
  card:=public.check_new_card(claude,'mail-1-'||tid,'talk-'||tid);
  if card->>'today'<>'1' or card->>'top'<>'-3' or jsonb_array_length(card->'cards')<>2
    or card#>>'{cards,0,title}'<>'Send the form' or card#>>'{cards,0,same}'<>'true' or card#>>'{cards,0,status}'<>'completed'
    or card#>>'{cards,1,title}'<>'Call back' or card#>>'{cards,1,same}'<>'false' or card#>>'{cards,1,status}'<>'new'
    then raise exception 'cards of an email %',card; end if;
  if public.check_new_card(other,'talk-'||tid,null)#>>'{cards,0,same}'<>'true' then raise exception 'an email in an old tag'; end if;
  if public.check_new_card(claude,null,null)<>'{"today":1,"top":-3,"cards":[]}'::jsonb then raise exception 'a card with no email'; end if;

  -- Making one: looked up and saved in one step.
  made:=jsonb_build_object('id','new-'||tid,'title','Send the certificate','status','new','created_by',claude,'created_at',born,'sort_order',0,
    'source',jsonb_build_object('kind','email','ref','mail-2-'||tid,'thread','talk-'||tid));
  if public.create_agent_card(claude,made,'[]',true,50,true)->>'why'<>'checked' then raise exception 'a dry run'; end if;
  if public.create_agent_card(claude,made,'[]',true,1,false)->>'why'<>'limit' then raise exception 'the daily limit'; end if;
  card:=public.create_agent_card(claude,made,'[]',false,50,false);
  if card->>'why'<>'conversation' or jsonb_array_length(card->'cards')<>2 then raise exception 'another card in the conversation %',card; end if;
  if exists(select 1 from public.kv_store_91ed8379 where key='task:new-'||tid) then raise exception 'saved too soon'; end if;
  if public.create_agent_card(claude,made,'[{"id":"a","text":"Find it","completed":false}]',true,50,false)<>'{"made":true}'::jsonb then raise exception 'not made'; end if;
  if (select value from public.kv_store_91ed8379 where key='task:new-'||tid)<>made||'{"sort_order":-4}'
    or (select value#>>'{0,text}' from public.kv_store_91ed8379 where key='task_checklist:new-'||tid)<>'Find it' then raise exception 'the saved card'; end if;
  -- The same email again, under another ID and from another agent; then a card with no email.
  card:=public.create_agent_card(other,made||'{"id":"again"}','[]',true,50,false);
  if card->>'why'<>'same' or card#>>'{cards,0,title}'<>'Send the certificate' then raise exception 'the same email twice %',card; end if;
  made:=(made-'source')||jsonb_build_object('source',jsonb_build_object('kind','agent'));
  if public.create_agent_card(claude,made,'[]',false,50,false)->>'why'<>'same' then raise exception 'the same card twice'; end if;
  made:=made||jsonb_build_object('id','plain-'||tid);
  if public.create_agent_card(claude,made,'[]',false,50,false)<>'{"made":true}'::jsonb
    or exists(select 1 from public.kv_store_91ed8379 where key='task_checklist:plain-'||tid) then raise exception 'a card with no steps'; end if;
end;
$test$;
rollback;
