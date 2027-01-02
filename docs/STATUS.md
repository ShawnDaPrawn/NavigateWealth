# Status

**What this is.** The current state of Navigate Wealth on `main`: what runs,
what is deliberately the way it is, and what is still open on an operator's
desk. Read this before proposing a large change.

**What this is not.** A history. Dated snapshots, superseded plans and closed
launch records live in [`archive/`](archive/). The sequenced list of what to
build next is [`ROADMAP.md`](ROADMAP.md). Incidents are in
[`INCIDENTS.md`](INCIDENTS.md).

**How to keep it true.** Rewrite the statement that is now wrong; never append to
this file. It grew to 2,066 lines of dated entries by December 2026, and nobody
could find what was still open. How a feature was built belongs in the pull
request. What stays here is a rule, a deliberate decision or an open item. Where a
number lives in a file, link to the file: a repeated number goes stale.

---

## The shape of the system

| Part               | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend           | React SPA on Vite + TypeScript. One `package.json`, not a monorepo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Backend            | Nine Supabase Edge Functions (Deno + Hono). The main one, `make-server-91ed8379`, answers at `https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379`, and the eight small ones at `/functions/v1/<name>` on the same host. What each is for: [`architecture/overview.md`](architecture/overview.md#backend-edge-functions).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Deploy entrypoints | `supabase/functions/<name>/index.ts`. The main one imports `src/supabase/functions/server/index.tsx`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Data               | Supabase Postgres. Much of it is still in the `kv_store_91ed8379` key-value table, reached with the service-role key. Moving it to real tables is gradual, and tracked in the roadmap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Hosting            | Vercel for the SPA, with `middleware.ts` at the edge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Local dev          | No local backend. `npm run dev` serves the SPA against the deployed functions.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Store app          | Android and iOS: a Capacitor 8 shell around the same web build (`capacitor.config.ts`, `android/`, `ios/`). **Not released, and not yet run on a phone.** There is no Apple Developer or Google Play account, no biometric sign-in and no deep link, and downloads and new tabs are not adapted to a WebView. Push is built for the PWA and the app, but nothing sends until two Firebase secrets are set. See [`architecture/mobile-app.md`](architecture/mobile-app.md), [`architecture/push-notifications.md`](architecture/push-notifications.md) and ROADMAP §9b.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Public site design | Logged-out pages show the Navigator design (`src/site/`). To bring the old design back, set `VITE_SITE_DESIGN=legacy` on the Vercel environment and redeploy, or use Vercel's instant rollback; the `legacy-website-2026-11` branch keeps the old site too. The rules for changing it are under [Standing constraints](#standing-constraints).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Email design       | Every platform email is wrapped by `src/shared/email/emailLayout.ts`. The Edge Functions send it and the admin's previews render the same function, so a preview cannot drift from what is sent. It uses no images and no web fonts, so a blocked image or a dark mode cannot break it. E-sign emails are built in `esign-email-templates.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Email delivery log | Every email goes through `sendEmail()` (`email-core.ts`), and every attempt is written to `public.email_delivery_log` under a kind from `src/shared/email/emailKinds.ts`; an untagged send does not type-check. Sign-in codes, e-sign codes, email changes and password resets are stored without a preview or their subject. "Sent" means the provider accepted the message: a bounce after that is not fed back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Admin design       | The Navigator design too: `src/styles/admin-navigator.css`, scoped to `nw-admin-theme` on `<html>` while the admin is open. Client documents previewed or exported from the admin keep their own palette, font and corners, so a theme change never alters a PDF (`AdminLayout.theme.test.tsx`). Newsreader is for page and dialog titles only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Brand identity     | True North: a compass mark and a Newsreader wordmark. Code reads every logo and its proportions from `src/shared/brand/brandLogo.ts`, `npm run brand:assets` makes the files, and `brandLogo.test.ts` fails on a file from the retired sail identity.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Ask Vasco          | One engine on the OpenAI Responses API (`vasco-engine.ts`), working in three places: the website (general information), the client portal (the client's own record plus general and advanced planning material) and the team's Ask Vasco in the admin (any client, book figures, tasks, calendar, practice overview, platform guide). What a place may read is set by the tools it is given, not by its prompt. The model is chosen from what the `OPENAI_API_KEY` account can serve, newest first, and can be pinned per place. Bespoke material is uploaded as Markdown into three libraries (General, Advanced, Team only) in AI Management. Book figures (assets under management, cover, by demographic) are one calculation shared by Reporting › Book insights and Vasco. Reporting › Opportunities and Vasco's "who should I call?" share a second one: screens over the book that name the clients worth a call and why (near retirement, thin or no life cover, no income protection, no retirement savings, nothing captured, applicants waiting). They describe the record and are not needs analyses. In the portal, each answer has an "Ask my adviser to look at this" button: a press puts a task on the To-Do board with the question, Vasco's answer and the client's note, and emails the client's adviser, or the practice mailbox when no adviser is assigned, which is most of the time until advisers are assigned in Personnel › Client book. Not built yet: adviser and staff access to the team Vasco (platform admins only today), tools for the remaining modules, and a scheduled job for the daily book reading (it is recorded when the figures are first read each day). See [`architecture/ask-vasco.md`](architecture/ask-vasco.md). |

Architecture write-ups for individual subsystems are in
[`architecture/`](architecture/). Operational procedures are in
[`runbooks/`](runbooks/).

## Deployment is automatic

Edge Function changes deploy when they land on `main`, via
`.github/workflows/deploy-supabase-function.yml`. **Do not run
`supabase functions deploy` by hand.** The frontend deploys from `main` through
Vercel. `AGENTS.md` carries the full protocol.

## Quality gates

Every PR is gated by `.github/workflows/quality-check.yml`: format, ESLint,
three typechecks (SPA, middleware, Deno), dependency-cruiser boundaries,
`npm audit`, the database and auth tests, unit tests, coverage floors, the
production build and its bundle size. `e2e-smoke` is a required check as well.
The gates run as parallel jobs (`static-checks`, `backend-coverage`, and the whole
suite in four parts, `tests`, which `vitest` puts together and holds against the
coverage floors) and the required `quality-check` job collects their results
and decides; a superseded PR run is cancelled. Both required checks take their
Node version from `.nvmrc` (22). Vercel builds production on its own project
setting (24.x), which `.nvmrc` does not change.

Several gates are **ratchets** rather than pass/fail rules: a committed number
records the current size of a known backlog, and CI fails if the real count
moves the wrong way. The numbers themselves live in
[`quality/baselines/`](../quality/baselines/README.md) — read them there, and
lower them as debt is burned down. Do not restate them here.

**`npm run verify` runs every one of them locally**, in one command, and reads
each result the way the workflow does: an exit code where CI reads an exit
code, a count against its baseline where CI reads a count. A test
(`src/__tests__/verify-gates.test.ts`) fails when the workflow enforces a
result that `verify` does not cover.
[`runbooks/shipping.md`](runbooks/shipping.md) has the detail and the traps.

Two constraints on the gates that are easy to trip over:

- **`npm run typecheck:deno` needs Deno and network access to `jsr.io`** to
  resolve `@supabase/supabase-js` types. With both, the local result matches
  CI: a clean tree reads 0 errors. Where the network blocks `jsr.io`
  (`403 host_not_allowed`) the check reports dozens of spurious `TS7006`
  implicit-`any` errors and, worse, checks query rows as `any`, so that result
  is not valid. The runbook says what to do then.
- **`tsconfig.typecheck.json` deliberately excludes the Edge Function source.**
  It runs under Deno with `jsr:`/`npm:` imports and Deno globals, and must be
  checked with `deno check`, not `tsc`.

## Deliberate fallbacks — do not "fix" these in passing

Each of these looks like a bug and is not. Removing one without meeting its
stated prerequisite has already caused a production outage once.

| Where                                          | The fallback                                                                                                                                                                                                                                             | Why it exists                                                                                                                                                                                                                                         | What must be true before removing it                                                                                                                                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/supabase/functions/server/cors-origin.ts` | When `NW_ALLOWED_ORIGINS` is unset, reflect the incoming browser origin and log a warning. A strict allow-list applies when it is set. Hand-built `Response`s (streams, downloads) read the same list via `corsResponseHeaders` rather than sending `*`. | Prevents a repeat of the 2026-04-18 CORS lockout. Auth, not CORS, is the authorization boundary.                                                                                                                                                      | Every real SPA origin is known and set in `NW_ALLOWED_ORIGINS`, and preflights pass from each one.                                                                                                                                                             |
| `supabase/config.toml`                         | `verify_jwt = false` on all nine functions.                                                                                                                                                                                                              | Sign-up, the public forms, signing links, health checks, scheduled calls and agent connections arrive without a user's session, and some without any token.                                                                                           | Every route in `PUBLIC_BY_DESIGN_ROUTES` works without it, not only the health checks, and the change is made attended. It buys little (`ROADMAP.md` §7.3). Until then, **every sub-router must apply its own auth at mount time**: this is the real boundary. |
| `src/utils/supabase/info.tsx`                  | Hardcoded project ref and anon key fallback.                                                                                                                                                                                                             | Lets the SPA boot without local env vars.                                                                                                                                                                                                             | Vercel production and preview env vars are pinned and verified.                                                                                                                                                                                                |
| `src/supabase/functions/server/constants.ts`   | `SUPER_ADMIN_EMAIL` as a single const, alongside the `SUPER_ADMIN_EMAILS` allowlist.                                                                                                                                                                     | **Closed by decision, 2026-08-27 — do not remove.** Its two readers are a pre-auth exemption from the per-ACCOUNT login lockout (the per-IP limit still applies) and a singular owner lookup. Widening either to the allowlist would reduce security. | Nothing. Authorization goes through `isSuperAdminEmail()`; the pre-auth exemption stays narrow; the owner lookup stays singular.                                                                                                                               |
| `middleware.ts`                                | Imports only from `src/middleware/`, never from the rest of the app's source.                                                                                                                                                                            | Importing SPA modules breaks the Vercel Edge build.                                                                                                                                                                                                   | Nothing — this is a permanent constraint of the Edge runtime.                                                                                                                                                                                                  |

## Standing constraints

- **This repository is public, and so is what its workflows store and print.**
  Anyone with a GitHub account can download an artifact and read a run's log. A
  workflow that touches client data stores it only encrypted
  (`scripts/ops/encrypt-backup.sh`) and prints no name, row or file name. GitHub
  also prints the log of a service container, such as a test database, when the
  job ends.
- **The site's policy for scripts is enforced, the rest of it only reports.** Both
  headers are in `vercel.json`. What a visitor's browser stopped, or would have
  stopped, is an issue in the Issue Manager (`csp:…`). Images cannot be enforced while
  Market News shows pictures from whatever address a feed names. Vercel's own toolbar
  on a preview deployment is a script from another host and stays away.
- **Keep new server features in separate functions.** The main function is close
  to its deploy size guard of 4.25 MB. `node scripts/build/strip-edge-function.mjs
--check` says how close without changing a file, and
  `src/__tests__/edge-function-payload.test.ts` fails a change that goes over.
  The guard cannot move again: Supabase refuses 5 MB, which it measures about 15%
  above the raw bytes. When the test fails, first look for a shared module the
  server uses a small part of, because it ships whole. Two savings must not be
  undone: server code imports the firm's half of the client compliance record
  from `shared/compliance/clientComplianceReview.ts`, not from
  `clientCompliance.ts`, and nothing under `src/supabase/functions` imports
  `shared/quality/issueRecommendations.ts`. After that the answer is the split in
  `ROADMAP.md` §7.4.
  The eight small functions are listed in
  [`architecture/overview.md`](architecture/overview.md#backend-edge-functions).
  They import the main function's checks rather than copying them, and nothing in
  the main function imports them (a graph test each, except
  `operating-manual`). The workflow deploys them after the main one, `wills`,
  `notifications` and `funds` first. `funds` also takes pg_cron's
  `fund-fact-sheet-refresh`, which reads each fund's fact sheet monthly and
  puts new figures up for a super admin to approve (Monthly update, in the
  fund library; nothing is saved to a fund until then), and `fund-link-refresh`, which
  keeps the fact sheet links on the newest sheets without a model; both job routes are above the session guard, behind
  the cron token, as is `GET /funds/website`, the public "Our Funds" list,
  which returns only that page's fields. A super admin adds a product provider's fund
  list there from its Excel or CSV file, matched on ISIN so no fund is listed twice.
  The `operating-manual` function follows them.
  Then `calculators`, `reports`, `agent-hub` and `advice-records`.
- **What an outside agent may do is set by switches, and a new tool starts off.**
  `src/shared/agent-hub-tools.ts` is the one list of tools; the MCP server and the
  Agent Hub's Tools tab both read it. A connection with no `tasks` value has its
  tasks on, because it is older than the switch. No `makesTasks`, `clients` or
  `submissions` value means off. A call notes its time through `touch_agent`,
  which changes only the times: writing the whole connection there could undo a
  switch or a pause saved at the same moment. An agent only suggests a skill or a
  procedure; a super admin publishes it. The older MCP addresses, on the main
  function and the website, must keep passing calls on (`agent-hub-forward.ts`),
  because connectors still use them. Nothing here starts an outside agent: its
  schedule is in its own tool. See
  [`runbooks/password-manager.md`](runbooks/password-manager.md) and
  [`runbooks/agent-tasks.md`](runbooks/agent-tasks.md).
- **A submission has at most one task**, and from then on the task decides the
  submission's status
  ([how](../src/components/admin/modules/tasks/README.md#a-task-made-from-a-submission)).
  The daily email routine ("To-Do List Automation") still writes its cards
  straight into storage, not through `create_task`.
- **The policy summary PDF's "Important information" text is the design's, as the
  owner approved it** (GUIDELINES §23.1): change it only when the owner asks. Its
  estate page takes the last will from the `wills` table when the client has one,
  else from the older record (`will:<clientId>:last_will:`); a living will is only
  in the older records. The "Proceeds on death" screen reads the same figures from
  `GET /reports/proceeds/:clientId`, so the two agree.
- **The public website's two designs share their data and live logic**
  (`homePageData.tsx`, the `*PageData.ts` files, `useLoginForm.ts`,
  `useSignupForm.ts`, the e-sign hooks): change the shared file. Only About, Why
  Us, Team, Careers and Press hold their copy twice, until the legacy design is
  deleted. The statutory figures the service pages quote come from
  `src/shared/tax/taxYear.ts`, and `serviceFigures.test.tsx` holds the FAQ
  answers to the same table. The site loader, the offline screen and the status
  screens are not behind the design switch, because the portal and the admin use
  them. The unit suite runs with `VITE_SITE_DESIGN=legacy` (`vitest.config.ts`),
  because the page tests outside `src/site` cover the rollback; the Navigator
  page tests mock the switch.
- **The public website fills the screen.** Heading sizes are in px, because the
  root font size is 14px and the boards are drawn on 16px. Every page runs the
  full width between one margin (`--nw-gutter`) and one limit (`--nw-page`), and
  `fullWidthLayout.test.ts` fails a stylesheet that brings a narrow column back.
  From 1,700px the page is drawn larger with CSS `zoom` (`--nw-scale`), which
  multiplies `vw` and `vh` too: divide a size taken from the screen by
  `--nw-scale`, and multiply a stylesheet distance by `pageScale()` before
  comparing it with a place on the screen.
- **The knowledge index rebuilds in steps; do not make it one request again.** One
  request for every source hits the Edge CPU limit (`546 WORKER_RESOURCE_LIMIT`).
  `rebuildIndexStep` in `vasco-rag-service.ts` does a bounded part, and the screen
  calls again while `done` is false. A source whose text has not changed costs a
  hash, not an embedding call. `indexAllArticles()` has no budget and is for tests
  only. A linked web page in Knowledge is fetched only from public http(s) hosts.
  A hostname that resolves to a private address is not caught, which is acceptable
  only because creating a link is admin-only.
- **Signup creates an unverified account, on purpose.** `auth-signup.ts` passes
  `email_confirm: false`, so nobody can sign in with an address they do not own.
  Do not flip it back. If a new client reports "Invalid login credentials", the
  confirmation email almost certainly did not arrive: look for the send failure in
  the Edge Function logs and send them to `/verify-email`, which resends the link.
  The sign-in screen's own resend button is not a reliable fallback, because it
  shows only when Supabase answers `Email not confirmed`. `POST /auth/confirm-email`
  (super admin) is the last resort.
- **Client numbers (`NAV-ZA-0001`) are issued by the database, nowhere else.** The
  trigger `kv_personal_info_client_number` issues one when a client's
  `personal_info` is written, keeps it in `client_numbers` and copies it onto the
  profile as `clientNumber`. Do not generate, edit or reuse a number in code. It
  never changes, even when the client moves country. The super admin's test profile
  has none, by design.
- **CORS is not authorization.** `requireAuth` and route-level permission checks
  are the security boundary. Do not harden CORS in a way that bricks production
  when a secret is missing.
- **`npm run build` dirties the tree.** It regenerates `public/sitemap.xml` and the
  other SEO files. If the build was only a check, restore them before committing;
  `npm run verify` does it for you.
- **`pg_cron` reports `succeeded` for a job that did nothing.** `net.http_post`
  only queues the request, so the job is green whether the answer is 200, 401 or 404. A run that
  a function refuses or fails is an entry on the Issues screen; for the rest,
  [`runbooks/scheduled-jobs.md`](runbooks/scheduled-jobs.md) says how to tell.
- **`cron.job_run_details` and `net._http_response` are kept small on purpose**, by
  the two nightly `db-maintenance-*` jobs. Unpurged, they once used up the disk's IO
  budget ([`INCIDENTS.md`](INCIDENTS.md), 2026-09-13). Do not `count(*)` or scan
  either table on production, and do not let a processor rewrite a KV row on every
  tick just to move a timestamp (`IDLE_HEARTBEAT_INTERVAL_MS`).
- **Scheduled work must not scan a whole namespace to find nothing.** Filter in
  Postgres, with `kv.getByPrefixWhereFieldEquals` and an index. `kv.getByPrefix` is
  for one-off admin reads, not for anything on a timer.
- **No scheduled work runs in the admin browser tab.** A job that must run belongs
  in a cron job, not in whoever has a tab open.
- **The delivery cron cadence and the studio's stale threshold move together.** The
  two email delivery jobs tick every 2 minutes and may skip a heartbeat for up to 2
  more, so `SCHEDULER_STALE_AFTER_MS` is 10 minutes. Change one and work the other
  out again, or the Newsletter screen reports a fault that is not there.
- **Compliance claims only what a person did.** The module
  (`src/components/admin/modules/compliance/`, rules in `src/shared/compliance/`)
  was rebuilt from scratch in November 2026, and nothing reads what the old one
  stored. There is no Home Affairs, CIPC or Master's Office connection: staff
  confirm an identity, a registration or an owner from a document. Beneficial
  owners are worked out at 5% from what staff typed in. Do not add wording that
  implies an automatic check. The programme PDF states the automation settings as
  recorded, because these are not acted on yet: profile-change triggers, the
  adviser task, overdue escalation days, staff re-screening months and blocking
  application approval.
- **Compliance has one stricter permission.** Elsewhere an account with no
  capabilities ticked has all of them. Compliance's `approve` must be ticked, on
  the server (`compliance-http.ts`) and on screen. It gates approving a report or
  the RMCP, reopening a sanctions stop, and reading the Reports to the FIC
  register. Any admin can raise a concern into that register without reading it
  (no tipping off). A concern or sanctions email names nobody (FICA s29).
- **No risk report can start until the RMCP is approved** (FICA s42(2B)), and each
  report keeps the version it was scored under. A finished report is frozen: the
  page and the PDF print its `snapshot`. Reports finished before 29 November 2026
  have none, and no `relationship` block: read that only through
  `relationshipOf()`. A client report needs a purpose and a source of funds, and a
  source of wealth when the rating is High or the person is politically exposed.
- **Sanctions screening is only as good as the uploaded lists.** Staff upload them;
  nothing fetches one, and a check against an empty list proves nothing. A list
  version is screened once: someone who becomes a client later is screened by their
  own risk report. A date of birth only lowers a score; it never hides a close
  name. Confirming a match on a related person does not mark that person's own
  client profile. The nightly job is bounded per call (`RESCREEN_PAIR_BUDGET`), so
  use "Screen everyone" for a very long list. Its heartbeat is under RMCP →
  Automation.
- **Every "today" in Compliance is the South African date**
  (`src/shared/compliance/calendar.ts`). The nightly job runs while the UTC date is
  still yesterday's.
- **Known limits in Compliance.** Complaint references are read, then written, so two
  at once can repeat one. `listAll` scans are unbounded. FIC
  deadlines skip weekends but not public holidays, so they err early. Evidence files
  are not virus-scanned, and removing one deletes it for good. A failed
  notification is not retried; `NW_COMPLIANCE_NOTIFY=off` stops them and
  `NW_COMPLIANCE_NOTIFY_TO` replaces the recipients.
- **Staff identity numbers are personal information.** `GET /personnel/list` leaves
  them out of other people's rows unless `maySeeStaffIdentity` allows it.
- **The wording of the practice's forms lives in production, not here.** The nine
  compliance forms are `resource:<id>` rows in `kv_store_91ed8379`. Change them in
  the form builder, and only when the owner asks (GUIDELINES §23.1). The owner
  chose to keep two phrases in the Consent form exactly as written: "his three
  administrative assistants" and "store and dispose". The printed footer comes from
  `src/config/companyFacts.ts`, not from the form. How forms, uploaded PDFs, packs
  and the letterhead work is in the
  [Resources README](../src/components/admin/modules/resources/README.md).
- **Sending a form to a client is half built, on purpose.** Send makes a link that
  takes one submission and closes after 30 days, and the link's random id is its
  only credential. The table refuses any change to a submitted row (GUIDELINES
  §25.4). Nobody can read the answers in the admin yet and nothing emails the link,
  so Send shows to super admins only, marked Soon.
- **Do not bring Honeycomb or Beeswax back in passing.** The owner dropped it on
  2026-11-24: "not a workable solution". What its checks wrote is still in the KV
  store, unread.
- **Policy details have two write paths, on purpose.** The portal worker and the
  Review tab's template upload stage a run that an adviser publishes. The portfolio
  table (the Integrations **Portfolio** tab, and `/integrations/portfolio-table`
  for outside agents) applies directly after its own preview or `dryRun`. Both
  publish through `publishSyncRun`, so locked fields hold, provenance is kept and
  client totals follow. **Agent updates are automatic, by owner decision
  (2026-10-01)**, including those an agent writes straight into the database: do not
  add a review step without a new decision. Each agent has its own token, and the
  name on its writes comes from the token, never from the request body. A policy's
  PDF has two doors as well, the app's upload and the intake for agents with no
  login. Both store through `replacePolicyDocumentForPolicy`; keep it that way.
- **Go through the FNA registry, never a hand-written URL.** The six FNA and INA
  wizards are one flow, and a hand-written URL map once sent two of them to routes
  that do not exist. The rules are in
  [`architecture/fna-wizards.md`](architecture/fna-wizards.md).
- **Investments have one goals store: "Goals", which is the Investment INA.** The
  code, routes and keys keep the `investment-ina` name. The Goal Planner was retired
  on 2026-11-24 because it kept a second list with different maths, so do not add
  another. The profile's `planningProfile` holds planning inputs only (retirement
  age, income target, capacity for loss) and points to Goals. No FNA wizard reads it
  yet.
- **The public site states only checkable facts about the firm.** Claims come from
  `src/config/companyFacts.ts`, and `companyFacts.test.ts` fails if the removed
  figures return. Reviews come only from `src/config/publishedReviews.ts`, each with
  a public link and a date; the list is empty, so the section is hidden. The firm is
  presented as founder-led: do not bring headcounts back.
- **The public calculators are one list**,
  `src/shared/calculators/public-calculators.json`, which the pages, the prerender,
  the share pictures, the sitemap and `llms.txt` all read. Adding a calculator to
  the admin never publishes it. They are a tab on Resources, not a header item, at
  the owner's request. A visitor's figures stay in the page: never in the address,
  storage, history or an analytics event. They leave it only when the visitor asks
  for the report by email, and then the `calculators` function works the answer out
  again itself.
- **Link previews read only the prerendered head.** WhatsApp, LinkedIn and the rest
  never run the app. `scripts/seo/seo-static-data.mjs` writes the tags at build
  time, and `middleware.ts` answers preview bots for an article published since
  (`src/middleware/share-meta.ts`). The two must write the same tags
  (`share-meta-parity.test.ts`). WhatsApp keeps a picture under its address, so each
  card's address carries a fingerprint: after redrawing one with
  `scripts/seo/generate-share-images.mjs`, run `npm run share:versions`. Keep a card
  under 300 KB, or WhatsApp drops it.
- **Tooling changes ship separately from runtime fixes.** New hooks, required
  scripts, CI checks and formatter sweeps change how every future change is
  made, and have blocked a hotfix before.
- **A profile patch must say `mode: 'merge'`.** Without a mode,
  `POST /profile/personal-info` guesses from the payload's size, and a payload it
  takes for a whole record replaces the stored one. A save of six address fields
  once erased the rest of a client's profile. Every caller in the app now sends
  `merge`.
- **The client compliance record has a client's half and the firm's half.** Both are
  on `user_profile:{id}:personal_info`: `complianceDeclarations`, which the client
  edits under Profile and staff edit in the client drawer's Compliance tab, and
  `complianceReview`, which is the firm's. The Edge Function strips the review from
  a client's save and never returns it to them (`STAFF_ONLY_PROFILE_FIELDS`). The
  review intervals in `clientCompliance.ts` are defaults for a review typed in by
  hand; a review from a risk report uses the RMCP's.
- **The admin audit trail is append-only.** `admin_audit_log` refuses UPDATE, DELETE
  and TRUNCATE for every role, and nothing deletes old entries. Who did it comes
  from the verified session, so any code that verifies a token itself must call
  `noteRequestActor`. Every staff write that succeeds is recorded, with or without a
  `record` call. A POST that stores nothing goes in `NOT_AN_ACTION_RE`, by exact
  route. A router whose entries must stay off the screen calls
  `noteRestrictedRequest()`, and reads go through the SQL functions, which leave
  restricted entries out. Sign-ins and refused requests are not recorded yet
  (`ROADMAP.md` §9e).
- **Read needs analyses through `repositories/needs-analysis-repository.ts`.** Each
  planning area keeps its keys differently, and guessed prefixes once told clients
  with a published analysis that they had none. A client is given only what is
  published; a draft is counted, never shown to them. Staff see both: the published
  analysis and the draft the adviser is working on (`currentAnalyses`).
- **Read a client's file through `repositories/client-file-repository.ts`**, never
  from the profile row alone. A client who was imported or added by staff has an
  application waiting for approval, and until then much of what the practice entered
  stands only there: for many of them the ID number and the address. The repository
  gives the file as an approval would complete it and names what it added
  (`_answersFromApplication`), which is never stored. The will chat reads the row
  alone on purpose, because the rest would go to an AI model.
- **A client has an address to write to and one to sign in with.** Most have one for
  both. Somebody who shares a relative's mailbox signs in with an address that was
  made up for them (`client-email-identity.ts`). In every list `email` is where to
  write and `signInEmail` the login. Find what belongs to one person by their id or
  their sign-in address, never by the mailbox.
- **A question nobody answered stays open.** No form starts with an answer about a
  person, and staff read "Not recorded" until there is one. Records from before
  December 2026 can hold what the old forms filled in by themselves; `isAnswer` in
  `src/shared/client-profile/unanswered.ts` knows those values. A paper is "on file"
  only when its file is stored (`storedFile.ts` beside it).
- **The client portal shows only what is recorded or published.** A need, a gap or a
  verdict appears only from a published needs analysis; without one an area reads
  "Not reviewed". Cover that the client took out after the analysis counts towards
  the gap, and the row says so (`coverSince.ts`). A figure the record does not hold
  reads "Not recorded" or "—", never R 0. No score is defined for a client, so none
  is shown. Home uses the adviser Overview's own parts with `audience="client"`, and
  the client report and the portfolio schedule read the same plan, so they cannot
  disagree: change the shared part. Not built, because no record or channel holds it:
  a reply to a message, a document the client uploads, an identity and compliance
  checklist, an emergency-fund figure and a notification settings page.
- **A change request comes from the client's own session**, through
  `POST /client-portal/change-requests` and for one of their own active policies.
  Its status follows its To-Do task. Nothing else takes a submission from outside: each
  website form has its own route, and the open `POST /submissions` is gone.
- **A campaign reaches each person once.** The wizard gives a message its id and the
  first send claims it, so a repeat only reports. A scheduled send that dies part-way
  is marked failed after 15 minutes and never retried. One scheduled message goes out
  a minute, so each has a whole Edge Function to itself. A send is refused when its
  files times its recipients pass 200 MB. Merge fields come only from
  `src/shared/communication/mergeFields.ts`.
- **The email templates screen lists only what is sent.** `DEFAULT_TEMPLATES`
  (`email-core.ts`) holds a template only if a sender reads it, and a stored row holds
  only what an admin changed. The body is `bodyHtml`; `content` in old rows was never
  sent. Do not give an update schema a default: `.partial()` keeps it, which once
  blanked subjects and emptied groups.
- **A client profile never opens on old data** (owner's rule, 2026-10-12). Opening one
  resets every cached query whose key names the client and fetches the record fresh
  from `GET /profile/client-record/:userId`. The drawer waits for it, and shows an
  error rather than a cached copy (`ClientDrawer.freshOnOpen.test.tsx`). A new query in
  the drawer must keep the client id in its key, or the reset cannot find it.
- **E-sign keeps two rules in shared code**, so change them there, not in a renderer or
  a route: `src/shared/esign/fieldText.ts` (how a value sits in its box, on screen and
  in the PDF) and `src/shared/esign/fieldReferences.ts` (what rules and formulas point
  at when fields get new ids). `esign-round-trip.e2e.test.ts` drives the whole path
  through the real routes. "Require OTP" is the sender's choice for each recipient
  (owner, 2026-11-17). Later signers see earlier signers' answers, read-only. The page
  manager is off when an envelope has more than one document.
- **A client sees the documents sent to them, and nothing the practice keeps about
  them.** The portal lists them, opens them for signing and downloads the signed
  copy (`envelopeForClient` in `esign-client-envelope-view.ts` names the fields a
  client is sent). A signer picked from the client list is that client and nobody
  else on the same address; one who was typed in is known by the address alone. The
  certificate, the unsigned original and the activity log stay with the practice:
  `requireOwnedEnvelope` refuses a client there on purpose.
- **Error monitoring is in-house: the admin's Issues module.** Its rules:
  - A report that cannot lead to a fix is named in `src/shared/quality/runtimeNoise.ts`,
    which the browser reporter and both ingest routes refuse.
  - An issue is one row, and every occurrence is a row in `quality_issue_events`. Only
    `quality-issue-events.ts` writes them, at most 120 an hour for an issue, and they
    are deleted after 90 days. An event holds the user's id, never an email address or
    the raw user agent.
  - A resolved issue reopens only when the release with the fix, or a later one, hits
    it. Releases are ordered by commit time, and a signed-out report cannot add one.
  - A task the module makes is open only while an unresolved issue links to it. A
    recurrence reopens the same task.
  - Ignore rules and merges are worked out on read, and nothing is rewritten. A merge is
    a pointer. Pointers never chain, and one issue holds 25 at most: the database
    function `merge_quality_issue` keeps both rules, because two admins merging at once
    broke them in code.
  - A filter that cannot be read must not lose an error: the report is kept.
  - Source maps are private. `middleware.ts` answers 404 for every `.map` without a
    grant that lasts a minute. **A `dist/` served by anything other than Vercel has no
    such gate**, so only a Vercel build writes maps (`NW_SOURCEMAPS=true` forces them
    on).

## Open operator items

These need a dashboard, a credential or the owner. An agent can prepare and check
them but cannot complete them.

- **Bring `navigatewealth.co` without `www` back.** On 29 December 2026 it answered
  nobody, and since when is not known. Whoever types the address, and whoever presses an
  article link in an email sent between June and December, sees an error page. Two steps,
  one in Vercel and one at the registrar:
  [`runbooks/deployment.md`](runbooks/deployment.md#the-apex-host-serves-articles-on-purpose).
  Closed when the checks at the end of that section answer as described.
- **Try links on a phone that has the app installed** (issue #671). A link to the website
  or to a document opens that page in the app, also while the app is open. It was tried
  in Chrome on a computer, not yet on Android or an iPhone.
- **Make the backups run.** The largest open resilience gap. The `weekly-backup`
  workflow has three legs and none has ever run, because their secrets are not
  set: every green run skipped every step. Set `NW_BACKUP_PUBLIC_KEY` first. The
  repository is public, so nothing is backed up without a key to encrypt it to.
  Closed when a run shows every leg `true` in its job summary, not before.
  [`runbooks/backup-and-restore.md`](runbooks/backup-and-restore.md)
- **Set the platform's signing certificate** (audit H-5). Set
  `NW_ESIGN_PLATFORM_P12_BASE64` and `NW_ESIGN_PLATFORM_P12_PASSPHRASE`, then
  `NW_ESIGN_REQUIRE_ENV_CERT=true`, and rotate the key. Until then
  `esign-pdf-protect.ts` uses its fallback and logs a warning.
- **Require the second sign-in step for staff.** Built, and off until
  `NW_STAFF_2FA_ROLES` is set. Check that staff receive the email first. The step
  lasts three hours, then the open page asks for a new code in place. Until
  29 December 2026 it also stopped everybody who wanted to replace a forgotten
  password, so do not go back to an older version with it on.
  [`runbooks/staff-two-factor.md`](runbooks/staff-two-factor.md)
- **Check the two admin allow-lists.** `SUPER_ADMIN_EMAILS` and `NW_ADMIN_EMAILS`
  grant a role by email address, so every address in them must already have an
  account.
- **Move every staff role into `app_metadata`.** The server no longer reads a role
  from `user_metadata`, and in September 2026 some accounts carried theirs only
  there. The Personnel page names them to a super admin and sets the role with one
  button, "Set their role". Whoever is signed in then has to sign in again.
- **Decide whether other staff roles may work in the admin.** Only administrators can
  open it (`requireAdmin`, `canOpenAdmin`). A colleague invited as adviser,
  paraplanner or compliance officer reads that their account is ready and that the
  admin is not open to them yet. The server already goes by the modules and actions a
  super admin gave a colleague (`admin-modules.ts`). Opening the admin to another role
  still needs the checks by role changed, and an adviser may see only their own clients.
- **Decide how a client gets an adviser.** The data, the portal's "My adviser" page and
  the access rules are there. No screen assigns the first one.
- **Decide whether staff close a client's account themselves.** The server can close one
  and open it again (`closeAccount`, `reinstateAccount` in
  `client-management-service.ts`). No screen offers it: staff can only suspend.
- **Decide whether deleting a signature document for good removes its files.** "Delete
  permanently" and the retention sweep remove the envelope, its signers and its audit
  trail. The uploaded and the signed PDF, the certificate and the attachments stay in
  storage, and the retention settings say so.
- **Settle one consent text for signing.** The certificate prints the text from
  `esign-consent-registry.ts` as "shown to each signer, word for word". The signing page
  shows a longer one of its own (`ConsentDialog.tsx`) and records no version. One text
  should be shown, recorded and printed. Its wording is the owner's (`GUIDELINES.md` §23.1).
- **Rotate `SUPER_ADMIN_PASSWORD`.** It now only authenticates scheduled calls
  (`cron-auth.ts`), but until September 2026 it could do more.
- **Set `NW_ALLOWED_ORIGINS`** once every origin is known. Until then the
  permissive fallback above is load-bearing. The store app's two origins need not
  be listed: the code adds them.
- **Decide how long an emailed link lasts.** One Supabase setting (Authentication →
  Sign In / Providers → Email → "Email OTP expiration") decides it for the welcome
  email, invitations, confirmations and password resets: an hour unless somebody
  changed it, a day at most. An agent cannot read it. No text may promise a time
  (`link-lifetimes.test.ts`). Look at it before approving many imported clients at
  once: each of them gets the welcome email with such a link.
- **Give the letterhead the directors' names.** It prints without them.
- **Settle the postal code.** `companyFacts.ts` says 0157, confirmed in October 2026;
  in November the owner said 0178. The legal PDF's footer leaves it off until then.
- **Start the social pipeline.** Run `supabase/cron/social-automation-jobs.sql`,
  connect the X account in Buffer, and create the two weekly Routines.
  [`runbooks/social-automation.md`](runbooks/social-automation.md)
- **Connect the first outside agent** to the Agent Hub: add the platform account
  agents sign in with, write the first skills, add the connection. Super admins
  open the hub without a second step; the code step in `vault-unlock.ts` is
  dormant. [`runbooks/password-manager.md`](runbooks/password-manager.md)
- **Give each portfolio agent its own token.** Issue one per bot under
  Integrations → Portfolio, see its first dry run answer 200, then revoke the
  carried-over token `shared`. Run a bot every few hours, not every few minutes.
  [`runbooks/portfolio-table.md`](runbooks/portfolio-table.md)
- **See the first policy document arrive from an agent.** The intake is live.
  Closed when a real hand-over reads `processed`.
  [`runbooks/policy-document-intake.md`](runbooks/policy-document-intake.md)
- **See that the will builder is ready whenever its switch is on.** Clients and
  visitors are offered it as soon as an admin switches it on in AI Management, and
  nothing checks the conditions in `ROADMAP.md` §9d for them. `ANTHROPIC_API_KEY` must
  be saved: without it every draft ends as `failed`. A signed-in admin's
  `POST /functions/v1/wills/drafting/check` answers `{ "ready": true }` when it is.
- **Switch on push notifications.** Set the two Firebase secrets in
  [`architecture/push-notifications.md`](architecture/push-notifications.md#switching-it-on--operator-steps).
  Until then every send is logged as `not_configured` and nothing fails.
- **SubQ, a second AI provider, is optional.** It is built and off. To try it, save
  `SUBQ_API_KEY` and set `OPENAI_SUMMARY_MODEL` to a `subq-`
  model; a failure falls back to OpenAI. Nothing else may use it, because the other
  callers have no fallback (`ai-model-config.ts`).
- **Remove the merged branches.** 36 branches on GitHub hold nothing that `main` lacks.
  The list, with one command that removes them and the way to bring one back, is
  [`archive/2026-12-merged-branches.md`](archive/2026-12-merged-branches.md). Decide what
  happens to the other 68, whose work never reached `main`.

### In place, and changed only by an operator

Nothing here is waiting to be done. Each lives in a dashboard, a secret or a
routine outside the repository, so an agent cannot change it.

| Item                             | State                                                                                                                                                                                                                                                                                                                                                                                                              | Detail                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Newsletter Routine               | A Claude routine runs on the 27th of each month at 07:41 SAST with the `newsletter-monthly-generate` skill. It leaves a draft that waits for an admin's approval, and stops if the month already has an issue.                                                                                                                                                                                                     | `runbooks/newsletter-intake.md`     |
| Market artwork                   | Every 14 days the server finds three market events, writes the words and has nine pictures drawn (`social-market-artwork`, hourly). They are drafts: a person saves them to Assets, and only from there can they be published. The switch is on the screen, Social & Marketing → AI generator → Market artwork.                                                                                                    | `runbooks/social-automation.md`     |
| Agent updates to policies        | They apply without approval, by owner decision, and the client's totals follow within seconds. If a client's totals stay stale, start with the runbook.                                                                                                                                                                                                                                                            | `runbooks/client-totals-refresh.md` |
| Ask Vasco — OpenAI key and model | Vasco uses the `OPENAI_API_KEY` Edge Function secret. Replacing the key is a dashboard action (Project → Edge Functions → Secrets); nothing in the code names a key. Vasco then picks the newest model that key can serve, shown per place in AI Management › Overview. To hold a place on a cheaper or specific model, set `OPENAI_VASCO_PUBLIC_MODEL`, `OPENAI_VASCO_PORTAL_MODEL` or `OPENAI_VASCO_TEAM_MODEL`. |
| Document summaries, OpenAI model | Uses the first model in `SUMMARY_MODEL_PREFERENCES` that the account serves. `OPENAI_SUMMARY_MODEL` pins one. An entry that names `gpt-4o` was written by the fallback: look for `Responses API failed` in the function logs.                                                                                                                                                                                      | `client-document-summaries-ai.ts`   |
| Supabase password policy         | The leaked-password check is on. The minimum length of 12 is set in the dashboard and cannot be read over the API.                                                                                                                                                                                                                                                                                                 | Supabase dashboard, Authentication  |

## Open security follow-ups

What the June 2026 audit
([`archive/2026-06-security-audit.md`](archive/2026-06-security-audit.md)) and the
September 2026 auth review left open. The audit's H-5 is an operator item above; its
last findings in the code (H-11, M-7, M-12 and L-9) are closed.

Code:

- **Key a saved signature by firm** before a second firm is onboarded.
- **Give the newsletter's unsubscribe link a token per person.** Links already sent
  carry only an address, so a request without a token needs a confirm-by-email step,
  not a refusal: a POPIA opt-out must keep working.
- **Finish the admin permissions on the server.** On every route for staff it asks for the
  colleague's module and for their right to change, delete, send, approve or publish there
  (GUIDELINES §12.4). Three rights that a super admin can tick do nothing yet: `approve` in
  Issues and in Submissions, and `publish` in Resources. The Locked module's code and the
  terms and approval gates still need the check.

Owner or operator, because each is a production change:

- **Move the second sign-in step to Supabase's own MFA, with a CAPTCHA.** The custom
  step guards the Edge Functions, not Supabase's sign-in service itself.
- **Take table grants away from `anon` and `authenticated`** on the six legacy tables
  the app never uses, and stop new functions being executable by them by default.
- **Make the message attachment bucket private.** A random folder keeps anybody from
  guessing a file's address, but the address works for everybody it is passed on to, also
  after the message was deleted. The bucket also serves the images inside sent emails, so
  those need a public bucket of their own first. The files of a message are opened by their
  stored address, by staff and on the client's Messages page, so those links have to be
  signed then.
- **Give the weekly social routines a narrow database role.**

Dependencies: `npm audit` is held at zero (`quality/baselines/npm-audit-baseline`).
`package.json` `overrides` are security fixes, so scope one rather than remove it.
`pdfjs-dist` stays on `~5.5.207`: 5.6.83 to 6.2.107 can run code from a malicious
PDF (GHSA-hq66), and the way forward is a deliberate move to 6.2.108 or later.
GHSA-86w9 (`node-forge`) and the seven advisories of 28 December 2026 are fixed:
both lock files hold 1.6.0. A bump touches five places: `package.json`, its lock file,
the import in `esign-pdf-protect.ts`, the server's `deno.lock` and two aliases in
`vitest.config.ts`.

### Rules the security reviews left behind

Each was once a hole. The story of each is in
[`archive/2026-12-status-history.md`](archive/2026-12-status-history.md).

- No role is read from `user_metadata`: the account holder can write it.
- An admin cannot reset, suspend or move a super admin, nor a colleague unless they have
  Personnel (`ensureCanAdministerTarget`).
- The browser installs a session only after the second step passes, and the step
  belongs to that session, not to the account. The one exception is the emailed link
  for a password: it opens the page that sets it and nothing else (`passwordOnly`).
- A password change moves `sessionsValidFrom`, with no exception for the caller's own
  token. An exception would keep the session the change is meant to end.
- A guard that protects a client's data goes through `client-access.ts`. A write that
  only staff may make uses `requireStaffClientAccess`; `requireClientAccess` admits
  the client.
- Every e-sign sender route refuses a client (`esign-sender-admin-gate.test.ts`). No
  signer secret leaves the server except the caller's own token.
- Compare secrets with `constantTimeEqual` (`shared-secret-compare.test.ts`).
- Meter an AI route after its own auth has verified the user, on the endpoint that
  calls the model and not on a whole prefix (`ai-usage-limit-coverage.test.ts`).
- Signup answers a known address exactly as a new one, in status and in body. The
  client list is confidential.
- A link that sets a password is built only from the allow-list
  (`isTrustedRedirectOrigin`), never from the request's own `Origin`.
- A client's own save never changes who their adviser is, or any field the server
  owns. On a document it can change only the star and the viewed mark.
- A public article read returns only `PUBLIC_ARTICLE_FIELDS`.
- Limits and signing evidence take the address from `CF-Connecting-IP`, not from
  `X-Forwarded-For`, which the caller controls.

## Known benign log noise

Not defects. Do not open an issue for these on sight; open one only if the
rate changes or a user-facing error appears beside them.

- **PostgREST `Warp server error: Thread killed by timeout manager`.** About
  90 to 100 lines an hour, flat around the clock (2,200 or so a day), measured
  2026-11-13 on `postgrest_logs` (#445). It is PostgREST's HTTP server closing a
  connection that sat idle or slow, and it shows no 5xx on the Edge Function and
  no Postgres ERROR beside it. The rate does not follow user traffic, so it is
  not request failures. Worth a second look only if it climbs well above that
  band, or lines up with Edge 5xx.

## Where money, not work, is the blocker

When answering "is this production grade?", give both halves: whether every box
that work alone can close is closed, and, for each box left open by a spending
decision, the decision, the compensating control, and the residual risk. Never
report one of these as merely "unchecked", and never quietly recategorise it as
done.

| Item                   | Decision                                 | Compensating control                                                                                                                                                                                                                               | Residual risk                                                                                                                                      |
| ---------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staging project        | Not affordable                           | Vercel previews; `quality-check` and `e2e-smoke` both required                                                                                                                                                                                     | Migrations meet production's data for the first time there. A test applies every file to an empty database first                                   |
| Point-in-Time Recovery | Declined at ~$100/mo for 7-day retention | Supabase daily backup (7-day). A weekly off-vendor dump with a restore check, a weekly Storage archive and an Object Lock copy are built but **have never run**: every leg is skipped until its secrets are set (see "Make the backups run" above) | RPO up to 24 hours: a failure at 23:00 can lose that day's work. The compensating controls raise the disaster floor; they do not narrow the window |

Everything else is achievable at no additional cost, so anything else still open
is work not yet done, not budget.

## Known debt, tracked not blocking

- **A legal document downloads as pictures of its pages.** The layout is
  `LegalPdfNavigatorLayout`, and the download goes through html2canvas. Next: make a
  text PDF once, when the document is published, and store it with the version. The
  paged.js rollback (`?legalPdfRenderer=paged`, `legalPdfQa.ts`, `LegalPdfQaPage`)
  was kept for one release and can go.
- **Company facts live in one place; the copies outside the code were
  reconciled on 2026-10-18.** Address (First Floor, Milestone Place Block A,
  25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157), phone, `info@` as
  the only mailbox, office hours 08:30–16:30, English and Afrikaans, in-person
  or online meetings, and tax through Profin Accounting are in
  `src/config/companyFacts.ts` (owner-confirmed, October 2026). Three copies are
  data, not code:
  - **Ask Vasco prompt: republished**, last on 2026-12-28. It says that the firm
    advises clients nationwide, gives the office's street address, the phone
    number, the email address and how to book, answers a question about fees in
    the words of the website's FAQ, and tells Vasco to turn away what has nothing
    to do with money or the firm.
    `ai:prompt:vasco-public:public:active` and `:draft` hold the code seed word
    for word. Each earlier prompt is kept as a version, so the admin AI prompt
    editor can roll back to it.
  - **E-sign platform certificate: retired, replacement pending.** The
    2026-02-25 certificate carried the old organisation name and city, so its copies
    were set to expire on 2026-10-18. The next envelope to complete makes a new one:
    check that the log says "Platform signing certificate generated". To undo before
    then, set `expiresAt` back to `originalExpiresAt` in both copies.
  - **Articles: left as they are.** Some published articles say "our team of
    experienced financial advisors" or carry the "Navigate Wealth Editorial
    Team" byline. The owner decided not to change them.

- **Most of the main function's source is one flat folder** of about 580 files, grouped
  by name prefix. Move one prefix into a folder per pull request, the least imported
  first. `esign-*`, `integrations-*` and `client-*` have the most importers.
- **Much of the data still goes through the KV table** with the service-role key, which
  bypasses row-level security. The `kv-direct-access` ratchet stops it growing while it
  is moved (`ROADMAP.md` §6).
- **Listing a provider's policies reads the whole policy namespace.**
  `listPoliciesForProviderCategory` reads every `policies:client:*` row and filters
  them in the function. The portfolio table does this on every call, so an outside
  agent runs every few hours, not every few minutes. It ends when `policies` moves to
  Postgres
  ([`ROADMAP.md`](ROADMAP.md) §6 and §9a).
- **Tracked asset weight, and the clone size behind it.** `src/assets` holds the
  originals of the pictures the site shows, about 47 MB. The build serves
  smaller copies: `figmaAssetResolver` prefers a generated `.webp`, then a
  committed `.webp`/`.avif`/`.jpg` sibling. The originals nothing used, 815 MB
  of them, were deleted on 2026-12-27; `git checkout 867e203 -- <path>` in a
  full clone brings one back. Two tests keep it so:
  `src/__tests__/unused-images.test.ts` fails on a picture nothing uses, and
  `src/__tests__/tracked-file-size.test.ts` holds a ceiling on any tracked file
  and a 2 MB cap on anything **new** under `src/assets/` or `public/`. The
  deleted weight is still in history, so a full clone is as large as before and
  a shallow one is not. Reclaiming it is a separate decision: it means a
  `git filter-repo` rewrite and a one-time re-clone for every collaborator, and
  it has not been done.

- **Left over from the FNA lifecycle.** "Delete" archives a Risk FNA and removes any of
  the other five. An adviser's changes in the wizard are not saved in the client's
  intake (View → Resume draft restores the client's own answers). The eight intake
  drafts from before 2026-10-10 that are on no client's list belong to a test account,
  so they need no backfill.
- **Coverage floors stop a fall; they are not a target.** They are in
  `vitest.config.ts` for the app and `quality/vitest.config.server.ts` for the Edge
  Functions. Report the two as separate figures.
- **Every admin call waits for a cold worker, and the function's size is most of the
  wait.** Almost every request starts a fresh worker: about 1.4 s for the main
  function, against 0.25 s for a one-file function in the same project (measured on
  2026-10-11,
  [`runbooks/edge-function-latency.md`](runbooks/edge-function-latency.md)). The admin
  already loads modules on demand (`admin-shell-static-graph.test.ts`), keeps a query
  cache per person and reads a client's policies once. Next: the loaders that still
  fetch in an effect, then a small function for the busiest admin reads, then fewer
  calls a screen.
