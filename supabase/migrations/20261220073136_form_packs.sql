-- ============================================================================
-- Form packs: a named set of forms that open, fill and download together
-- ============================================================================
--
-- A pack is the forms one piece of work needs, kept under a name: "New
-- business Allan Gray" is the compliance forms and the Allan Gray
-- application. Opening it fills every form from one client and downloads
-- them as one PDF.
--
-- form_ids holds the forms in the order they print: built forms are
-- resource ids, uploaded PDFs are form template ids. Nothing here follows a
-- form that is later deleted; the forms page opens the forms still there and
-- says how many are not.
--
-- Only the Edge Function reads or writes the table (service_role); RLS is on
-- with no policies and anon and authenticated hold no grant.
-- `src/supabase/functions/server/repositories/form-packs-repository.ts` is
-- the only code that touches it.

create table public.form_packs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120 and name = btrim(name)),
  form_ids text[] not null check (
    cardinality(form_ids) between 2 and 40 and array_position(form_ids, null) is null
  ),
  created_by text not null check (length(created_by) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_by text not null check (length(updated_by) between 1 and 200),
  updated_at timestamptz not null default now()
);

-- Two packs may not share a name, whatever its case: the list is read by name.
create unique index if not exists form_packs_name_key on public.form_packs (lower(name));

alter table public.form_packs enable row level security;
revoke all on public.form_packs from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.form_packs to service_role;
