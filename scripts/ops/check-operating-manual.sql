-- After the operating_manual_revisions migration, run the whole file in one session.
-- A failing assertion aborts the transaction. All example revisions are discarded.
begin;
set local role service_role;
do $test$
declare
  ref uuid := gen_random_uuid();
  publisher uuid := gen_random_uuid();
  agent uuid := gen_random_uuid();
  content jsonb := jsonb_build_object('title','Example Alpha','category','Process','whenToUse','Before Beta',
    'steps',array['Step 1'],'vasco',true,'agentIds',array[agent],'serviceId','ag');
  row_data jsonb;
begin
  if has_table_privilege('authenticated','public.operating_manual_revisions','SELECT') or
    has_table_privilege('anon','public.operating_manual_revisions','INSERT') or
    has_function_privilege('authenticated','public.operating_manual_search(text,text,uuid,integer,uuid,text[],text)','EXECUTE') or
    has_function_privilege('anon','public.operating_manual_search(text,text,uuid,integer,uuid,text[],text)','EXECUTE') or
    has_table_privilege('service_role','public.operating_manual_revisions','UPDATE') then
    raise exception 'role grants';
  end if;
  insert into public.operating_manual_revisions values(ref,1,'draft',content,publisher,now());
  if exists(select from public.operating_manual_search('staff','',ref)) then raise exception 'draft leaked'; end if;
  insert into public.operating_manual_revisions values(ref,2,'published',content,publisher,now());
  insert into public.operating_manual_revisions values(ref,3,'draft',content||'{"title":"Draft only"}',publisher,now());
  select * into row_data from public.operating_manual_search('vasco','Beta alpha',ref);
  if row_data->>'version' is distinct from '2' or row_data ? 'agentIds' then raise exception 'vasco projection'; end if;
  select * into row_data from public.operating_manual_search('editor','',ref);
  if row_data->>'version' is distinct from '3' or row_data->>'publishedVersion' is distinct from '2' then raise exception 'editor view'; end if;
  if not exists(select from public.operating_manual_search('agent','',ref,0,agent,array['ag'])) or
     exists(select from public.operating_manual_search('agent','',ref,0,agent,array['other'])) or
     exists(select from public.operating_manual_search('agent','',ref,0,agent,array['ag'],'other')) or
     exists(select from public.operating_manual_search('agent','',ref,0,gen_random_uuid(),null)) then raise exception 'access scope'; end if;
  insert into public.operating_manual_revisions values(ref,4,'published',content||'{"title":"Changed","vasco":false,"agentIds":[]}',publisher,now());
  if exists(select from public.operating_manual_search('vasco','',ref)) or
     exists(select from public.operating_manual_search('agent','',ref,0,agent,null)) or
     exists(select from public.operating_manual_search('staff','Alpha',ref)) then raise exception 'revocation'; end if;
  insert into public.operating_manual_revisions values(ref,5,'suspended',content,publisher,now());
  if exists(select from public.operating_manual_search('staff','',ref)) then raise exception 'suspended'; end if;
  begin
    insert into public.operating_manual_revisions values(ref,5,'published',content,publisher,now());
    raise exception 'concurrent write';
  exception when unique_violation then null;
  end;
end;
$test$;
rollback;
