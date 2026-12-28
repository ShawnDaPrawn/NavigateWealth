-- ============================================================================
-- funds.fact_sheet_check: 'link_only'
-- ============================================================================
--
-- WHY: some sites let a visitor open a fact sheet but not a program read it:
-- their robots.txt says so, or their terms forbid copying. The monthly
-- refresh leaves such a sheet alone, and records that as its own result, not
-- as a sheet it failed to read.
--
-- WHAT IT CHANGES
--   funds_fact_sheet_check_check also takes 'link_only'. No row, access rule
--   or job changes. Safe to re-run.
-- ============================================================================

alter table public.funds drop constraint if exists funds_fact_sheet_check_check;
alter table public.funds add constraint funds_fact_sheet_check_check
  check (fact_sheet_check is null or fact_sheet_check in
    ('updated', 'waiting', 'current', 'held', 'failed', 'link_only'));
