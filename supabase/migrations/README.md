# Migrations — repo vs. production

**Reconciled 2026-08-24 against project `vpjmdsltwrnpefzcgdmz`. The folder now
tells the truth.** Last appended to 2026-10-01 (`20261001122441`, applied and
verified against the same project; `20261001120000` was run in the SQL editor
and its version recorded to match the file, see its row).

Before this reconciliation the repo held four migration files, production had
recorded three unrelated versions, and five tables existed that no migration
had ever created. A previous pass documented the drift but could not close it
without database credentials. This pass had read/write access and closed it.

---

## The rule

**Filename == the version recorded in `supabase_migrations.schema_migrations`.**

If those two ever disagree again, the folder is lying and every conclusion
drawn from it is unsafe. Check with:

```sql
select version, name from supabase_migrations.schema_migrations order by version;
```

## Current state — every file, verified

| File                                                          | Applied?             | Source of its SQL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20260316213717_baseline_untracked_objects.sql`               | pre-existing objects | **Reconstructed** from `pg_catalog`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `20260316213718_create_kv_table_91ed8379.sql`                 | ✅ `20260316213718`  | Verbatim from `schema_migrations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `20260420000001_esign_core_tables.sql`                        | ❌ **NOT APPLIED**   | Repo-authored, never run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `20260522225558_fna_intake_sessions.sql`                      | ✅ `20260522225558`  | Verbatim from `schema_migrations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `20260821210412_atomic_auth_rate_limit.sql`                   | ✅ `20260821210412`  | Verbatim from `schema_migrations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `20260824222932_fna_intake_rls_draft_only.sql`                | ✅ `20260824222932`  | Applied by this reconciliation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `20260824223052_dedupe_kv_key_indexes.sql`                    | ✅ `20260824223052`  | Applied by this reconciliation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `20260826073401_close_rls_bypasses_and_over_broad_grants.sql` | ✅ `20260826073401`  | Applied via `apply_migration`, verified after                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `20260902194331_calendar_events_schema_alignment.sql`         | ✅ `20260902194331`  | Applied via `apply_migration`, verified after                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `20260906005533_calendar_client_fk_to_auth_users.sql`         | ✅ `20260906005533`  | Repo-authored, then applied and verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `20260910160442_social_automation.sql`                        | ✅ `20260910160442`  | Repo-authored, applied via `apply_migration`, verified after (playbook/settings seed lengths and 9 functions checked against the file)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `20260910182003_social_automation_claims.sql`                 | ✅ `20260910182003`  | Repo-authored, applied via `apply_migration` after a rolled-back smoke test (14 assertions), verified after (playbook v2 lengths and md5 match the file; 10 functions; grants)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `20260913181044_cron_history_retention_and_pg_net_vacuum.sql` | ✅ `20260913181044`  | Repo-authored, applied via `apply_migration`, verified after (jobids 32 and 33 present in `cron.job`, owned by `postgres`; file matches the applied SQL)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `20260914083818_kv_scheduled_article_partial_index.sql`       | ✅ `20260914083818`  | Repo-authored, applied via `apply_migration`, verified after (`EXPLAIN (ANALYZE, BUFFERS)` on the handler's query shows an Index Scan using the new index, 2 shared buffers)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `20260916211847_newsletter_intake.sql`                        | ✅ `20260916211847`  | Repo-authored, applied via `apply_migration` after a rolled-back smoke (submit, replay, status, three rejections), verified after (RLS on, table grants postgres/service_role only, both functions `proacl = postgres, service_role`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `20260916212029_newsletter_intake_token_vault.sql`            | ✅ `20260916212029`  | Repo-authored, applied via `apply_migration`, verified after (Vault secret present, oracle true for the real secret and false for wrong/empty/null, `proacl = postgres, service_role`, `search_path = ''`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `20260917194649_social_channel_assets.sql`                    | ✅ `20260917194649`  | Repo-authored, applied via `apply_migration` after a rolled-back smoke test (12 assertion groups), verified after (4 functions, RLS on, anon denied, the Vault token oracle answers only for the real secret)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `20260930114009_portfolio_table_token_vault.sql`              | ✅ `20260930114009`  | Repo-authored, applied via `apply_migration` after a rolled-back smoke test (5 assertions), verified after (Vault secret present, oracle true for the real secret and false for wrong/empty/null, `proacl = postgres, service_role`, `search_path = ''`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `20260930141042_rls_auth_uid_initplan.sql`                    | ✅ `20260930141042`  | Repo-authored, applied via `apply_migration` after a rolled-back smoke test (per-user row visibility identical before/after on `events`, `reminders`, `fna_intake_sessions`, `tasks`), verified after (22 of 22 policies wrapped, 0 bare `auth.uid()`, file md5 matches the applied SQL, `auth_rls_initplan` and `unindexed_foreign_keys` gone from the performance advisor)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `20261001083546_portfolio_agent_tokens.sql`                   | ✅ `20261001083546`  | Repo-authored, applied via `apply_migration` after a rolled-back smoke test (14 assertions), verified after (RLS on, anon/authenticated hold nothing, service_role select/insert/update, `shared` carried over and its hash equal to the Vault secret's, old oracle left for the live code)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `20261001105937_client_totals_refresh.sql`                    | ✅ `20261001105937`  | Repo-authored; smoke-tested (12 assertion groups, rolled back) and mutation-checked on local Postgres 16, then applied via `apply_migration` and verified after (RLS on, table grants service_role only, 4 definer functions with pinned `search_path`, trigger enabled with its `policies:client:%` filter, cron job 36, 4 clients marked for the one-off recalculation)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `20261001120000_policy_document_intake.sql`                   | ✅ `20261001120000`  | Repo-authored; smoke-tested (18 assertion groups, rolled back) and race-tested with two sessions (same key; same client) against local Postgres 16 with stand-ins for pg_net, pg_cron and Vault. `apply_migration` timed out three times waiting on the owner's approval (the SQL contains DELETE), so the owner ran the file in the dashboard SQL editor on 2026-10-01 and the version was then recorded to match the file (version and name only, as `supabase migration repair` would). Verified after: both tables RLS on and service_role only, 8 definer functions with pinned `search_path` and `proacl = postgres, service_role`, the claim's per-client lock present, cron job `policy-document-intake-sweep` active, and a submit for an unknown client refused with nothing stored                                                                                                                                                                                                                                                                                                                                                                             |
| `20261001122441_client_totals_refresh_claims.sql`             | ✅ `20261001122441`  | Repo-authored; smoke-tested (14 assertion groups, rolled back) and mutation-checked (18 deliberate bugs, each failing with its own message) on local Postgres 16, race-tested with two sessions (overlapping claims, a totals write against a direct write in both orders, a claim against the trigger, and the lock order: reversed, it deadlocks and the trigger loses its mark), then applied via `apply_migration` and verified after (recorded SQL md5 equal to the file's, 6 columns added, claim/write/fail/kick `proacl = postgres, service_role` with `search_path = ''`, `due`/`done` executable by their owner only, trigger enabled, the 4 queued clients intact)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `20261123205911_email_delivery_log.sql`                       | ✅ `20261123205911`  | Repo-authored, applied via `apply_migration` (a first attempt failed on a return-type mismatch and rolled back whole; the `cc` aggregate was fixed in the file), verified after: RLS on, no policies, anon/authenticated revoked; `email_history_page` returned 23 grouped sends over the 4,301 backfilled rows (3,895 article notifications in 21 sends, 406 newsletter deliveries in 2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `20261123221000_email_delivery_log_client_id.sql`             | ✅ `20261123221000`  | Repo-authored, applied via `apply_migration`, verified after (`client_id uuid` present, 4,301 rows intact). Attributes a send to the client it was for, so a linked client on a shared mailbox gets their own history                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `20261129230456_compliance_nightly_job.sql`                   | ✅ `20261129230456`  | Repo-authored 2026-11-29 as `20261129120000`, applied via `apply_migration` at 23:04 UTC the same day and renamed to the version it recorded. Schedules two pg_cron jobs and creates no table, function or index. Verified after: `compliance-nightly` (jobid 39, `30 23 * * *`, `POST /compliance/jobs/nightly`) and `compliance-rescreen-continue` (jobid 40, `*/5 0-3 * * *`, `POST /compliance/jobs/rescreen`) present, active and owned by `postgres`, sending the Vault cron token as `kv-cleanup-nightly` does. First scheduled run, 23:30 UTC 2026-11-29: the function answered 200, heartbeat `compliance:job:nightly` written with no errors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `20261202113850_kb_link_refresh_job.sql`                      | ✅ `20261202113850`  | Repo-authored, applied via `apply_migration`. Schedules the pg_cron job `kb-link-refresh` and creates no table, function or index. Version re-verified in `schema_migrations` on 2026-12-06                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `20261206120846_quality_issue_events.sql`                     | ✅ `20261206120846`  | Repo-authored 2026-12-06; smoke-tested against production inside a transaction that was rolled back (20 assertions: safe casts, the hourly cap per issue, request-id lookup, retention), then applied via `apply_migration` and renamed to the version it recorded. Verified after: `public.quality_issue_events` empty with RLS on and no policies, table grants `postgres` and `service_role` only, `record_quality_issue_event` with `search_path = ''` and `proacl = postgres, service_role`, three named indexes, cron job `quality-issue-events-retention` (jobid 42, `17 2 * * *`) active. Security advisors after: the table appears only under the INFO notice `rls_enabled_no_policy`, which is this folder's pattern for a table only the Edge Function reads                                                                                                                                                                                                                                                                                                                                                                                                  |
| `20261206180604_quality_issue_event_frames.sql`               | ✅ `20261206180604`  | Repo-authored 2026-12-06. Replaces the function `record_quality_issue_event` so it also stores `frames` (a JSON array of 1 to 40 frames and at most 20 kB, else nothing) and `culprit` (clipped to 300 characters); no table, column, index or grant changes. Smoke-tested against production inside a transaction that was rolled back (13 assertions: both stored, an event without them still written, malformed or oversized frames dropped with the event kept, the hourly cap, privileges), then applied via `apply_migration` and renamed to the version it recorded. Verified after: the function reads `culprit`, `anon` and `authenticated` cannot execute it and `service_role` can. Security advisors after: no new notice                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `20261206183626_quality_issue_insights.sql`                   | ✅ `20261206183626`  | Repo-authored 2026-12-06. Adds two read-only functions over `quality_issue_events`, no table or index changes: `quality_issue_overview` (per issue: events in the last day and fortnight, a 14-day series, people, newest culprit) and `quality_issue_insights` (totals, 24 hourly and 90 daily buckets in Africa/Johannesburg days, top eight browsers, systems, devices, releases and pages). Smoke-tested against production in a rolled-back transaction (34 assertions on planted events), then applied via `apply_migration` and renamed to the version it recorded. Verified after: both `stable`, `search_path = ''`, executable by `service_role` only; no smoke rows left. Security advisors after: no new notice                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `20261206191102_quality_issue_insights_same_windows.sql`      | ✅ `20261206191102`  | Repo-authored 2026-12-06. Replaces both functions of `20261206183626` so a count and its chart cover the same window: `events14d` is today and the 13 days before it in Africa/Johannesburg (the sum of the 14 daily figures), `events24h` this hour and the 23 before it (the sum of the 24 hourly ones). Before, the counts were rolling 336 and 24 hours and could include an event no bar showed. Same signatures, shape and grants. Smoke-tested in a rolled-back transaction (40 assertions), applied via `apply_migration`, renamed to the recorded version. Verified after: both `stable`, `search_path = ''`, `service_role` only; no smoke rows left                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `20261206200112_quality_issue_filters.sql`                    | ✅ `20261206200112`  | Repo-authored 2026-12-06. Adds `quality_issue_filters` (one row per rule set on the Issues screen: field, text, note, who added it, how many reports it dropped; unique on field and lower-cased text) and `record_quality_issue_filter_drop`, which adds one to a rule's counter in a single statement. RLS on with no policies, every grant to `service_role`. Smoke-tested in a rolled-back transaction (duplicate, short value, unknown field, long note, counter, grants), applied via `apply_migration`, renamed to the recorded version. Verified after: no rows, RLS on, closed to `anon` and `authenticated`. Security advisors after: only the expected `rls_enabled_no_policy` notice                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `20261206201718_quality_issue_event_search.sql`               | ✅ `20261206201718`  | Repo-authored 2026-12-06. Adds `search_quality_issue_events(p_terms, p_limit)`, read-only: one row per issue with an event that contains every term (fingerprint, matching events, newest match), newest first. Terms are matched as plain text whatever the case, across the event's message, culprit, release, page, request, browser, system, device, user id, request ids and stack; under three characters is left out. No table or index changes. Smoke-tested in a rolled-back transaction (18 assertions on planted events), applied via `apply_migration`, renamed to the recorded version. Verified after: `stable`, `search_path = ''`, `service_role` only; no smoke rows left                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `20261206204452_quality_issue_merges.sql`                     | ✅ `20261206204452`  | Repo-authored 2026-12-06. Adds `quality_issue_merges` (one row per merged issue: its fingerprint, the fingerprint it is shown under, when, who), RLS on with no policies, `service_role` only, indexed by primary. Replaces `quality_issue_overview`, `quality_issue_insights` and `search_quality_issue_events` so a merged issue's events are counted under the issue it was merged into; signatures, shapes and grants unchanged, and with no merges every answer is what it was. Applied via `apply_migration`, renamed to the recorded version, then smoke-tested in a rolled-back transaction (planted events: merged counts, people, culprit, series, search naming the primary, unmerge restoring the overview exactly, constraints, grants). Verified after: no smoke rows left; advisors show only the expected `rls_enabled_no_policy`                                                                                                                                                                                                                                                                                                                         |
| `20261206230552_quality_issue_event_search_frames.sql`        | ✅ `20261206230552`  | Repo-authored 2026-12-06. Replaces `search_quality_issue_events` so it also reads each frame of an event's readable stack (`frames`): the function, and the file and line as the screen writes them (`file:line`). Before, a production browser error could be found only by its minified stack and its first application frame. Only those values are read, never the JSON around them; an event with no frames, or with something other than a list there, is searched as before. Signature, answer, matching rules and grants unchanged; no table or index changes. Smoke-tested in a rolled-back transaction (22 assertions on planted events), applied via `apply_migration`, renamed to the recorded version. Verified after: `stable`, `search_path = ''`, `service_role` only; no smoke rows left                                                                                                                                                                                                                                                                                                                                                                 |
| `20261206231043_quality_issue_event_search_merged.sql`        | ✅ `20261206231043`  | Repo-authored 2026-12-06. Replaces `search_quality_issue_events` once more, to put two earlier replacements together: `20261206204452` made it name a merged issue under the issue it was merged into, and `20261206230552` (written for the search before merges were in the repository) replaced it without that. Now the readable frames are searched and a merged issue is named and counted under its primary; the limit counts issues after merging. With no merges every answer is unchanged. Signature, answer, matching rules and grants unchanged; no table or index changes. Smoke-tested in a rolled-back transaction (14 assertions on planted events and one planted merge, including unmerging), applied via `apply_migration`, renamed to the recorded version. Verified after: `stable`, `search_path = ''`, `service_role` only; no smoke rows left                                                                                                                                                                                                                                                                                                     |
| `20261207004350_quality_issue_merge_function.sql`             | ✅ `20261207004350`  | Repo-authored 2026-12-07. Adds `merge_quality_issue`: one merge as a single locked transaction, so two admins merging at once cannot leave a pointer to a pointer (review of #621; the Edge Function used to read the table, then write). No table, index or existing function changes. Tested on a local Postgres 16, because the production connector wanted a confirmation for the test's `delete`s and got none: the merge rules; two sessions at once (the second waits, both end at one primary; a copy without the lock leaves a chain); 720 random merges twelve at a time, no chain left (106 without the lock). Applied via `apply_migration`, renamed to the recorded version. Advisor: nothing new. Settings and grants asserted locally, not read back from production                                                                                                                                                                                                                                                                                                                                                                                       |
| `20261210180053_client_numbers.sql`                           | ✅ `20261210180053`  | Repo-authored 2026-12-10. Adds `client_numbers` (one readable number per client, `NAV-ZA-0001`: country of residence when issued, then one firm-wide sequence in join order; issued once, never changed or reused), its sequence, `client_number_country`, `client_number_eligible`, `issue_client_number` and the trigger `kv_personal_info_client_number`, which issues the number on any write of `user_profile:{id}:personal_info` for a sign-in user who is not staff and copies it onto the profile as `clientNumber`, overwriting any other value. Backfills existing clients by `auth.users.created_at`. Smoke-tested against production in a transaction that was aborted (backfill count and order, copy on every profile, tamper, removal and upsert restored, next number after the backfill with a GB residence, staff, deleted-user and non-object rows untouched, grants), then applied via `apply_migration` and renamed to the version it recorded. Verified after: 188 issued and 188 copied, sequence at 188, RLS on with no policies, closed to `anon` and `authenticated`. Security advisors after: only the expected `rls_enabled_no_policy` notice |
| `20261210221631_client_numbers_past_9999.sql`                 | ✅ `20261210221631`  | Repo-authored 2026-12-10. Fixes `20261210180053`: `lpad(seq::text, 4, '0')` truncates a longer string, so client 10000 would have read `NAV-ZA-1000`, collided with an issued number and been saved without one. The generated `client_number` is now padded to four digits and kept whole beyond (`case when seq < 10000 ... else seq::text`), set in place with `alter column ... set expression` (PostgreSQL 17). No table, grant or index changes. Smoke-tested against production in an aborted transaction (no issued number changed, all 188 profile copies still match, 1000, 10000 and 123456 distinct, unique constraint kept), applied via `apply_migration`, renamed to the recorded version. Verified after: 188 issued, `NAV-ZA-0001` to `NAV-ZA-0188`                                                                                                                                                                                                                                                                                                                                                                                                      |

`20260906005533` is stamped later than the day it was authored, and that is
correct rather than drift: it had to be applied _after_ the Edge Function that
stopped embedding `client:clients(*)` was deployed, because PostgREST resolved
that embed through the very foreign key the migration replaces. Applying it
through `apply_migration` stamped the moment it actually ran, and the file was
renamed to match — which is the rule at the top of this page doing its job.

Of the files above that correspond to something production has run, five carry
SQL **copied verbatim** from what production actually executed, not inferred.
The baseline is reconstructed from introspection and says so in its own header.
`20260826073401` and `20260902194331` were authored here and then applied, in
that order, with the result verified afterwards.

⚠️ **This table is not the whole folder.** Six files from the 2026-08-25
hardening pass (`20260825004011`, `20260825004035`, `20260825085409`,
`20260825085435`, `20260825092958`, `20260825093144`) are recorded in
`schema_migrations` and present on disk but were never added here — they are
described in the remediation log below instead. Trust `ls` and the
`schema_migrations` query above over this table until that is reconciled.

## What was wrong, and what was done

### 1. Two files were mis-stamped

`20260520000001_fna_intake_sessions.sql` and
`20260821000001_atomic_auth_rate_limit.sql` were never the applied versions —
production recorded `20260522225558` and `20260821210412`, presumably because
the SQL was run through the dashboard rather than `supabase db push`. Both files
were deleted and replaced by correctly-stamped ones containing the verbatim
applied SQL.

### 2. Five tables existed that no migration created

`clients`, `tasks`, `reminders`, `events` and `personal_client_applications` —
plus six enum types, eight triggers and eight functions — were created outside
migrations entirely. They are now captured in
`20260316213717_baseline_untracked_objects.sql`, idempotently, so the database
can actually be rebuilt. **That file is reconstructed from introspection**: it
is an accurate photograph of the schema, not the original history. It cannot
recover intent, original ordering, or any data backfills that ran alongside.

### 3. A live authorization gap had been sitting unapplied for ~2.5 months

`fna_intake_client_update_draft` permitted a client to UPDATE their own FNA
session while `status IN ('client_draft','submitted')`, with a WITH CHECK that
constrained only ownership — not status. A client could therefore mutate an FNA
the adviser had already begun reviewing, and move a `submitted` row to
`accepted`, self-accepting their own Financial Needs Analysis.

The SPA never touches this table directly (all access goes through the Edge
Function on the service role, which bypasses RLS), but PostgREST is publicly
reachable with any authenticated user's JWT, so the gap was genuinely
exploitable — just not through the product's own UI.

The fix (SECURITY-AUDIT H-12) had been committed to this repo since June and
never applied. **Applied 2026-08-24** and verified: USING and WITH CHECK now
both read `(auth.uid() = client_id) AND (status = 'client_draft')`.

### 4. 1,084 duplicate indexes on the primary datastore

`20260316213718` ends with `CREATE INDEX ON kv_store_91ed8379 (key
text_pattern_ops)` — unnamed and not idempotent, so Postgres auto-suffixed a new
identical index on every re-run. Measured before / after:

|                | before       | after        |
| -------------- | ------------ | ------------ |
| heap           | 8,288 kB     | 8,288 kB     |
| indexes        | **1,573 MB** | **2,456 kB** |
| total relation | 1,595 MB     | 24 MB        |
| index count    | 1,085        | 2            |

Every KV write had been maintaining 1,085 B-trees. Fixed and recorded in
`20260824223052`, with the surviving index given a stable explicit name so a
re-run can never collide into a suffix again.

That migration drops **at most one** index — the unsuffixed legacy name a fresh
rebuild creates. Bulk cleanup of an already-degraded database (a restored backup,
a staging clone taken before 2026-08-24) is an operational procedure, not a
migration: `db push` runs migrations in a transaction, so a bulk drop there would
hold `ACCESS EXCLUSIVE` on the KV table for its whole duration and cause exactly
the outage it is meant to avoid. Use `scripts/ops/dedupe-kv-key-indexes.sql`.

---

## Remediation log

Struck-through entries are closed, with what was actually verified. Everything
not struck through is still open.

### `esign_core_tables` is unapplied, and that is currently correct

No `esign_*` table exists in production. The matching code
(`esign-postgres-repo.ts`) is gated behind `ESIGN_DUAL_WRITE`, which defaults to
`false` and no-ops every method, so nothing is broken today.

**It is a loaded trap.** Setting `ESIGN_DUAL_WRITE=true` before applying this
migration would make every shadow write fail against a non-existent table — and
`shadowWrite()` logs and swallows those failures, so it would look like it was
working. Apply the migration first, verify the tables, then flip the flag.

### ~~Nine functions have a mutable `search_path`~~ — CLOSED 2026-08-25

Fixed in `20260825004011` (pinned `SET search_path = public` on all nine) and
`20260825004035` (revoked the PUBLIC EXECUTE grant on the four definer helpers).

**Security advisors went from 17 findings to 2**, verified against production.

Worth reading for the mistake in the middle: the first migration revoked EXECUTE
from `anon` and `authenticated` and changed nothing. Postgres grants EXECUTE to
PUBLIC by default and both roles inherit it, so the ACL still read `=X/postgres`
and the advisors still flagged all three functions. **Revoking from named roles
while leaving the PUBLIC grant in place is a no-op that looks exactly like a
fix** — it only surfaced because the advisors were re-run afterwards rather than
the change being assumed to have worked.

The two remaining findings are `rls_enabled_no_policy` on `kv_store_91ed8379`
(INFO, and correct by design — RLS on with no policies denies everyone except
the service role, which is the only thing that touches it) and
leaked-password protection, an operator toggle.

### ~~Two `FOR ALL USING (true)` policies on `personal_client_applications`~~ — CLOSED 2026-08-26

Both dropped in `20260826073401`. They were not restricted `TO` a role, so they
applied to `public`; PERMISSIVE policies are OR'd, so the two of them subsumed
the four client-scoped policies beside them and `anon` and `authenticated` could
SELECT, INSERT, UPDATE and DELETE every row over PostgREST. The service role
bypasses RLS and never needed either one.

The table holds 0 rows, so nothing was exposed. It is also the destination for
the 192 `application:` records still in KV, which is why this was fixed before
any of that data moved rather than after.

### ~~Four `tasks` policies gate on "signed in", not on role~~ — CLOSED 2026-08-26

Replaced in `20260826073401` with the creator/assignee shape the sibling
`reminders` table already uses — `tasks` has both `created_by` and
`assignee_id`, so this is the existing pattern rather than a new one. The names
now describe what the policies do.

Writing a genuine _admin_ policy was considered and rejected: roles are resolved
from trusted auth sources in application code (`resolveTrustedRole`), so an
SQL-side admin test would be a second, divergent copy of the authorization
policy — the exact failure `client-access.ts` documents as the cause of S12 and
S14.

### ~~Over-broad table grants, TRUNCATE included~~ — CLOSED 2026-08-26

Seven tables granted the full privilege set to `anon` and `authenticated` from
the project-wide `ALTER DEFAULT PRIVILEGES`. **TRUNCATE is the one table
privilege RLS does not gate** — a perfect policy set does not stop it.

Not reachable: both roles are NOLOGIN, entered only via PostgREST, which has no
TRUNCATE verb. Removed in `20260826073401` as least privilege, and because the
lesson from `20260825004035` on this same project is that a half-revoked grant
looks exactly like a fixed one.

`kv_store_91ed8379` had ALL revoked rather than a subset — it carries zero
policies by design, so no grant to either role had a legitimate use. Verified
after: `anon` and `authenticated` now get `42501 permission denied` where they
previously got a successful SELECT returning 0 rows, and the service role still
reads all 9,498 rows.

One half of this is NOT closed, and pretending otherwise would repeat the
mistake above: a second default-ACL entry owned by `supabase_admin` still grants
the same set, and that role is platform-managed. A table created by
`supabase_admin` will still arrive with TRUNCATE granted to `anon`. Check any
new table with:

```sql
select grantee, privilege_type from information_schema.role_table_grants
where table_schema='public' and table_name='<new table>'
  and grantee in ('anon','authenticated');
```

### ~~The calendar schema had drifted behind the application contract~~ — CLOSED 2026-09-02

Every "New Event" submission failed with the toast **"Failed to create event"**.
Zod validation passed; the INSERT then died, for three independent reasons:

| #   | Sent by                                                                                     | Database had                                   | Error              |
| --- | ------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------ |
| 1   | `recurrence_rule`, on **every** create                                                      | no such column on `events`                     | `42703` / PGRST204 |
| 2   | `location_type = 'virtual'` (a Location Type the form offers)                               | `{in_person,video,phone,other}`                | `22P02`            |
| 3   | `event_type` of `consultation`/`deadline`, and `birthday`/`renewal` from the Filters drawer | `{meeting,review,call,webinar,internal,other}` | `22P02`            |

Only #1 is the reason _every_ create failed — it is in the insert unconditionally,
so no combination of form input avoided it. #2 and #3 were each independently
fatal for the options a user is most likely to pick. #3 also broke the calendar
**read**: the type filter reaches the database as `.in('event_type', ...)`, so
ticking "Birthday" failed the whole query.

Reminders carried the identical drift and are fixed in the same migration —
`CreateReminderSchema` _defaults_ `priority` to `'medium'`, which
`reminder_priority` did not have, so the first caller of the live
`POST /calendar/reminders` route would have failed on a value it never set.

`reminder_type` also gained `'compliance'`: production already had it, but the
baseline file's `CREATE TYPE` omits it, so a database rebuilt from this folder
would not. Fixed forward under rule 3 rather than by editing the baseline.

**The class of bug matters more than the instance.** Validation schemas and the
database schema were each tested in isolation and each was self-consistent;
nothing compared them, so the contract between them could drift silently and
only ever surfaced as a runtime toast. `calendar-schema-contract.test.ts` now
parses this folder and fails if a value the UI can pick, or a column the service
writes, has no backing migration. It was confirmed to fail without this
migration (9 of 11 assertions) before being committed.

### ~~22 RLS policies re-evaluated `auth.uid()` per row~~ — CLOSED 2026-09-30

GitHub #378, performance advisor `auth_rls_initplan` (WARN). Every client-scoped
policy on `clients`, `events`, `reminders`, `tasks`, `fna_intake_sessions` and
`personal_client_applications` compared a column to a bare `auth.uid()`, which
Postgres calls once per row. `20260930141042` rewrites each one as
`(select auth.uid())` with `ALTER POLICY`, so name, command, roles and
PERMISSIVE flag are untouched and each expression tests what it tested before.
The same migration adds the covering index for
`personal_client_applications_reviewed_by_fkey`.

Still reported, both INFO and both deliberate: **unused indexes** (the tables
they sit on hold between 0 and 22 rows, so "never used" says nothing yet —
revisit once the KV entities move into these tables), and **Auth's absolute
10-connection cap**, which is an operator setting in the Supabase dashboard's
Auth configuration, not something a migration can change.

### ~~`social_asset_intake_submit_hex_staged` executable by `anon` / `authenticated`~~ — CLOSED 2026-09-30

GitHub #377, security advisor (WARN). Applied in production as
`20260930095302_revoke_social_asset_intake_submit_hex_staged_public_execute`:
`revoke execute … from public, anon, authenticated; grant execute … to
service_role;`. Verified 2026-09-30: `proacl = {postgres, service_role}`, the
same as every sibling `social_asset_intake_*` function, and the finding is gone
from the security advisor.

**There is deliberately no file for it in this folder.** The function itself was
created in production from unmerged PR #337 and no migration here creates it,
so a file holding only the revoke would fail on a rebuild from this folder
(`function … does not exist`). It belongs with the rest of that PR's schema
when it lands. The same gap applies to the other versions `schema_migrations`
records without a file here — check with the query at the top of this page.

### Leaked-password protection is disabled

Supabase Auth can check credentials against HaveIBeenPwned. **Operator toggle**
— Authentication → Providers → Email → "Prevent use of leaked passwords". One
click, and it is the last open security-advisor finding on the project.

---

## Working rules

1. **Never write `CREATE INDEX` without a name and `IF NOT EXISTS`.** That one
   omission cost 1.5 GB and a thousandfold write amplification. The same applies
   to any object Postgres will auto-name.
2. **Apply through `supabase db push` or `apply_migration`, never the dashboard
   SQL editor.** Both of this folder's mis-stamped files came from running SQL
   somewhere that did not record a matching version.
3. **A migration file asserts what production ran.** When a file records a
   defect, fix it in a _new forward migration_ — do not edit the historical file
   into something that never executed.
4. **Re-verify before trusting this document.** It was accurate on 2026-08-24.
   Run the query at the top before relying on it.
