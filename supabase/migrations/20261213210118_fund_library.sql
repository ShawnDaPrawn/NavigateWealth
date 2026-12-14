-- ============================================================================
-- funds — the fund library (policy redesign, slice 4a)
-- ============================================================================
--
-- WHY: a policy's money sits in unit trusts and other funds, and the same
-- fund turns up on many policies. Each fund's asset mix, offshore share and
-- annual cost come from its fact sheet and are kept once, here, so a policy
-- only says which funds it holds and how much is in each (slice 4b), and the
-- schedule works out the look-through asset mix and the weighted cost from
-- this table. See docs/architecture/fund-library.md.
--
-- Funds are queried, searched and counted, so they are a table, not a KV key
-- (GUIDELINES §21). The shape is checked here as well as in the function
-- (`src/shared/funds/fund.ts`): percentages from 0 to 100, a cost from 0 to
-- 10, a name of 2 to 160 characters.
--
-- name_key is the name without case, spacing or punctuation, written by the
-- function. Two funds still in use may not share one; an archived fund keeps
-- its row, so policies that held it still read, and frees its name.
--
-- Access: RLS on, no policies; service_role only. The `funds` Edge Function
-- lets any signed-in user read and only admins write.
-- ============================================================================

create table if not exists public.funds (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 160),
  name_key text not null check (char_length(name_key) between 1 and 160),
  manager text check (manager is null or char_length(manager) <= 120),
  asisa_category text check (asisa_category is null or char_length(asisa_category) <= 120),
  equity numeric(6, 3) check (equity is null or equity between 0 and 100),
  bonds numeric(6, 3) check (bonds is null or bonds between 0 and 100),
  property numeric(6, 3) check (property is null or property between 0 and 100),
  cash numeric(6, 3) check (cash is null or cash between 0 and 100),
  other numeric(6, 3) check (other is null or other between 0 and 100),
  offshore numeric(6, 3) check (offshore is null or offshore between 0 and 100),
  annual_cost numeric(6, 3) check (annual_cost is null or annual_cost between 0 and 10),
  fact_sheet_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  archived_at timestamptz
);

comment on table public.funds is
  'The fund library: each fund''s asset mix, offshore share and annual cost from its latest fact sheet. Written by the funds Edge Function.';
comment on column public.funds.name_key is
  'The name in lower case with punctuation and spacing collapsed (fundNameKey in src/shared/funds/fund.ts). Unique among funds not archived.';
comment on column public.funds.offshore is
  'Share held offshore, in percent, across the asset classes rather than one of them.';
comment on column public.funds.annual_cost is
  'Total annual cost in percent: the TIC, or the TER where no TIC is published.';
comment on column public.funds.fact_sheet_date is
  'The date of the fact sheet the figures come from. Older than six months reads as out of date.';

create unique index if not exists funds_name_key_active_idx
  on public.funds (name_key)
  where archived_at is null;
create index if not exists funds_created_by_idx on public.funds (created_by);
create index if not exists funds_updated_by_idx on public.funds (updated_by);

alter table public.funds enable row level security;
revoke all on table public.funds from public, anon, authenticated;
grant select, insert, update on table public.funds to service_role;
