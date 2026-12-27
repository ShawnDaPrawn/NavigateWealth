-- Replace a pending fund draft and advance its seen date in one transaction.
-- A delayed read cannot replace newer figures. Failed inserts leave the previous
-- draft, its identifier and the fund unchanged. Safe to run again.
create or replace function public.propose_fund_draft(
  p_fund_id uuid,
  p_input jsonb,
  p_problems text[],
  p_source text,
  p_link_was text,
  p_user_id uuid
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_date date := (p_input ->> 'factSheetDate')::date;
  v_pending public.fund_drafts%rowtype;
  v_fund public.funds%rowtype;
begin
  -- Serialize competing proposals even if there is no open row to lock yet.
  -- Take draft then fund locks in the same order as approve_fund_draft.
  perform pg_advisory_xact_lock(hashtextextended('fund_drafts:' || p_fund_id::text, 0));
  select * into v_pending from public.fund_drafts
    where fund_id = p_fund_id and state = 'open' for update;
  select * into v_fund from public.funds
    where id = p_fund_id and archived_at is null for update;
  if not found or v_date <= v_fund.fact_sheet_date then
    return 'current';
  end if;

  if v_date < v_pending.sheet_date or
     (v_date = v_pending.sheet_date and ((p_source = 'sheet' and v_pending.source = 'paste') or p_input = v_pending.input)) then
    return 'pending';
  end if;

  -- An admin may deliberately paste a correction for a dismissed month.
  if v_date < v_fund.sheet_seen_date or (p_source = 'sheet' and exists (
    select 1 from public.fund_drafts
    where fund_id = p_fund_id and state = 'dismissed' and sheet_date = v_date
  )) then
    return 'current';
  end if;

  update public.fund_drafts set state = 'replaced', decided_at = now()
    where id = v_pending.id;
  insert into public.fund_drafts (fund_id, input, sheet_date, problems, source, link_was, created_by)
    values (p_fund_id, p_input, v_date, p_problems, p_source, p_link_was, p_user_id);
  update public.funds set sheet_seen_date = v_date where id = p_fund_id;
  return 'added';
end;
$$;

revoke all on function public.propose_fund_draft(uuid, jsonb, text[], text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.propose_fund_draft(uuid, jsonb, text[], text, text, uuid)
  to service_role;
