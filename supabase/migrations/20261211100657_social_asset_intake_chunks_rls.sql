-- ============================================================================
-- social_asset_intake_chunks — row level security on
-- ============================================================================
--
-- Security advisor `rls_disabled_in_public` (ERROR): the table sits in the
-- exposed `public` schema with RLS off. It is staging for chunked base64 social
-- asset uploads, written and read only by the four SECURITY DEFINER functions
-- `social_asset_intake_chunk_put`, `_submit_staged`, `_submit_hex_staged` and
-- `_clear_staged` (owner `postgres`) and by `service_role`.
--
-- No policies, on purpose. The owner is not subject to RLS (no FORCE) and
-- `service_role` bypasses it, so every current path is unchanged; everyone else
-- is denied by default, whatever grant lands on the table later. Today `anon`
-- and `authenticated` hold no grant on it.
--
-- The table and its functions were created in production from PR #337, which
-- closed unmerged, so no migration in this folder creates them (see README.md,
-- the `social_asset_intake_submit_hex_staged` entry). The statement is guarded
-- so a rebuild from this folder does not fail on a table it never made.
-- ============================================================================

do $$
begin
  if to_regclass('public.social_asset_intake_chunks') is not null then
    alter table public.social_asset_intake_chunks enable row level security;
  end if;
end $$;
