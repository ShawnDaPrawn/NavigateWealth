-- ============================================================================
-- funds — the fact sheet's link and the fund's returns (portal redesign, slice 6a)
-- ============================================================================
--
-- WHY: the client report shows each fund's returns, and the monthly refresh
-- (slice 6b) reads each fund's fact sheet from where its manager publishes
-- it. Both are kept with the fund, beside the figures from the same sheet.
--
-- fact_sheet_url is a public https link, written by the funds function after
-- `parseFundInput` (src/shared/funds/fund.ts) has checked it. The table
-- repeats the scheme and the length.
--
-- Returns are in percent after fees, at fact_sheet_date: one year, and
-- annualised over three, five and ten. From -100 (everything lost) to 200; a
-- larger number is a typing mistake. Null where the sheet gives none.
--
-- Access is unchanged: RLS on, no policies, service_role only.
-- ============================================================================

alter table public.funds
  add column if not exists fact_sheet_url text
    check (fact_sheet_url is null or (char_length(fact_sheet_url) <= 500 and fact_sheet_url like 'https://%')),
  add column if not exists return_1y numeric(7, 3)
    check (return_1y is null or return_1y between -100 and 200),
  add column if not exists return_3y numeric(7, 3)
    check (return_3y is null or return_3y between -100 and 200),
  add column if not exists return_5y numeric(7, 3)
    check (return_5y is null or return_5y between -100 and 200),
  add column if not exists return_10y numeric(7, 3)
    check (return_10y is null or return_10y between -100 and 200);

comment on column public.funds.fact_sheet_url is
  'Where the fund''s fact sheet is published: a public https link. The monthly refresh reads it.';
comment on column public.funds.return_1y is
  'Return over one year to fact_sheet_date, in percent after fees.';
comment on column public.funds.return_3y is
  'Return a year over three years to fact_sheet_date, in percent after fees.';
comment on column public.funds.return_5y is
  'Return a year over five years to fact_sheet_date, in percent after fees.';
comment on column public.funds.return_10y is
  'Return a year over ten years to fact_sheet_date, in percent after fees.';
