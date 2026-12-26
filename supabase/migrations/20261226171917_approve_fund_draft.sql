-- ============================================================================
-- approve_fund_draft — approving figures is one step
-- ============================================================================
--
-- WHY: approving saved the figures onto the fund and then marked the draft
-- decided, in two writes. A draft that was turned down or replaced between
-- them still reached the library.
--
-- WHAT IT ADDS
--   approve_fund_draft(): locks the draft, and only while it is still open
--   saves the fund and marks the draft approved, in one transaction. Answers
--   'approved'; 'gone' when the draft was no longer open; or 'changed' when
--   the fund was edited since it was read, or archived. The last two write
--   nothing. `p_fund` is a row of `funds` by column name; only the columns
--   the library's own save writes are taken from it.
--
--   fund_drafts.link_was: the fund's fact sheet link when the figures were
--   put up. An approved draft may move the link on (to the newer month's
--   sheet), but not over a link an admin has corrected since.
--
-- Access: service_role only, like the tables. Safe to re-run.
-- ============================================================================

alter table public.fund_drafts add column if not exists link_was text;
comment on column public.fund_drafts.link_was is
  'The fund''s fact sheet link when these figures were put up. If it has changed since, approving keeps the fund''s.';

create or replace function public.approve_fund_draft(
  p_draft_id uuid,
  p_fund jsonb,
  p_seen_updated_at timestamptz,
  p_user_id uuid
)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_fund_id uuid;
begin
  select d.fund_id into v_fund_id
    from public.fund_drafts d
    where d.id = p_draft_id and d.state = 'open'
    for update;
  if not found then
    return 'gone';
  end if;

  update public.funds f
    set name = r.name,
        name_key = r.name_key,
        manager = r.manager,
        asisa_category = r.asisa_category,
        isin = r.isin,
        share_class = r.share_class,
        currency = r.currency,
        inception_date = r.inception_date,
        equity = r.equity,
        bonds = r.bonds,
        property = r.property,
        cash = r.cash,
        other = r.other,
        offshore = r.offshore,
        annual_cost = r.annual_cost,
        fact_sheet_date = r.fact_sheet_date,
        fact_sheet_url = r.fact_sheet_url,
        return_1y = r.return_1y,
        return_3y = r.return_3y,
        return_5y = r.return_5y,
        return_10y = r.return_10y,
        return_since_inception = r.return_since_inception,
        updated_at = now(),
        updated_by = p_user_id
    from jsonb_populate_record(null::public.funds, p_fund) r
    where f.id = v_fund_id
      and f.updated_at = p_seen_updated_at
      and f.archived_at is null;
  if not found then
    return 'changed';
  end if;

  update public.fund_drafts
    set state = 'approved', decided_at = now(), decided_by = p_user_id
    where id = p_draft_id;
  return 'approved';
end;
$$;

comment on function public.approve_fund_draft(uuid, jsonb, timestamptz, uuid) is
  'Saves a waiting draft''s figures onto its fund and marks it approved, or does neither. Called by the funds Edge Function.';

revoke all on function public.approve_fund_draft(uuid, jsonb, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.approve_fund_draft(uuid, jsonb, timestamptz, uuid) to service_role;
