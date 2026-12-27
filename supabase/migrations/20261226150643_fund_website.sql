-- ============================================================================
-- funds.on_website — which funds the public "Our Funds" page lists
-- ============================================================================
--
-- WHY: the owner wants a public page of the funds the practice offers,
-- controlled in the admin. A fund is in the library for policies long before
-- it is ready to be shown, so being on the website is its own choice, made by
-- a super admin, and off until they make it.
--
-- WHAT IT ADDS: funds.on_website, false for every fund. An archived fund is
-- never on the website (funds_website_not_archived).
--
-- Access is unchanged: RLS on, no policies, service_role only. The public
-- reads the list through the `funds` Edge Function, which returns only the
-- page's fields. Safe to re-run.
-- ============================================================================

alter table public.funds add column if not exists on_website boolean not null default false;
comment on column public.funds.on_website is
  'Whether the public "Our Funds" page lists this fund. Set by a super admin.';

alter table public.funds drop constraint if exists funds_website_not_archived;
alter table public.funds add constraint funds_website_not_archived
  check (not (on_website and archived_at is not null));
