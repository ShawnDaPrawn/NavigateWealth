-- ============================================================================
-- fund_platforms — which product provider's platform offers which fund
-- ============================================================================
--
-- WHY: most funds the practice offers come from outside asset managers,
-- through a product provider's platform (Merchant West through Allan Gray).
-- Platforms overlap, and often offer another share class of the same fund
-- under another ISIN. The library keeps one row per fund; this says where
-- each fund is offered, and which ISINs are classes of it, so a platform's
-- next list matches without asking again.
--
-- WHAT IT ADDS: fund_platforms, one row per share class on a platform.
--   A platform's list no longer showing a class deletes its row.
--
-- Access: RLS on, no policies; service_role only. The `funds` Edge Function
-- lets admins read it and only a super admin import a list. Safe to re-run.
-- ============================================================================

create table if not exists public.fund_platforms (
  platform text not null check (char_length(platform) between 2 and 60),
  isin text not null check (isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  fund_id uuid not null references public.funds (id) on delete cascade,
  share_class text check (char_length(share_class) between 1 and 20),
  annual_cost numeric(5, 3) check (annual_cost between 0 and 10),
  seen_on date not null default current_date,
  primary key (platform, isin)
);

comment on table public.fund_platforms is
  'Share classes of library funds on each product provider''s platform, from the lists it publishes.';
comment on column public.fund_platforms.annual_cost is
  'The annual cost of this class on the platform''s list, in percent.';
comment on column public.fund_platforms.seen_on is
  'The day this class was last on the platform''s list.';

create index if not exists fund_platforms_fund_idx on public.fund_platforms (fund_id);

alter table public.fund_platforms enable row level security;
revoke all on table public.fund_platforms from public, anon, authenticated;
grant select, insert, update, delete on table public.fund_platforms to service_role;
