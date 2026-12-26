-- ============================================================================
-- fund_drafts — new figures wait for the owner's approval
-- ============================================================================
--
-- WHY: the owner decided on 2026-12-26 that a fund's new monthly figures go
-- live only after they approve them, because the figures will be on the public
-- "Our Funds" page. Until now the monthly refresh saved a reading that passed
-- its checks straight onto the fund.
--
-- WHAT IT ADDS
--   fund_drafts: figures read from a fact sheet, or pasted in by an admin,
--   that are waiting. `input` is the fund as it would be saved (FundInput in
--   src/shared/funds/fund.ts); `problems` says what looks wrong, and an empty
--   list means the figures are ready. One open draft a fund: newer figures
--   replace the ones still waiting. A decided draft keeps who decided and when.
--
--   funds.sheet_seen_date: the newest fact sheet already read for the fund,
--   approved or not, so the refresh does not read the same sheet again while
--   its figures wait.
--
--   'waiting' as a result of the refresh's look (fact_sheet_check).
--
-- Access: RLS on, no policies; service_role only. The `funds` Edge Function
-- lets admins read and add drafts and only a super admin decide them.
-- Safe to re-run: IF NOT EXISTS, and the check is dropped before it is added.
-- ============================================================================

create table if not exists public.fund_drafts (
  id uuid primary key default gen_random_uuid(),
  fund_id uuid not null references public.funds (id) on delete cascade,
  input jsonb not null check (jsonb_typeof(input) = 'object'),
  sheet_date date not null,
  problems text[] not null default '{}',
  source text not null check (source in ('sheet', 'paste')),
  state text not null default 'open'
    check (state in ('open', 'replaced', 'approved', 'dismissed')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null
);

comment on table public.fund_drafts is
  'New figures for a fund, waiting for a super admin to approve them. Written by the funds Edge Function.';
comment on column public.fund_drafts.input is
  'The fund as it would be saved: FundInput in src/shared/funds/fund.ts. Checked again on approval.';
comment on column public.fund_drafts.problems is
  'What looks wrong with the figures, in words. Empty means they are ready to approve.';
comment on column public.fund_drafts.source is
  'sheet: read from the fund''s linked fact sheet by the monthly refresh. paste: pasted in by an admin.';

create unique index if not exists fund_drafts_open_idx
  on public.fund_drafts (fund_id)
  where state = 'open';
create index if not exists fund_drafts_fund_idx on public.fund_drafts (fund_id);
create index if not exists fund_drafts_created_by_idx on public.fund_drafts (created_by);
create index if not exists fund_drafts_decided_by_idx on public.fund_drafts (decided_by);

alter table public.fund_drafts enable row level security;
revoke all on table public.fund_drafts from public, anon, authenticated;
grant select, insert, update on table public.fund_drafts to service_role;

alter table public.funds add column if not exists sheet_seen_date date;
comment on column public.funds.sheet_seen_date is
  'The date of the newest fact sheet already read for this fund, whether or not its figures were approved.';

alter table public.funds drop constraint if exists funds_fact_sheet_check_check;
alter table public.funds add constraint funds_fact_sheet_check_check
  check (
    fact_sheet_check is null
    or fact_sheet_check in ('updated', 'waiting', 'current', 'held', 'failed')
  );
