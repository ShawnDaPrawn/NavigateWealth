-- ============================================================================
-- wills — issuing a will: the document of record and its verification code
-- ============================================================================
--
-- A drafted will is text. Issuing it makes the document the client prints and
-- signs: a PDF carrying a verification code on every page, stored once and
-- never made again from the answers (docs/GUIDELINES.md §25.4). This adds what
-- an issued will records:
--
--   verification_code  NW-XXXX-XXXX-XXXX, printed on every page. Anyone
--                      holding the paper can check it; it is unique.
--   pdf_sha256         the fingerprint of the stored file. A copy of the file
--                      that hashes to anything else is not the will issued.
--   pdf_path           where the file is, in the private `wills` bucket
--   pdf_bytes, pdf_pages   its size and length, to say what was issued
--   issued_at, issued_by   when, and who pressed the button: the client, or an
--                          admin releasing a will that was held for a reading
--
-- `issued` joins the statuses. A row moves to it from `ready`, or from
-- `held_for_review` when an admin releases it, and keeps its `will`.
--
-- The bucket is private and has no Storage policy: only the Edge Function,
-- holding the service role, reads or writes it, and it serves a file only to
-- the will's owner or an admin.
-- ============================================================================

alter table public.wills drop constraint if exists wills_status_check;
alter table public.wills add constraint wills_status_check
  check (status in ('drafting', 'ready', 'held_for_review', 'needs_adviser', 'failed', 'issued'));

alter table public.wills drop constraint if exists wills_will_matches_status;
alter table public.wills add constraint wills_will_matches_status
  check ((will is not null) = (status in ('ready', 'held_for_review', 'issued')));

alter table public.wills
  add column if not exists issued_at timestamptz,
  add column if not exists issued_by uuid,
  add column if not exists verification_code text,
  add column if not exists pdf_sha256 text,
  add column if not exists pdf_path text,
  add column if not exists pdf_bytes integer,
  add column if not exists pdf_pages integer;

alter table public.wills drop constraint if exists wills_issued_by_fkey;
alter table public.wills add constraint wills_issued_by_fkey
  foreign key (issued_by) references auth.users (id) on delete set null;

-- The code's alphabet leaves out I, L, O and U, which are misread on paper.
alter table public.wills drop constraint if exists wills_verification_code_check;
alter table public.wills add constraint wills_verification_code_check
  check (
    verification_code is null
    or verification_code ~ '^NW-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$'
  );

alter table public.wills drop constraint if exists wills_pdf_sha256_check;
alter table public.wills add constraint wills_pdf_sha256_check
  check (pdf_sha256 is null or pdf_sha256 ~ '^[0-9a-f]{64}$');

alter table public.wills drop constraint if exists wills_pdf_path_check;
alter table public.wills add constraint wills_pdf_path_check
  check (pdf_path is null or length(pdf_path) between 1 and 512);

alter table public.wills drop constraint if exists wills_pdf_size_check;
alter table public.wills add constraint wills_pdf_size_check
  check ((pdf_bytes is null or pdf_bytes > 0) and (pdf_pages is null or pdf_pages > 0));

-- An issued will has all of its record, and no other will has any of it.
-- `issued_by` is left out: it becomes null when that account is deleted.
alter table public.wills drop constraint if exists wills_issue_matches_status;
alter table public.wills add constraint wills_issue_matches_status
  check (
    (status = 'issued') = (issued_at is not null)
    and (status = 'issued') = (verification_code is not null)
    and (status = 'issued') = (pdf_sha256 is not null)
    and (status = 'issued') = (pdf_path is not null)
    and (status = 'issued') = (pdf_bytes is not null)
    and (status = 'issued') = (pdf_pages is not null)
    and (status = 'issued' or issued_by is null)
  );

-- A code names one will. This is also the lookup for "check this code".
create unique index if not exists wills_verification_code_key
  on public.wills (verification_code)
  where verification_code is not null;

-- The lookup for "is this file a will that was issued".
create index if not exists wills_pdf_sha256_idx
  on public.wills (pdf_sha256)
  where pdf_sha256 is not null;

-- Deleting an account sets `issued_by` to null on the wills it issued.
create index if not exists wills_issued_by_idx
  on public.wills (issued_by)
  where issued_by is not null;

comment on column public.wills.verification_code is
  'Printed on every page of the issued will. Unique. Set once, when the will is issued.';
comment on column public.wills.pdf_sha256 is
  'SHA-256 of the stored PDF, in hex. The stored file is the will that was issued.';

-- Issued wills. Private, PDF only, no Storage policy: the Edge Function reads
-- and writes it with the service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wills', 'wills', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;
