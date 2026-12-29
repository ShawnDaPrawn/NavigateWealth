# Status and roadmap history, to December 2026

**What this is.** Passages moved out of [`docs/STATUS.md`](../STATUS.md) and
[`docs/ROADMAP.md`](../ROADMAP.md) on 27 December 2026, when both were cut back:
the first to what is true today, the second to work that is not done. They are
kept as they were written.

**It is history.** It tells you how things came to be the way they are, what was
tried and when. It does not describe the present: numbers, file names and "still
open" remarks were true on the day they were written and are not kept up. For
today, read [`docs/STATUS.md`](../STATUS.md). For the work that is left, read
[`docs/ROADMAP.md`](../ROADMAP.md). For what went wrong and the lesson, read
[`docs/INCIDENTS.md`](../INCIDENTS.md).

Nothing was corrected on the way in. Links were pointed at the right folder, and
details that could identify a client were left out.

## The store app and push, as built

Android and iOS apps are set up as a Capacitor 8 shell around the same web build (`capacitor.config.ts`, `android/`, `ios/`, app ID `co.navigatewealth.app`), with the brand icon and splash. Inside the shell the app is portal-only like the installed PWA, registers no service worker, and builds emailed links on the public site; the Edge Function's CORS list always includes the shell's two origins. The `Mobile Build` workflow builds both and keeps an Android debug APK; it does not block a merge. **Not released, and not yet run on a phone.** The Firebase project `navigate-wealth-app` exists and the push plugin is linked into both apps, switched off. Push to the PWA is built as far as the opt-in (the `notifications` function, `push_devices`, `push_delivery_log`, and a "Notifications on this device" card on the client's communication preferences), and e-sign requests and reminders, emailed adviser messages, documents and form requests become a push through `push_outbox`, fed by a trigger on `email_delivery_log`, with each client's devices and recent notifications on the admin client profile's Security tab; and the store app registers from the same card through the native plugin (not yet run on a phone); but the card stays hidden and nothing sends until two Edge Function secrets are set; see [`architecture/push-notifications.md`](../architecture/push-notifications.md). No Apple Developer or Google Play account exists, and there is no biometric sign-in and no deep links, and downloads and new tabs are not adapted to a WebView. See [`architecture/mobile-app.md`](../architecture/mobile-app.md) and ROADMAP §9b.

## The public website's redesign, November and December 2026

The Navigator redesign (`src/site/`) is live: since 2026-11-19 it is the default for logged-out public pages. `VITE_SITE_DESIGN=legacy` (set per Vercel environment, at build time) brings the old design back; unset or anything else serves the redesign, so no Vercel variable is needed. Rolling back is setting `legacy` and redeploying, or Vercel's instant rollback. Pages not yet redesigned render their legacy body inside the Navigator header and footer until their turn. The unit suite runs with `VITE_SITE_DESIGN=legacy` (vitest.config.ts), because the page tests outside `src/site` cover the legacy rollback path; the Navigator page tests mock the switch to `navigator`. The pre-redesign site is also kept on the `legacy-website-2026-11` branch. Done in the redesign so far: header and footer; the eight service pages (`ServicePageTemplate` hands its config to `src/site/pages/NavigatorServicePage.tsx` when the switch is on, so each page's content serves both designs; the statutory figures they quote come from the tax-year table, `src/shared/tax/taxYear.ts`, through `servicePageFigures.ts`, and `serviceFigures.test.tsx` holds the FAQ answers in `faqs.json` to the same table; their heroes and product pictures are one generated photograph series, `src/assets/service-pages/`, whose README holds the art direction; Individuals, Businesses, Advisers and Why Us show photographs from it too); the home page (`HomePage` hands over to `src/site/pages/NavigatorHomePage.tsx`, which reads the same `homePageData.tsx`, FAQs, provider groups and featured articles; its hero, `src/site/sections/HomeHero.tsx`, is one message over one slow film from `public/hero/`, written for search and for clients anywhere in South Africa rather than one city, while the legacy page keeps its carousel; its service cards and the rows on Services are a second generated series, `src/assets/service-cards/`, with its own README); About, Why Us, Team, Careers and Press (each `<X>Page` hands over to `src/site/pages/Navigator<X>Page.tsx`; their copy is duplicated from the legacy page until the legacy design is deleted); Services, the three Solutions pages and Contact (their static copy moved verbatim into `src/components/pages/<x>PageData.ts`, which both designs read); Get a Quote, the quote "your details" step, consultation booking, Ask Vasco and the Resources hub (each keeps the live endpoints, payloads and hooks; booking reads its meeting types and slots from `src/components/modals/consultationBooking.ts`, shared with `ConsultationModal`). Heading sizes are px in `navigator.css` because the site's root font size is 14px and the boards are drawn on 16px. Since 2026-12-27 every page runs the full width of the screen: the header, the sections and the footer share one side margin (`--nw-gutter`) and one limit (`--nw-page`, 2,560px) in `navigator.css`, and `fullWidthLayout.test.ts` fails when a stylesheet brings a narrow column of its own back. From 1,700px wide the whole page is also drawn larger (`--nw-scale`, CSS `zoom` on `MainLayout`'s frame), only in browsers with `currentCSSZoom` (Safari has it from 26.4); the others get the full width at the usual size. Inside that frame `vw` and `vh` are multiplied too, so a size taken from the screen is divided by `--nw-scale`, and code that compares a stylesheet distance with a place on the screen multiplies it by `pageScale()` (`src/site/layout/pageScale.ts`). Also done: the article and newsletter-issue pages, the Legal hub and legal document pages (document text still comes from `/resources/legal/:slug`; helpers moved verbatim into `src/components/pages/legalDocumentContent.ts`), Sitemap, 404, Links, and the newsletter confirm, unsubscribe and link-redirect pages. Also done: the account pages (Log in, Sign up, Forgot and Reset password, Verify email, Verification success); Log in and Sign up run their live logic through `src/components/pages/auth/useLoginForm.ts` and `useSignupForm.ts`, moved verbatim and shared by both designs. Also done: the per-product quote forms (`/get-quote/:service`; the session helpers moved verbatim to `quote/productQuoteSession.ts`), document verification, request completion, the install prompt (its logic in `useInstallAppPrompt`, shared by both designs), the Design System page, and the share images (`public/brand-assets/share/`, named in both `src/components/seo/shareImages.ts` and the prerender's `scripts/seo/seo-static-data.mjs`, which crawlers read). Also done: e-signing (`/sign`); its live logic moved verbatim into hooks under `src/components/esign-signer/hooks/` that both designs run. Every public page now has its Navigator version. The site-wide loader (`src/components/ui/brand-loader.tsx`: the compass mark alone on plain paper, its needle still and a stroke of ink travelling round the ring, with at most one line of words under it; a route change shows no words) is in the Navigator design too; it is not behind the switch, because the client portal and the admin use it as well, so a `legacy` rollback keeps the new loader. The signed-in app's offline screen (`src/components/shared/OfflineScreen.tsx`: the compass mark in range rings with a violet ping, on the same paper and grid) follows it, for the same reason; it borrows the loader's tokens through the `.nwl-tokens` class in `brand-loader.css`. The installed app's Log in and Sign up (2026-11-23) now run the Navigator forms inside an app shell, `src/site/layout/NavigatorAppAuthShell.tsx` (compass mark and wordmark, a Log in / Sign up switch, the card, the FSP line); the legacy design keeps `MobileAuthLayout` there. The error screen and its stale-build "A new version is ready" state (`ErrorBoundary`, full-screen and inline) and the installed app's own 404 (`src/components/pwa/AppNotFoundPage.tsx`, without the website's header and footer, via `MainLayout`'s `bareInInstalledApp`) share one card, `src/components/shared/StatusScreen.tsx`, in the offline screen's family; like the loader it is not behind the switch. A crash's raw message now sits in folded technical details rather than the headline. The Navigator @font-face rules moved to `src/site/styles/fonts.css` (imported by `navigator.css`), which StatusScreen loads on demand.

## Email design

Every platform email is wrapped in one layout, `src/shared/email/emailLayout.ts`, in the Navigator design: paper canvas, an ink-topped white card, a serif headline, violet only on the button, and the ink footer band the website ends on, carrying the FSP and registration line. It has its own dark palette for clients that honour `prefers-color-scheme` (Apple Mail, iOS, Outlook for Mac) and for Outlook.com's dark-mode attributes, and in dark mode it also remaps the inline colours email bodies commonly use (grey panels, amber and green notices). No images and no web fonts: the wordmark is live text, set in the True North wordmark's serif (Newsreader, Georgia where it is not installed) in one colour, so blocked images and Gmail's inversion cannot break it. The Edge Function sends it (`createEmailTemplate` in `email-core.ts`) and the admin Communication previews (template editor, compose, review) render the same function, with a Light / Dark switch, so the preview cannot drift from what is sent. `src/shared/email/**` is in the deploy workflow's paths, so a change there alone redeploys the function. The footer prints the admin's Global Footer settings (none are saved yet, so the defaults show). Every e-sign email, to signers and to staff, is built in `esign-email-templates.ts` through one `render`, and the signature request takes its subject and wording from the admin's E-Signature Request template, which cannot be switched off.

## The email delivery log

Every email the platform sends goes through `sendEmail()` (`email-core.ts`), and every attempt — accepted, rejected, or never started — is now written to `public.email_delivery_log` (migration `20261123205911`) under a kind from the catalogue in `src/shared/email/emailKinds.ts`. `kind` is a required field of `sendEmail`, so an untagged send does not type-check under `deno check`. Bulk sends carry a `batchId` (`newsletter:<campaign>`, `publication:<article>`). Sensitive kinds (sign-in codes, e-sign codes, email-change codes, password resets) are stored without a preview and under their type label instead of their subject (the sign-in code email carries the code in its subject), and links are stripped from every preview. The Communication Centre History reads campaigns and the log together through `GET /communication/history/unified` (`communication-history-unified.ts`): one row per send, an email-type filter, and a recipients list with each outcome. The client profile's communication history shows that client's logged emails as read-only "Automated" rows: rows attributed to them through `client_id` (migration `20261123221000`; the birthday greeting passes it), plus unattributed rows sent to their own sign-in address, so a linked client on a shared mailbox sees their own emails and not the household's. Opening one shows the log's stored preview as its content (plain text, links removed, up to 400 characters); the email itself is not kept, sensitive kinds have no preview, and the backfilled publication and newsletter rows have none either, so the dialog says which. Publication and newsletter sends were backfilled from their KV tracking records (4,301 rows); every other kind starts from the day this shipped. "Sent" means the provider accepted the message, not that it reached the inbox: bounces after acceptance are not yet fed back.

## The admin's redesign

The admin wears the website's Navigator design (2026-11-22), matching the admin design canvases. `AdminLayout` puts `nw-admin-theme` on `<html>` while it is mounted, and `src/styles/admin-navigator.css` (loaded with the admin chunk only) hangs every rule off that class. It redefines Tailwind's colour scale (warm neutrals and navy ink, one violet, the website's status colours) and the shared components' theme variables, then gives Button, Input, Switch, Badge, Tabs, Card and Table the website's look by `data-slot`; a rule only overrides a component default that is still on the element, so colours a screen passes in are kept. `admin-ds.css` (the `ds-` classes) and the `--nw-*` tokens in `globals.css` are the Navigator values. Form controls (inputs, selects, textareas, checkboxes, radios, switch tracks) are outlined in the design system's `nw-control-border` (#8c8577, 3.66:1, WCAG 1.4.11), not the 1.6:1 hairline; Newsreader is for page and dialog titles only (section and card titles stay Inter, so a page never mixes the two at one rank). Client documents previewed and exported from the admin (`.pdf-page`, `.letter-page`, `[data-pdf-export-root]` and the other PDF roots) get the previous palette, font and corners back, so exported PDFs are unchanged. `AdminLayout.theme.test.tsx` pins the scoping.

## The True North brand, December 2026

True North (2026-12-12): a compass mark (ink ring, violet north needle) and a Newsreader wordmark, from the Brand and Social Pack v1 in `brand-source/true-north-2026-12/`. It replaced the sail identity everywhere in one change: site, portal and admin (`Logo.tsx`, the loader's compass mark), every PDF drawn in the browser or the Edge Function, the Word letter, the email wordmark, the favicons and PWA icons, the Android and iOS icons and splash screens, the OG image, the 25 share cards and the newsletter template. Code reads every logo file and its proportions from `src/shared/brand/brandLogo.ts`; `npm run brand:assets` generates the files, and `brandLogo.test.ts` fails on any reference to a retired sail file. `vercel.json` redirects the retired files' addresses to their True North counterparts. The Corporate Identity logos in storage (used by the ROA PDF) were already the True North set, uploaded by the owner on 2026-12-11. The browser-tab icon (2026-12-13) is the compass on no background, redrawn heavier than the pack's micro icon so it reads at 16px, and white on a dark browser; the compass on a white tile is the installed app's icon only (`public/brand-assets/README.md`, `favicon.test.ts`). `/favicon.ico` is now a real file; it used to answer with the app's HTML.

## Separate functions, the Agent Hub and To-Do agents, as built

**Keep new server features in separate functions.** The main function had
about 4 KB left under its 4.25 MB deployment guard. On 2026-12-13,
`scripts/build/strip-edge-function.mjs` measured 3.88 MB after trimming
indentation in the deployment copy. It keeps import and export lines intact
and uses the smaller copy only when a second parse reproduces the original
esbuild output byte for byte. This leaves about 375 KiB of room for repairs.
Run the script with `--check` to measure without writing. The same measurement runs in the unit suite
(`src/__tests__/edge-function-payload.test.ts`), so a change that goes over
fails before it merges instead of merging and then failing to deploy, which
is what #620 did (see `INCIDENTS.md`). Two things keep the payload down and
must not be undone: server code imports the firm's half of the client
compliance record from `shared/compliance/clientComplianceReview.ts`, not
from `clientCompliance.ts`; and nothing under `src/supabase/functions`
imports `shared/quality/issueRecommendations.ts`. When that test fails,
first look for a shared module the server uses a small part of (it ships
whole). The server code nothing imports is gone, apart from a few small
helpers left in place in modules that guard something (the to-do attachment
types, the password vault, the public-URL check, the application
transitions).
What is left that production never runs is called by tests only, for
example `resolveRecipients` in `communication-business-logic.ts` (about
9 KB): taking it out means taking its tests out too. Past that the answer
is the split in `ROADMAP.md` (Stage E), not the guard.
A new server feature goes in a function of its own, the way the will
builder did: `wills` (`src/supabase/functions/wills`, entrypoint and
`deno.json` in `supabase/functions/wills`) is deployed after the main
function by the same workflow and checked by
`post-deploy-smoke.mjs --function wills`. It imports the main function's
sign-in checks rather than copying them, and
`src/__tests__/wills-function-graph.test.ts` keeps the two import graphs
apart. `npm run typecheck:deno` checks both. `notifications` (push) and
`funds` (the fund library, `docs/architecture/fund-library.md`) and
`calculators` ("Email me my report" on the public calculators) are built
the same way, each with its own graph test and smoke probes, and deployed
after `wills` in that order. `funds` also takes pg_cron's
`fund-fact-sheet-refresh`, which reads each fund's fact sheet monthly and
puts new figures up for a super admin to approve (Monthly update, in the
fund library; nothing is saved to a fund until then); its job route is above the session guard, behind
the cron token, as is `GET /funds/website`, the public "Our Funds" list,
which returns only that page's fields.
The `operating-manual` function follows them.
It serves the procedures under Agent Hub → Skills (`GET /operating-manual/library`
lists them all for the hub, at most 500, and searches past that) and a task's "Choose skill". Only
super admins can edit or publish. Staff (from a task), team Vasco and the
Agent Hub MCP read the current publication through `operating_manual_search`. Each assistant requires an
explicit grant on the publication. Agents find and read procedures and sign-in skills together with
`search_skills` and `get_skill`; the older `search_operating_manual` and `get_skills` still answer. An agent may suggest a sign-in skill with
`suggest_skill` (the older `save_skill` now does the same), and a change to a procedure shared
with it, or a new procedure, with `suggest_procedure`; each waits under Agent Hub → Skills →
Waiting for you until a super admin publishes, drafts or discards it, and no one reads it before
then. A suggested procedure is published through the manual's own editor and keeps the
procedure's sharing; the agent never chooses who it reaches. See the
[manual runbook](../runbooks/password-manager.md#publish-a-procedure-for-staff-and-selected-agents).
A To-Do card can be given to an agent by anyone who may edit tasks. A connected agent
reads the card and its files, ticks its steps, leaves notes, adds files, asks for help and
sends it to Review over MCP; a person answers and approves
([agent tasks](../runbooks/agent-tasks.md)). A card that moves to Review, from an agent or a
colleague, emails its reviewer (`task_review`, one email per send). The same list offers
[Vasco](../runbooks/agent-tasks.md#vasco-on-a-card), which works inside Navigate Wealth: it starts at
once, only writes a draft, and the card moves to Review. Agent Hub → Agents shows how many cards
each agent has open, Vasco's too. An agent with **Make tasks** on can add new cards
(`create_task`), at most one for an email, linked to the client who sent it and
given to their adviser ([how](../runbooks/agent-tasks.md#a-new-card-made-by-an-agent)).
One with **Submissions** on can read what waits there (`list_submissions`), and make its
tasks if that is on too (`make_task`), without contact details and with nothing a signed-in
client sent ([how](../runbooks/agent-tasks.md#sorting-what-came-in-on-the-website)).
The daily email routine ("To-Do List Automation") still writes its cards straight into storage.
A submission has at most one task ([how](../../src/components/admin/modules/tasks/README.md#a-task-made-from-a-submission)),
and from then on the task decides the submission's status. Change requests from the portal and
Ask Vasco hand-offs on the website make theirs when they arrive; the rest wait for **Make a task**.
Submissions is one list (Open, Handled, All) that names each one's client and says where its task
is, with **Make a task** on the row. A submission's own page has what they sent, why it is that
client ([how it is matched](../../src/components/admin/modules/tasks/README.md#which-client-a-submission-is-from))
and the history on one side, and its task on the other.
"Ask my adviser to look at this" in the portal is listed in Submissions as well, with its task.
The `reports` function, deployed after `calculators`, makes the policy
summary PDF (Policy details → "Download report") from the policies on
record. Each one is kept in the client's documents (§25.4) and audited as
`policy_summary_made` (§23.4). Its estate page takes the last will from
the will builder (`wills` table) when the client has one, else the older
record (`will:<clientId>:last_will:`); the living will is only in the older
records. Its "Important information" text is the design's, as the owner
approved it (§23.1): change it only when the owner asks. The Estate
planning category's "Proceeds on death" reads the same figures from
`GET /reports/proceeds/:clientId`, so the screen and the PDF agree.
The `agent-hub` function, deployed last, is the MCP server outside agents
connect to (`https://<project>.supabase.co/functions/v1/agent-hub/mcp`, shown
under Agent Hub → Agents). Agents still sign in through the main function's
OAuth server. The older addresses on the main function and the website stay
for connectors added with them and pass each call on to the hub
(`agent-hub-forward.ts`), so there is one MCP server. What each agent may do
is set under Agent Hub → Agents → Change (tasks, making tasks, clients,
submissions, skills, passwords and services), and the server offers it only the tools those switches turn on.
`src/shared/agent-hub-tools.ts` is the one list of tools: the server and the
Tools tab both read it. A new tool goes on it with a switch that starts off.
Agents connected before 2026-12-22 have no `tasks` value; that means on. No
`makesTasks` value means off, and so does no `clients` or `submissions` value: only an agent switched on for it reads the client
linked to a card it is working on ([what it is given](../runbooks/agent-tasks.md#what-an-outside-agent-is-given)).
Nothing here starts an outside agent: its schedule is in Claude, ChatGPT or its
own tool, and `runs` on the connection is a super admin's note of it for staff
([starting an agent](../runbooks/agent-tasks.md#connecting-and-starting-an-outside-agent)).
A call notes `lastUsed` and `tasksCheckedAt` through `touch_agent`, which changes
only those times. Rewriting the whole connection there could put back a switch,
or a pause, saved at the same moment.
`npm run typecheck:deno` checks all eight functions.

## How the operating constraints came about

- **The knowledge index rebuilds in steps; do not make it one request again.**
  Until 2026-12-02 `POST /vasco/index` re-embedded every source (215 of them,
  2,066 KV writes, one at a time) in one request, and every press of "Rebuild
  index" died after about a minute with `546 WORKER_RESOURCE_LIMIT` / "CPU
  Time exceeded". Now each request does a bounded step (`rebuildIndexStep` in
  `vasco-rag-service.ts`: about 150 chunks or 25 s, writes batched) and the
  admin UI calls again while `done` is false. Every source row carries a hash
  of its text, so an unchanged source costs a hash, not an embedding call — a
  rebuild with nothing new is one quick step. `indexAllArticles()` (no budget)
  remains for tests only.
  The same change added two Knowledge formats. **Adviser reference** holds long
  material (handbooks) up to about 650,000 characters per entry; the browser
  extracts a PDF's text and splits a longer upload into numbered parts. It is
  scoped to the AI Intelligence assistant (`advice-engine`) by default, and
  that assistant now retrieves from the index (it did not before). **Linked web
  page** stores an address (e.g. the SARS tax tables); the server fetches it on
  save, on "Refresh now", and from the `kb-link-refresh` cron job (jobid 41,
  `10,40 0-1 * * *` UTC, migration `20261202113850_kb_link_refresh_job.sql`)
  when the entry's own interval has elapsed. A failed fetch keeps the last good
  copy. Fetches are limited to public http(s) hosts (no private or link-local
  IP literals, redirects re-checked); a hostname that resolves to a private
  address is not caught, which is acceptable only because creating a link is
  admin-only.

- **Signup creates an UNVERIFIED account, on purpose.**
  `auth-signup.ts` passes `email_confirm: false`, so Supabase refuses
  `signInWithPassword` until the emailed link is clicked. This previously read
  `true` — with a verification email sent right after that nothing was gated on
  — which let anyone sign up with an address they did not own. If new signups
  report "Invalid login credentials", the cause is almost always a confirmation
  email that did not arrive: check the Edge Function logs for the error-level
  send failure, and send them to `/verify-email`, which resends the link.
  Super-admin `POST /auth/confirm-email` is the last resort. Do not flip the
  flag back.
  Note the sign-in screen's own resend button is **not** a reliable fallback:
  it renders only when the error text contains "verify your email", which needs
  Supabase to answer `Email not confirmed`, and for an `admin.createUser`
  account it may answer `Invalid login credentials` instead — which
  `errorHandler.ts` maps to invalid_credentials. `/verify-email` resends
  without depending on that classification.
- **Client numbers (`NAV-ZA-0001`) are issued by the database, nowhere
  else.** `client_numbers` is the record; the trigger
  `kv_personal_info_client_number` issues the number on any write of
  `user_profile:{id}:personal_info` for a sign-in user who is not staff, and
  copies it onto the profile as `clientNumber`, overwriting whatever the write
  carried. That copy is how the client list, the client page and the global
  search have it with no Edge Function change. Do not generate, edit or reuse a
  number in code: a number never changes, even when the client moves country
  (migration `20261210180053_client_numbers.sql`). The super admin's staff
  test profile has none, by design.
- **CORS is not authorization.** `requireAuth` and route-level permission checks
  are the security boundary. Do not harden CORS in a way that bricks production
  when a secret is missing.
- **Version-pinned imports exist** (`import { toast } from 'sonner@2.0.3'`).
  Vite resolves them through aliases and `vitest.config.ts` mirrors those
  aliases. Add a new version-suffixed import to both or tests will not resolve it.
- **`npm run build` can dirty the tree.** It regenerates SEO files and can bump
  timestamps in `public/sitemap.xml`. If the build was only a verification step,
  restore that noise before committing.
- **`pg_cron` reports `succeeded` for a job that did nothing.** `net.http_post`
  enqueues asynchronously, so the job is green whether the eventual response is
  200, 401 or 404. `cron.job_run_details` alone cannot tell you a scheduled job
  is healthy — see [`runbooks/scheduled-jobs.md`](../runbooks/scheduled-jobs.md).
- **`cron.job_run_details` and `net._http_response` are kept small on purpose.**
  Two migration-managed pg_cron jobs (`db-maintenance-*`, migration
  `20260913181044`) purge cron history past 7 days and vacuum both tables
  nightly. Before that, 1.9 GB of unpurged history and pg_net bloat was
  re-read by every health query and the weekly backup and depleted the disk IO
  budget — see [`INCIDENTS.md`](../INCIDENTS.md) 2026-09-13. Do not `count(*)` or
  otherwise sequentially scan either table on production, and do not let a
  processor rewrite a KV row every tick just to move a timestamp: the two
  delivery processors skip the write while idle
  (`IDLE_HEARTBEAT_INTERVAL_MS`).
- **Scheduled work must not scan a whole namespace to find nothing.** The
  every-minute scheduled-publish job read all 165 article records to find the
  zero that were due. It now filters in Postgres via
  `kv.getByPrefixWhereFieldEquals` against the partial index from migration
  `20260914083818`. `kv.getByPrefix` is for one-off admin reads, not for
  anything on a timer.
- **A bulk action is one request, not a loop over the single-item endpoint.**
  Looping `DELETE /articles/:id` over 120 drafts took 7.5 minutes, because
  every id is a new URL and pays its own preflight and request floor
  ([`INCIDENTS.md`](../INCIDENTS.md) 2026-10-01). Articles now use
  `POST /publications/articles/bulk-delete`, which never deletes a published
  article (the guard runs inside the DELETE itself), and
  `POST /publications/articles/bulk-archive`.
- **No scheduled work runs in the admin browser tab.** Until 2026-10-12 six
  pollers mounted on `AdminDashboardPage` for the whole admin session
  (scheduled publishing, auto-content, article and newsletter delivery, the
  overdue-task digest, and client and KV maintenance), so every open admin
  tab spent its first minute firing them. They are gone. Five duplicated a
  pg_cron job and are now driven by it alone. The sixth, KV cleanup, had no
  cron job: `kv-cleanup-nightly` (01:30 SAST,
  `supabase/cron/kv-cleanup-jobs.sql`, jobid 38) replaces it. It was
  installed on 2026-10-12, and its first scheduled run (23:30 UTC that night)
  answered 200 with a live cleanup and recorded itself in
  `system:kv_cleanup:last_run`. What
  changed for users: article and newsletter emails advance on the 2-minute
  cron tick only (Newsletter Studio no longer promises that an open page
  sends), the overdue digest goes out on weekdays only (as the cron has always
  sent it), and client data maintenance is weekly (Sunday night) rather than
  daily. A job that must run belongs in a cron job, not in whoever has a tab
  open.
- **The delivery cron cadence and the studio's stale threshold move
  together.** The two email-delivery jobs tick every 2 minutes. With an idle
  heartbeat skipped for up to 2 minutes, a healthy job can show a 4-minute-old
  check-in, so `SCHEDULER_STALE_AFTER_MS` is 10 minutes. Change one and
  re-derive the other or the Newsletter dashboard cries wolf.

## The Compliance module, as built in November 2026

**The Compliance admin module was rebuilt from scratch (2026-11-29, owner
approved a prototype first).** It lives in
`src/components/admin/modules/compliance/` with five tabs: Overview, RMCP,
Registers, Legal and Forms. Rules and types are pure functions in
`src/shared/compliance/` (`rmcp.ts`, `screening.ts`, `riskReport.ts`,
`registers.ts`), shared by the SPA and the edge function. The API is
`/compliance` (`compliance-routes.ts`) and `/compliance/records`
(`compliance-records-routes.ts`); storage is the `compliance:*` KV namespaces
in `repositories/compliance-repository.ts`. Nothing reads what the removed
module wrote. Legal documents and the form builder moved here from Resources;
old Resources links redirect. What it does and, as important, does not do:

- **The RMCP is configuration, not code.** Questions, answers, points,
  weights, rating thresholds, review intervals and the due diligence matrix
  are editable per account type (individual, staff, company, trust; see
  "Companies and trusts" below). A firm
  starts with a seeded **draft**; no report can start until someone with the
  `approve` capability approves a version (FICA s42(2B)). Every report keeps
  the version it was scored under.
- **Identity is verified by a person.** There is no Home Affairs connection.
  The wizard checks that a South African ID number is well formed and records
  what the adviser looked at. Do not add wording that implies an automatic
  Home Affairs check.
- **Screening is only as good as the uploaded lists.** Lists are uploaded by
  staff (UN XML, OFAC CSV, generic CSV, JSON). Seeded lists start empty, and
  a check against an empty list proves nothing: the UI says so. Matching is
  Jaro-Winkler on normalised names; a date of birth only lowers a score, it
  never hides a close name.
- **Adverse media is AI-assisted web search** (`compliance-adverse-media.ts`,
  OpenAI Responses API with web search, behind `aiUsageLimit`). It has not
  been exercised against the live API from a session; it answers
  `unavailable` on any failure and the wizard offers a manual search. The ID
  number is never sent.
- **A nightly job runs (scheduled 2026-11-29).** `POST /compliance/jobs/nightly`
  (`compliance-jobs-routes.ts`, cron token or an admin with Compliance
  `approve`) starts due review drafts, screens every client and staff member
  against each list that changed since it was last screened, checks the
  required sanctions list is loaded and current, and emails the approvers
  one digest (counts and report numbers only, at most once a day, only when
  something needs attention). Each step is isolated and the outcome is a
  heartbeat (`compliance:job:nightly`) shown under RMCP → Automation, with
  "Run now". The schedule is
  `supabase/migrations/20261129230456_compliance_nightly_job.sql`, applied
  to production on 2026-11-29 via `apply_migration`: `compliance-nightly`
  (jobid 39) at 23:30 UTC and `compliance-rescreen-continue` (jobid 40)
  every 5 minutes 00:00 to 03:55 UTC, both active and owned by `postgres`.
  `pg_cron` reports `succeeded` for a request it merely queued: the
  function's own answer in `net._http_response` and the heartbeat are what
  show it worked (`runbooks/scheduled-jobs.md`). The first scheduled run
  (23:30 UTC, 2026-11-29) answered 200 with no errors. It created no
  review drafts because the RMCP is not yet approved, screened nobody, and
  flagged the FIC targeted financial sanctions list as empty in the
  digest: until that list is uploaded and the RMCP approved, the job has
  nothing to do. Every "today" in Compliance is the South African date
  (`src/shared/compliance/calendar.ts`): the digest, the overview, review
  drafts, the due dates of the tasks it raises, evidence dates, the
  Compliance screens and the client's Compliance tab. The function's clock
  is UTC and the job runs at 01:30 South African time, while the UTC date
  is still yesterday's. Limits, stated plainly:
  - Re-screening is bounded per call (`RESCREEN_PAIR_BUDGET`, about 40
    people against a 1,000-entry list, sized from a measured 2.3 to 3 s CPU
    per 200 people × 1,000 entries); a cursor on the run carries it on. A
    very long commercial list is slow this way (one person per call at
    40,000 entries or more): use "Screen everyone" in the browser for those.
  - The job reads `user_profile:*:personal_info`, `personnel:profile:*`
    and `compliance:entity:*`
    directly (`compliance-screening-subjects.ts`), not the sign-in accounts
    the client list starts from. Deleted, closed and declined clients are
    left out; a profile orphaned by a removed account would still be
    screened.
  - A list version is screened once. Someone who becomes a client afterwards
    is screened by their own risk report, not by a second pass.
  - Every pass, scheduled or started in the browser, is recorded
    (`compliance:screening-run:`, `GET /compliance/records/screening-runs`)
    and shown under Screening lists → Screening history. Lists are still
    uploaded by a person; nothing fetches one from its publisher.
- **Compliance sends email and raises tasks (`compliance-notify.ts`,
  2026-11-29).** Approvers (staff with Compliance `approve` ticked, plus
  super admins) are emailed and given an admin task when a report is sent
  for approval, a concern is raised or a sanctions match is confirmed;
  whoever sent a report for approval is emailed when it is approved or sent
  back. A report email carries the person's name and report number only. A
  concern or sanctions email names nobody and says nothing of what was seen
  (FICA s29). Best-effort: a failed send never fails the request, and there
  is no retry. Tasks are not raised twice for the same item while one is
  open, and the approval tasks close when the report is decided. Switches
  (Edge Function secrets, operator-set): `NW_COMPLIANCE_NOTIFY=off`,
  `NW_COMPLIANCE_NOTIFY_TO=a@x,b@y` (replaces the email recipients; tasks
  still go to the resolved approvers). Still not automatic: the RMCP
  settings for profile-change triggers, the adviser task, the overdue
  escalation days, staff re-screening months and blocking application
  approval are recorded only, and labelled so.
- **A confirmed sanctions match stops the report** and marks the client's
  `complianceReview`; reopening needs the `approve` capability. High ratings
  and confirmed PEPs wait for approval before they are final. Finalising
  writes the rating to the client's `complianceReview` (see the hand-over
  seam below), so the client drawer's Compliance tab and this module agree.
- **A client report asks why the relationship exists and where the money
  comes from (FICA s21A).** The questions sit at the top of the wizard's
  Identity step (staff reports do not ask them). A client report cannot be
  finalised without a purpose and a source of funds, nor, when the rating is
  High or the person is politically exposed, without a source of wealth.
  These are the adviser's record of what the client said: nothing checks
  them against a document. Finalising copies them to the person's record
  and marks `purpose`, `sof` and (when given) `sow` done. Reports written
  before 2026-11-29 have no `relationship` block; read it only through
  `relationshipOf()` in `riskReport.ts`.
- **A finished report is frozen.** Finalising, and again approving, stores a
  `snapshot` on the report: the requirement rows for the final rating, the
  names of attached documents, the relationship block, the retention years
  and the RMCP version. The report document and PDF print the snapshot.
  Reports finalised earlier have none: they show the person's record as it
  is today and say so on the page. There is no backfill. A stopped report
  takes no snapshot.
- **Evidence documents can be attached to a requirement**
  (`compliance-evidence-service.ts`; PDF, JPG or PNG up to 6 MB; private
  bucket `make-91ed8379-compliance-evidence`, opened by a 10-minute signed
  link). The bucket is created by the first upload; if that fails the upload
  answers 500 and nothing is saved. Attaching a file to a "to do" item marks
  it done, except items a risk report proves (`id`, `tfs`, `pep`, `media`).
  Limits: files are not virus-scanned, there is no upload progress
  percentage, a file whose record write fails after the upload is left
  orphaned in the bucket, and removing a document deletes the file for good
  (a frozen report keeps only its name).
- **Registers:** twenty definitions in `registers.ts`. Three are derived from
  risk reports and are read-only; the rest are entered by hand. The Reports
  to the FIC register is restricted to the `approve` capability (no tipping
  off); any admin can raise a concern into it without being able to read it.
  - **Rating floors.** An answer can be marked "always High" or "at least
    Medium" (`atLeastMedium`), because the weighted score alone rated obvious
    red flags Low. The seeded individual framework uses them for politically
    exposed people and their families, unexplained cash or wealth, third-party
    payers, structuring and high-risk countries. A firm whose draft was seeded
    before 2026-11-29 keeps the old numbers until it edits them.
- **Politically exposed is one fact.** `pepCategory` is set on the report
  when it is finalised, from the adviser's answer to the politically exposed
  question or from a confirmed list match. Either sends the report for
  approval and puts it in the PEP register. Only the targeted financial
  sanctions list is required by law; no official list of politically exposed
  people exists, so those lists are optional.
- **Approval is explicit.** Elsewhere an account with no capabilities ticked
  has all of them. Compliance's `approve` is the exception, on the server
  (`compliance-http.ts`) and in the SPA: it must be ticked. It gates report
  approval, RMCP approval, reopening a sanctions stop and the Reports to the
  FIC register. An approver cannot lower a rating the RMCP locks at High.
- **Staff records hold identity details (2026-11-29).** Personnel ›
  Profile has an Identity group: South African ID number (check digit
  validated in the form and on the server), passport number, date of birth
  and nationality, all optional. `staffToPerson` passes them to Compliance,
  so the wizard pre-fills a staff member's identity and screening uses the
  date of birth. They are personal information: `GET /personnel/list`
  leaves the four fields out of other people's rows unless the caller is the
  super admin, or has an admin or compliance role AND access to the
  Personnel or Compliance module (`maySeeStaffIdentity`); everyone gets
  their own. Before this the list returned whole records to every admin and
  compliance role. Who may edit a profile is unchanged. The ID number is
  masked when shown read-only and is not logged. Nothing checks a number
  with Home Affairs.
- **The RMCP downloads as a PDF (2026-11-29).** "Download PDF" in the
  Configuration version strip, the programme document dialog and on an old
  version opened to read (`rmcp/config/programmePdf.ts`, built in the
  browser from the `RmcpConfig`; nothing is stored). Only live account
  types are written out. A version that is not approved carries "DRAFT, NOT
  APPROVED" on every page. Its wording names a person for every duty and
  states the automation settings as recorded, not as things the system
  does; keep it that way when automation changes. The "lists used" line
  names list types, not the lists actually loaded, and the reporting
  deadlines are written in the builder, as they are in the on-screen
  document.
- **Companies and trusts are Compliance-only records (2026-11-29).** The
  rest of the app still knows natural-person clients only: nothing was
  added to Client Management or the client portal. A company or trust is
  added under RMCP → People ("Add a company" / "Add a trust") or from the
  Start a report dialog, and lives in `compliance:entity:`
  (`compliance-entities-service.ts`, routes at `/compliance/entities`,
  shared type and rules in `src/shared/compliance/entities.ts`). Each holds
  its registration details and the **people behind it** (directors,
  shareholders or members with the percentage held, anyone with control,
  the senior managing official, signatories and whoever acts on its behalf;
  for a trust the founder, trustees, named beneficiaries and anyone with
  control). A related person can be linked to an existing client or staff
  member by id.
  - **Beneficial owners are worked out, not looked up.** `beneficialOwners`
    applies the PCC 59 cascade at **5%** (the figure the RMCP defaults
    already used): natural persons holding 5% or more, else those who
    control it another way, else the senior managing official; for a trust
    the founder, every trustee, every named beneficiary and anyone with
    control. It flags percentages that do not add up, an owner that is a
    company or trust with nothing recorded behind it, and nobody identified.
    It reads only what staff typed in.
  - **There is no CIPC and no Master's Office connection.** Registration
    details, the beneficial ownership picture and every related person's
    identity are confirmed by a person who read the document; the wizard,
    the entity page and the finished report all say so. Do not add wording
    that implies a registry check.
  - **Reports.** The default company and trust frameworks are now `live`
    (bands 15/35, the same floors as individuals, entity questions). Step 2
    of the wizard is "Entity and people behind it" for these kinds.
    Screening runs from the stored record on the server: the entity under
    its registered and trading names and every related person in one run,
    each hit labelled with whom it concerns; a confirmed sanctions match on
    anyone stops the report. A politically exposed person behind the entity
    sets `pepCategory`, a rating floor (domestic at least Medium, foreign
    High) and the approval requirement. Extra finalise blockers: details
    confirmed against the registration document, a beneficial owner (or the
    senior managing official) recorded, each beneficial owner and the person
    acting on behalf identified or a reason recorded. The finished report
    freezes the entity and its people (`snapshot.entity`).
  - **A firm whose RMCP was stored before this keeps its entity frameworks
    as `draft`** until it edits and approves a version: Configuration has a
    "Switch to live" control per account type, and the Start dialog and the
    entity page explain this instead of offering a report. Production had no
    stored RMCP when this shipped, so it is seeded with the live defaults.
  - **Registers and re-screening.** The due diligence and PEP registers
    gained a Type column. The new **Beneficial ownership** register is read
    from the entity records as they stand today (not from reports; each
    report keeps its own frozen copy). Entities and their unlinked related
    persons are in the nightly and browser re-screen populations (built by
    the shared `entityRescreenSubjects`); an alert on a related person names
    the entity and is keyed `<entityId>~<personId>`.
  - **Limits.** Confirming a sanctions match on a related person who is
    also a client does not mark that client's own profile: decide it on
    their record too. "Screen now" on the entity page raises alerts through
    the batch route; it is not recorded as a screening run. An entity with a
    report cannot be deleted, only ended. Adverse media searches the entity
    name only, not each related person.
- **Not built, and the screens say so:** client declarations pre-filling
  answers (they are shown above the questions instead), and acting on a
  confirmed re-screening alert beyond marking a client's profile.
- **Known weak spots:** report numbers and complaint references are
  read-modify-write and can repeat under concurrency; `listAll` scans are
  unbounded; re-screening a large list is CPU-heavy per batch; FIC deadlines
  skip weekends but not public holidays (they err early).
  The personnel drawer's Compliance tab and the goAML digest are separate.

## The practice's forms, as built in December 2026

**A form goes to a client as a link, and their answers are kept
(2026-12-16).** Send on a form's page (super admin only, marked Soon until
the answers can be read in the admin; it was in the builder until
2026-12-19) makes a link for one person, a client
or anyone named: `POST /form-requests` copies the form's blocks, as saved,
into a `form_requests` row whose random id is the link's only credential.
The client opens `/requests/:id` on the site, which reads `GET
/form-requests/:id` (the questions and the recipient's name, never the
answers or the client's id) and sends `POST /form-requests/:id/submit`. A
link takes one submission, closes after 30 days, and is rate limited per IP;
the server keeps only answers to the form's own questions, of a kind and
size the form can hold (`src/shared/forms/formAnswers.ts`). The table
refuses any change to a submitted row and has no delete grant, so the
answers stay against the form the client saw (§25.4). The admin copies the
link and sends it; nothing emails it yet. A table of fixed text shows on the
link and under Type answers to read (`src/shared/forms/shownTable.ts`); its
cells are never asked, and no answer to one is kept.

- **The practice's five compliance forms are in the form builder
  (2026-12-17):** Client Consent Form, Legislated Disclosure Notice, POPIA
  Notice and Consent Form, Financial Needs Analysis Waiver and Financial
  Services Required, category Forms, built from the owner's PDFs. They live
  only in `kv_store_91ed8379` (`resource:<id>`), so their wording is changed
  there or in the builder, not in the repository. On 2026-12-18, at the
  owner's request (§23.1), the wording was corrected: "Direct Financial
  Planning" reads "Navigate Wealth"; the FAIS Ombud's postal address is PO
  Box 41, Menlyn Park, 0063 (it was Lynnwood Ridge); the representative's
  business address is the one in `src/config/companyFacts.ts`; the waiver and
  the services form name themselves in their copy line; and stray quotes and
  numbers in Disclosure headings are gone. On 2026-12-20 the owner chose to
  keep the Consent form's "his three administrative assistants" and "store
  and dispose" as written; do not change them without a new request. On
  2026-12-21, at the owner's request, the Disclosure Notice took the FAIS
  Ombud's current details from the Ombud's own contact page in both places
  it gives them (the complaints paragraph and the FAIS Ombud section): Tel
  012 762 5000, Sharecall 086 066 3274, info@faisombud.co.za. They replace
  the older 012 470 9080 and the fax 012 348 3447; the contact page lists no
  fax. The same day, also at the owner's request, the website's FAIS
  Disclosure (legal documents) was published as version 1.2, effective
  2026-12-21: its sentence quoting the FSCA's FAQ (Tel. +27 12 470 9080 /
  +27 12 470 9099, Fax +27 12 348 3447 or 0860 324 766) now reads "The FAIS
  Ombud gives the following contact details: Tel. +27 12 762 5000, Sharecall
  086 066 3274," and nothing else changed. Version 1.1 is archived.
- **Four more compliance forms are in the form builder (2026-12-21, owner's
  request):** Risk Portrait, Client Data Capture Sheet, General Mandate, and
  Record of Advice – Disclosure & Client Acceptance, category Forms, built
  word for word from the owner's PDFs and, like the first five, kept only in
  `kv_store_91ed8379` (`resource:<id>`). Their name, identity number, phone
  and email boxes fill from the client record. The Risk Portrait's scored
  questions are tick lists, one to a question, with each option's score in
  brackets after it ("a) Under 30 (Score: 17)"), as the builder has no score
  column. The notes and goal boxes are long answers, and the mandate's
  products and the Data Capture Sheet's other assets are lists that print 5
  and 9 blank rows, both added to the builder for these forms. The owner had
  the PDFs' wording corrected the same day (§23.1): the Data Capture Sheet's
  copy line names "this client data capture sheet", not "this legislated
  disclosure notice"; the mandate names "Wealthfront (Pty) Ltd t/a Navigate
  Wealth" and the Record of Advice "Wealthfront (Pty) Ltd t/a “Navigate
  Wealth”", the registered name in `src/config/companyFacts.ts`; the Risk
  Portrait's Conservative investor accepts "lower investment returns"; and its
  top score band is "57+", so 56 falls only in "47 – 56". The Data Capture
  Sheet keeps that title; "Client details: Personal", the PDF's page heading,
  is not used. The PDFs' footers give the address as Route 21 Corporate Park,
  Centurion, 0178; the printed forms take the footer from
  `src/config/companyFacts.ts`, as every form does. The Legislated Disclosure
  Notice, one of the first five, was corrected the same day at the owner's
  request to "Wealthfront (Pty) Ltd trading as “Navigate Wealth”". Emails
  print their footer from the defaults in `src/shared/email/emailLayout.ts`,
  as no `email_footer_settings` is saved: "Wealthfront (Pty) Ltd (Reg. No.
  2024/071953/07), trading as Navigate Wealth" and the Pretoria, 0157 address.
  Rows that nothing read were deleted at the owner's request the same day:
  `admin:email:footer`, which gave "Wealthfront Pty Ltd" and an Irene address,
  and seven `admin:email:settings:<email>` rows, each `true`. No
  `admin:email:` key is left.
- **A printed form runs a table over a page rather than leaving a gap
  (2026-12-18, owner's request).** A table, tick list, details grid, repeater
  or text that reaches the foot of a page keeps the rows that fit and carries
  on over the next page under its heading row again; a row, paragraph or list
  item is never cut, a table keeps at least two rows on each side, and a
  heading inside text goes with what follows it (`paginateBlocks` in
  `templates/formDocument.ts`, units in `templates/formSplit.ts`). Lines
  joined by line breaks inside one paragraph are one unit, so they move
  together. A form carries no issue date, and what follows a section bar
  stands 2mm clear of it.
- **Compliance › Forms lists every form, and each has a page of its own
  (2026-12-18, owner's request).** The tab was "Form builder". It lists the
  practice's forms and letters by name, kind and date, with search and an
  Archived shelf; the legal documents' old `Legal` sources are not listed
  (they belong to Legal). A form's page (`?form=<id>`) shows it as it prints,
  blank or filled from a chosen client, with Edit, Send to a client (super
  admins, marked Soon) and Download PDF. Ticking several forms opens them
  together (`?form=<id>,<id>`, `&fill=client` to start with the client) and
  downloads them as one PDF, each form starting on a new sheet. Leaving the
  builder returns to the form it edited. Gone in the redesign: the starter
  "demo template", the Draft and Published labels (they never changed what a
  form could do; only Archived stops a form being sent, and Archive and
  Restore stay), and the category and client-type filters (every form was
  Universal). "Seed legal documents" moved to the Legal tab's toolbar as "Add
  missing documents". The six forms made before the compliance forms (Risk
  Quote Request, New Request Template, Company Letter, Asset Map: Letter of
  Demand, an empty Client Consent Form and Record of Advice) were deleted from
  `kv_store_91ed8379` at the owner's word, with the one
  `req_template_config:` row that belonged to New Request Template; audit
  rows that mention them were kept. Download PDF waits until every form on
  the page has drawn: printing copies the page as it stands, so an earlier
  click printed the loading spinner.
- **Forms fill from the client record (2026-12-18).** Choosing "A client's
  details" on a form's page fills every box linked to a record key, and a note
  says how many it filled and which details the record lacks. The 16 client
  boxes of four compliance forms were linked in `kv_store_91ed8379` (first
  name, surname, identity number, cellphone, email; "Client full name" on
  Financial Services Required and POPIA); the office landline and legal
  entity boxes have no record detail and stay blank. "Full Name"
  (`profile_full_name`) is a calculated record key made from the first and
  last name. Client records come in two shapes and both are read
  (`library/clientRecord.ts`): most nest their details under
  `personalInformation` (`cellphone`, ID numbers in `identityDocuments`), and
  the profile page keeps them flat (`phoneNumber`, `idNumber`). Where a
  record holds both (11 do), the flat field wins, as in
  `normalizeClientProfileKv`. The identity number box takes only an ID
  number, never a passport number. **Few records
  hold an ID number:** at most 16 of 201 have one in the profile and no
  record has an identity document saved, so the identity number box is
  usually left for the adviser to write in.
- **The form builder only builds (2026-12-19, owner's request).** "Build a
  form" opens an empty page: the starter templates are gone. The builder has
  no Fill, Print or Send; they are on the form's page, where "Type answers"
  (the builder's Fill and Print views until now) answers the form over the
  client's details and prints the answers, leaving out the questions they
  skip, and nothing typed is saved. Back saves what is not saved and opens
  the form's page, a new form's too: before, leaving within the five seconds
  autosave waits lost the last change. Undo and redo sit in the middle of the
  top bar, and every button's label or icon is centred (`.ds-btn`); an icon
  button sat to the left of its square. A form's page now prints a
  conditional section on the blank form, as the builder's Print view did.
- **Uploaded PDFs are on the forms page (2026-12-19, owner's request).** A
  provider's form (an Allan Gray or Discovery application) is uploaded with
  "Upload a form" (a PDF of 10 MB or less) and listed beside the built forms
  as "Uploaded PDF". Its page shows the pages, blank or filled from a client's
  record on the server (`POST /form-templates/:id/fill`), says how many of
  the linked boxes it filled and which details the record lacks, and
  downloads that copy; it can also save the copy to the client's documents.
  "Link the boxes" opens a page of its own (`?link=<id>`,
  `library/LinkBoxesView.tsx`, since 2026-12-20): each box under the page of
  the PDF it is on, with the detail of the client record that fills it, and
  "Link what matches" to link the boxes whose names match a detail. Leaving
  with links not saved, by any route (browser Back, another tab, a reload),
  asks first (the shared `useUnsavedChangesGuard`). Saved
  (`PUT /form-templates/:id/mappings`), the form's page counts the boxes and
  fills them at once. An uploaded PDF also ticks with the built forms, and
  they download as one PDF: the built forms first, as the browser prints
  them (real text), then each uploaded PDF's pages as page pictures drawn by
  pdf.js (`library/UploadedSheets.tsx`), filled for the same client.
  Download waits until every page is drawn, and the print waits for the
  pictures to load (`pdfPrint.ts`), so no page prints blank. A picture is not
  text: the uploaded pages of that PDF cannot be searched or copied from, as
  they can on the PDF's own page. They are the templates of Resources › Tools
  › Form Mapping Studio, which still links boxes too (`form_template:` rows in
  `kv_store_91ed8379`, read and written only by
  `repositories/form-templates-repository.ts`; the PDF in the documents
  bucket). Routes added for the forms page: `GET /form-templates/:id/file`,
  `PATCH /form-templates/:id` (rename, archive) and
  `DELETE /form-templates/:id` (a super admin only, as for a built form).
  **Production holds one, "Client Consent" (uploaded 2026-05-25, 49
  boxes), archived on 2026-12-20 at the owner's request**, as the built
  Client Consent Form replaces it. It is on the forms page's Archived shelf,
  PDF and boxes kept, and can be restored there.
- **Packs (2026-12-20, owner's request).** Forms ticked together, built or
  uploaded, are kept under a name with "Save as a pack" ("New business Allan
  Gray": the compliance forms and the Allan Gray application). The packs
  list above the forms, each naming its forms in the order they print (the
  built forms first, then the uploaded PDFs). A pack's page (`?pack=<id>`,
  `&fill=client` to start with the client) is the forms' page under the
  pack's name: they fill from one client and download as one PDF named for
  the pack. A pack keeps its forms' ids, not the forms: one deleted later
  drops out, and the list and the pack's page say how many have; a pack
  opens only once both lists of forms have loaded, so a failed load is not
  mistaken for a deleted form. Packs are rows of `public.form_packs`
  (migration `20261220073136`, RLS on and no policies, `service_role` only),
  read and written only by `repositories/form-packs-repository.ts` through
  `GET`, `POST /form-packs`, `PATCH` and `DELETE /form-packs/:id` (admins).
  Two packs may not share a name, whatever its case. "Edit pack", on a
  pack's page and in its row's menu, for those who may edit forms, renames
  the pack and ticks its forms among every form on the forms page, in the
  order they print; saving keeps the pack as shown, so a form deleted since
  leaves it. It is offered only once both lists of forms have loaded, so a
  form not yet loaded is never taken out. The practice keeps at most 200
  packs, as many as one read of the list returns (`TOO_MANY_PACKS` past it),
  so no pack is hidden past the list; should a read still stop short, the
  list and a pack's page say so.
- **Letterhead (2026-12-20, owner's request).** The firm's letterhead, blank,
  has a page of its own: "Letterhead" on the forms page, for anyone who sees
  the forms (`?letterhead=everyday` or `?letterhead=legal`,
  `library/LetterheadView.tsx`). Two versions, chosen by the owner:
  Everyday (the logo and how to reach us at the top; the registered name,
  licence, registration and address along the bottom, as a form carries
  them) and Legal (the letterhead composed letters print on: the registered
  name and full address at the top, lines for the date and both references,
  the full particulars along the bottom of every page). Each shows page one
  and a sheet for the pages after it, and downloads as a PDF of both sheets
  (the print window, `templates/BlankLetterhead.tsx`, no page numbers, as a
  blank sheet prints any number of times) or as a Word file to type on
  (`templates/letterheadDocx.ts`: a different first page, every page
  numbered). The words come from `src/config/companyFacts.ts` or the
  composed letter's existing ones (`templates/letterheadParticulars.ts`); no
  new regulated wording. **Not on it: the directors' names**, which the
  owner has yet to give. "Compose letter" moved from the forms page to the
  letterhead's page; a new letter left unsaved returns there. A letter's and
  a form's preview now set their own text, muted and border colours: on
  screen the admin theme's `--muted` (a background colour) had been
  drawing a letter's tagline, licence line and "RE:" label near white,
  though they printed fine.
- **Honeycomb/Beeswax is gone (owner's decision, 2026-11-24): "not a workable
  solution."** The client drawer's Compliance tab used to run Honeycomb checks
  (registration, identity, CDD, financial intelligence, corporate, sanctions,
  address, Beeswax risk assessments, dossier export). All of it is removed:
  the panels, `RiskAssessmentPanel`, the `/integrations/honeycomb` routes and
  the server `honeycomb/` folder, plus a fake "sanctions screening" hook that
  reported "No matches found" after a timer without checking anything.
  Records those checks wrote are still in the KV store, unread. The
  `HONEYCOMB_API_KEY` secret is no longer read and can be deleted by the
  operator. Do not bring Honeycomb back in passing.

## How the other standing constraints came about

**Every typed number goes through the two shared numeric inputs.**
`NumberInputField` for plain numbers (what is typed shows as typed, no
leading 0) and `CurrencyInputField` for rands (the comma every three digits
and the "." for cents appear while typing, not after). This is an owner rule
(2026-10-09) and ESLint enforces it: a native `type="number"` input, or the
blur-time `formatCurrencyInput` / `cleanCurrencyInput` helpers in a
component, fail lint. See [`GUIDELINES.md`](../GUIDELINES.md) §8.3. Do not
reintroduce either to get a field working.

- **The six FNA / INA wizards are one flow.** Risk Planning, Medical Aid,
  Retirement, Tax Planning, Investment INA and Estate Planning run the same
  four steps (Client details, Calculation, Adjustments, Review & publish) inside `FNAWizardShell`, take the same
  `FNAWizardProps`, and publish through `useFNAPublish`. Client values reach a
  Step 1 form only through the shared review prefill, with shared facts
  declared once in `FNA_CLIENT_KEYS`; no wizard reads the profile or policies
  for them itself. Publishing lands the adviser on that category's FNA list in
  Policy Details with the new FNA highlighted, whether the wizard was opened
  from the category tab or from an accepted client intake. The FNA list,
  "View", publish, unpublish and delete go through the registry
  (`FNAConfig.listForClient`, `getById`, `publishFNA`, `unpublishFNA`,
  `deleteFNA`), which calls each module's own API. Never build an FNA URL by hand: a
  hand-written URL map is what sent the Investment INA and Estate lists and
  "View" to routes that do not exist, so their published FNAs answered 404.
  The rules, and the tests that hold them, are in
  [`architecture/fna-wizards.md`](../architecture/fna-wizards.md).
- **Investments have one goals model: "Goals", which is the Investment INA.**
  Advisers and clients see the investment analysis as "Goals" / "Investment
  Goals" (a goals analysis of discretionary needs, not a full FNA); the code,
  routes and KV keys keep the `investment-ina` name. The standalone Goal
  Planner (the old "Goals" dialog, `/goals` routes, `client_goals:` KV) was
  retired on 2026-11-24 because it kept a second list of goals with different
  maths. The "linked goal" marks on investment policies now come from the
  latest published goals analysis (`goalLinksByPolicyId`). Do not reintroduce
  a second goal store. One planner goal was left in production; its
  KV row was not migrated and is kept, unread, until an adviser re-captures it
  in Goals.
- **The public site states only checkable facts about the firm.** In October
  2026 a directory listing was declined because the About, Press and Careers
  pages carried unbacked, contradictory figures (55+/25+/15+ years, 200+ vs
  195+ clients, "20+ team members", a Cape Town office) and untraceable
  testimonials. Every claim now comes from `src/config/companyFacts.ts` (FSP,
  FSCA date, CIPC number, founder), and reviews render only from
  `src/config/publishedReviews.ts`, each with a public link and date; the
  section is hidden while that list is empty. `companyFacts.test.ts` fails if a
  public page reintroduces the removed figures. Navigate Wealth is presented as
  founder-led (Shawn Francisco); do not reintroduce headcounts.
- **The public calculators are one list.** `/calculators` and
  `/calculators/:id` (December 2026) publish the calculators named in
  `src/shared/calculators/public-calculators.json`; the app's pages, the
  prerender, the share pictures (their cards are drawn from the same file),
  the sitemap and llms.txt all read it. A page draws the admin's own
  definition, opens empty and keeps the visitor's figures in the page; it puts
  none in the address, and sends them only when the visitor asks for "Email
  me my report". That goes to the `calculators` function, which takes only
  the inputs, works the answer out again from the same definition, keeps it
  as a `calculator` submission and emails it from the firm's address (kind
  `calculator_report`, with a `calculator_report_alert` to the firm). Nothing
  a caller types but their name reaches the email, and the route is public,
  so it has the website forms' honeypot and blocklists plus a limit per
  caller and per inbox. Its analytics events
  (`calculator_view`, `_started`, `_answered`, `_next_step`, `_report_sent`, `_pdf_opened`)
  name the calculator and nothing else; `trackCalculatorEvent` drops any other field.
  Under an answer, Download PDF prints the admin's own report layout
  (`src/shared/calculators/report.ts`) from the figures in the page, with
  the general information line and no name, through the browser's print
  window ("Save as PDF"); nothing is sent to build it, and it is reported as
  `calculator_pdf_opened`, which names the calculator only.
  Each public calculator has its own generated photograph
  (`src/assets/calculator-cards/`, one series with the service cards), on its
  card and beside its heading from 960 px; `calculatorPhotos.test.ts` fails
  if a calculator is published without one. They exist only in the
  Navigator design, so both designs serve them. An id not in the list is a
  page not found, so adding a calculator to the admin never publishes it.
  They are a tab on Resources (`?section=calculators`), not an item in the
  header menu, which the owner asked to keep as it is. Twelve are public
  (December 2026); the definitions are the admin's, so a public one must not
  speak of "the client" to a visitor, which `publicCatalogue.test.ts`
  checks, and `publicDefinitions.ts` must list the same ids for the
  function. "Take this further" carries a visitor's figures to the next
  calculator in memory only (`src/site/sections/calculatorHandOff.ts`): not
  in the address, storage or history, so a reload or a shared link opens
  empty. The service pages link to their calculators from
  `serviceCalculators.ts`; Medical Aid has none.
- **Link previews read only the prerendered head.** WhatsApp, LinkedIn,
  Facebook, X, iMessage and Slack never run the SPA, so a page's share card is
  whatever `scripts/seo/seo-static-data.mjs` (`createStaticSeoHead`) wrote at
  build time. The card has its own text (`shareTitle`, `shareDescription`),
  separate from the 60/160-character search snippet, which in a chat read as
  sentences cut off mid-word; articles carry their whole headline and excerpt.
  Every public page has its own 1200×630 card under 300 KB (WhatsApp drops a
  bigger picture) in `public/brand-assets/share/`, drawn in the redesign
  canvas's two layouts by `scripts/seo/generate-share-images.mjs` (manual;
  re-run it when a page's hero copy or photograph changes). Article heroes go through Supabase Storage's image
  endpoint at 1200×630 (`format=origin`, about 100 KB) — a Pro-plan feature,
  billed per source image past 100 a month. Newsletter issues are prerendered
  too. An article or issue published after the last build has no prerender
  (publishing through the content pipeline does not rebuild the site), so
  `middleware.ts` gives link-preview user agents its tags from the public API
  (`src/middleware/share-meta.ts`); browsers are left alone. The edge port and
  the build must write the same tags: `share-meta-parity.test.ts`. WhatsApp
  caches a preview per URL, so a link shared before a fix keeps its old card
  for a while. It also keeps the picture under the picture's own address, so
  every card is named with a fingerprint of its contents
  (`…/about.png?v=053aa6fa9d`, `src/shared/brand/share-image-versions.json`):
  a redrawn card is a new address. Before that, WhatsApp went on showing the
  sail logo after the True North change (2026-12-20). `npm run share:versions`
  refreshes the fingerprints; `shareImageVersions.test.ts` and the build's
  `verify-seo-build.mjs` fail while one is stale or missing.
- **A profile patch must say `mode: 'merge'` (2026-11-24).**
  `POST /profile/personal-info` guesses "whole record" for any payload of more than
  five keys, or one carrying first name, last name and email together, and a
  whole-record save deletes the stored record first. The portal sends only
  the fields that changed, so a save of six address fields used to erase the
  rest of the client's profile. The portal (`useProfileManager`) and
  `updateUserProfile` now send `mode: 'merge'`; `mode: 'replace'` forces a
  whole-record save; no mode keeps the old guess for callers that send the
  whole record (the admin viewer, the first-login terms gate). Pinned by the
  "save mode" block of `client-management-profile-routes.contract.test.ts`.
  Any new caller that sends part of a record must send `merge`.
- **The client compliance record is a hand-over seam (2026-11-24).** The
  client fills it in from the portal (Profile → "Compliance & Consent"); staff
  see and edit it in the client drawer's **Compliance tab** (Overview, Client
  declarations, Compliance review), not under Personal details. It stores two keys on `user_profile:{id}:personal_info`:
  `complianceDeclarations` (PEP, source of funds and wealth, tax residency,
  FATCA, consents — the client and staff edit it) and `complianceReview`
  (risk rating, sanctions screening, KYC review dates — staff only). The
  edge function strips `complianceReview` from the client's own saves, carries
  the stored value over, and never returns it to the client
  (`STAFF_ONLY_PROFILE_FIELDS`). Both carry `schemaVersion: 1`, and all rules
  (review intervals, indicators, what is outstanding) are pure functions in
  `src/shared/compliance/clientCompliance.ts`, so the Compliance
  module (see above) reads and writes them as they are: finalising a risk
  report writes the rating, review date and screening outcome into
  `complianceReview`. The review intervals in `clientCompliance.ts` (12/24/36
  months for high/medium/low) are only the defaults for a review typed in by
  hand; a review that came from a risk report uses the RMCP's intervals.
- **The profile keeps planning inputs, not goals.** The profile's Planning
  section stores `planningProfile` (retirement age and income target,
  emergency fund, investment knowledge and experience, capacity for loss) on
  the profile record. It deliberately keeps no goals list, because Goals (the
  Investment INA) is the single goal store (see above). It shows the goals the
  client wrote on the application (`_applicationMeta.financialGoals`) and
  points to Goals. No FNA wizard reads `planningProfile` yet.
- **The admin audit trail is a table, and it is append-only.** Since
  2026-12-11 every `AdminAuditService.record` call writes a row to
  `admin_audit_log` (migration `20261211232850`) through
  `repositories/admin-audit-repository.ts`. Before that, entries were KV rows
  (`audit:admin:*`), the screen read all of them on every load and showed the
  newest 200, and the nightly KV cleanup deleted them after 365 days. What
  holds now, and must keep holding:
  - **Nothing edits or removes an entry.** Triggers refuse UPDATE, DELETE and
    TRUNCATE for every role, `service_role` included, and it holds only SELECT
    and INSERT. There is no retention job. Removing entries means a migration
    that drops the triggers, on purpose.
  - **Who did it comes from the verified session, not the call site.**
    `auth-mw.ts` notes the signed-in user on the request context
    (`noteRequestActor`) and the service uses that. Call sites had passed
    `'system'` with a hard-coded `'admin'` role (626 of the 1,492 entries
    copied over, which is why older entries read "Name not recorded") or an id
    read from the request body. A call site that names a connected agent or a
    scheduled job is left as it says. The person's name is stored on the entry
    from their staff record at the time.
  - **Reads go through SQL functions** (`admin_audit_page` and
    `admin_audit_actors`; `admin_audit_summary` exists and nothing calls it
    yet), which leave out entries made by clients and entries recorded as
    `restricted`. The repository never
    selects from the table, so a restricted entry cannot reach the screen, the
    export or any other caller of the service. A call that must stay off the
    shared trail passes `restricted: true`.
  - **Every staff write is recorded, with or without a `record` call.** About
    86 `record` calls sit in 34 of some 130 route files; the rest used to change
    things without a trace. Since 2026-12-12 `create-app.ts` hands every
    finished request to `recordStaffRequest` (`admin-audit-service.ts`), which
    writes one entry (category `activity`) when the request was a POST, PUT,
    PATCH or DELETE that succeeded, was verified as someone who is not a
    client, and wrote no entry of its own. The summary is the path's own words
    (`PATCH /clients/<id>/profile` reads "Clients: update profile"); nothing is
    read from the body. Three things keep that true:
    - Whoever verifies a token must call `noteRequestActor`. The guards in
      `auth-mw.ts` do, and so do the four files that check the token
      themselves (`fna-auth.ts` for the needs analyses, `ai-advisor.ts`,
      `ai-intelligence.ts`, `tasks-digest-routes.ts`); until this change those
      four did not, so their writes had nobody to be attributed to. The
      recorder's test fails when a file that calls `auth.getUser` does not.
    - `NOT_AN_ACTION_RE` lists, route by route, the write-verb requests that
      are left out: searches, previews and calculations that store nothing, a
      question to a model, read receipts, the browser error reporter and the
      record-of-advice autosave. It is exact routes and not a word list
      because the same words sit on routes that store or send (see the
      recorder's tests). A new read-only POST that is not added is recorded,
      which is noise; a change is never dropped.
    - A router whose entries must stay off the screen calls
      `noteRestrictedRequest()` in its first middleware. Every entry written
      during such a request is restricted, the recorder's included, whatever
      the call site passed.
      Not recorded yet: sign-ins, and requests the server refused (the next
      slice in `ROADMAP.md`). Scheduled jobs and connected agents appear only
      where their code calls `record`.
  - The old `audit:admin:*` KV rows were copied, not deleted. The nightly
    cleanup retires them at 365 days; the copies in the table stay.

- **Read needs analyses through `repositories/needs-analysis-repository.ts`
  (2026-12-16).** Each planning area keeps its analyses differently: risk and
  retirement as `risk_planning_fna:<id>` / `retirement_fna:<id>` with a
  per-client `:list` and a `:latest` pointer to the last published one; medical
  under two layouts (`medical-fna:client:<clientId>:` and
  `medical-fna:client_<clientId>_`); investment, tax and estate under
  `<namespace>:client:<clientId>:`. These are the keys
  `GET /fna/batch-status/client/:id` reads, which is what the adviser's
  overview shows. The client portal's portfolio summary, Vasco's client record
  and the record-of-advice snapshot each named their own prefixes, and read
  `risk-planning-fna:client:` and `retirement-fna:client:`: production holds no
  row of the first, and retirement left the second. A client with a published
  risk analysis read "Not Yet Assessed", and Vasco and the record of advice
  said there was none. The reader returns only a published analysis as
  content; a draft is counted and never shown, so a draft no longer appears in
  the portal as "Assessment In Progress".

## Operator items, as described in December 2026

**Will builder.** Built: `POST /wills/drafts` stores a signed-in person's
answers in the `wills` table and drafts the will after the response; `GET
/wills/drafts/:id` reads how it ended, and `GET /wills/drafts/:id/preview.pdf`
is the will laid out to print, marked as a draft. Its text is set in an
embedded Noto Serif that has every South African letter; a will with a letter
from another script is refused with `WILL_NOT_PRINTABLE` rather than printed
wrongly. `POST /wills/drafts/:id/issue` makes it the document to sign: the same
pages without the draft mark and with a verification code on each, stored once
in the private `wills` bucket with its SHA-256 beside the code in the table;
`GET /wills/drafts/:id/document.pdf` serves that stored file and refuses to if
it no longer matches its fingerprint. `POST /wills/verify` is public and
limited per address: given an issued will's code or the SHA-256 of its file, it
says whose will it is, when it was issued and how many pages it has. The public
`/verify` page uses it: a card for the code, and a dropped file that is no
signed document is tried as a will. Deleting an account deletes its rows in
`wills`, and the nightly `wills-file-sweep` job (02:35 UTC) then removes its
files from the bucket: `POST /wills/jobs/sweep-files`, which answers the cron
token alone, asks `public.will_files_unclaimed` for the files no row points to
that were made more than an hour ago, and removes them through the Storage API,
at most 200 a night (Postgres refuses to delete Storage files itself). The same
sweep removes the file of an issue whose record got no answer from the database
and was in fact not written. It has not yet run on a file: the bucket was empty
when it shipped. A client reaches the other routes only while the will builder
is switched on for clients. That is one setting
(`platform:feature_flags:will_builder` in the key-value table), off until an
admin changes it with `POST /wills/setting`, and each change is in the audit
trail; `GET /wills/status` tells anyone which it is. Every request reads it, so
switching it off shuts clients out at once. A client may ask for five drafts in
a day, and one runs at a time for each person. `GET` and `POST /wills/answers`
keep a person's unfinished answers, one set each, in `will_questionnaires`
(they go when the account goes), and `GET /wills/drafts` lists the caller's
wills. The portal questionnaire is at `/dashboard/estate-planning/will`,
reached from "Draft My Will" on the estate planning page: an admin always sees
it, a client only while the setting is on. An admin switches it on or off on AI
Management's Overview tab, under the Vasco switch, after a confirmation. A will
the rules hold for an adviser waits on AI Management's Wills tab (`GET
/wills/review`, admins only), the one waiting longest first, with why the rules
held it; the adviser opens it as a page, reads the text and the reasons,
downloads the draft and issues it to the client, which is how a held will is
released. When a draft ends held, the client's adviser is emailed a link to
that page (`will_held_alert`, `wills/held-alert.ts`), or the practice mailbox
when nobody is assigned or the adviser is not an admin and so cannot open the
tab; the email gives the client's name and how many things held the will, and
not what they are. No such email has been sent from production yet. While it is
on, the Get a Quote page's "Draft My Will" captures the lead and opens the same
questionnaire for visitors at `/get-quote/estate-planning/will`, with the
answers kept on their device for seven days at most and carried into their
account when they sign in; while it is off, it opens the older drafting form.
Neither has been opened with a real sign-in. Without the key a draft ends as
`failed` with `AI_NOT_CONFIGURED`. Open until the owner saves
`ANTHROPIC_API_KEY` as an Edge Function secret in the Supabase dashboard, and a
signed-in admin's `POST /functions/v1/wills/drafting/check` answers `{ "ready":
true }`. That request asks the model one fixed question about nobody, in the
form a drafting request takes, so it proves the key, the model id and the
request options together. Without the key it answers 503 `AI_NOT_CONFIGURED`
and sends nothing. The model is `claude-opus-5-5` unless `WILLS_CLAUDE_MODEL`
names another; an id the account cannot serve answers 502
`AI_MODEL_UNAVAILABLE`.

**SubQ, the second AI provider.** Built, off by default, and verified live on
2026-12-02 (structured JSON and PDF input both answered by SubQ). SubQ accepts
no `temperature` but 1 and counts reasoning against `max_tokens`, so its
requests omit the first and add headroom to the second. `callResponses` sends
any model id starting `subq-` (e.g. `subq-savant-1.4`) to SubQ's
OpenAI-compatible API and falls back to OpenAI on any failure, a missing key
included. Two features can opt in, one secret each: the client document
summariser (`OPENAI_SUMMARY_MODEL`) and the RoA module conversation
(`OPENAI_ROA_MODEL`). Open until the owner saves `SUBQ_API_KEY` as an Edge
Function secret and sets one of those to a SubQ id. Clearing it rolls back.
Nothing else reaches SubQ: the bare Chat Completions callers have no fallback
and must stay on OpenAI.

**Agent Hub.** Rebuilt 2026-11-24 as a sidebar module around services, logins
and plain-English skills, renamed Agent Hub (Practice → Agent Hub) on
2026-12-21 when the To-Do Skills tab moved in: one Skills list of procedures
and sign-in skills, exposed to outside agents (Claude, ChatGPT) over MCP by the
`agent-hub` function. Navigate Wealth is a built-in service whose logins carry
the platform map. Open until the owner adds the Navigate Wealth platform
account agents sign in with, writes the first skills and connects the first
agent. Super admins open it without two-factor; the code step in
`vault-unlock.ts` is dormant. The broker-operations backend (`broker-ops-*.ts`)
no longer has a screen and holds no data: remove it or give it one.

**Policy document intake.** Live (2026-10-01). Migration
`policy_document_intake` was run by the owner in the SQL editor, because the
connector's approval prompt for SQL containing DELETE kept timing out, and
recorded as `20261001120000`. That approval was for the install only. An agent
that can make an HTTPS request uploads the PDF whole to `POST
/policy-document-intake/upload` with its own agent token (a super admin issues
one in the Portfolio tab), and it is normally stored in the same request. An
agent with only the connector uses `policy_document_intake_submit(…)`, or
`put_part` then submit. A PDF with no `%%EOF` is not a whole file, and the
worker refuses it. Open until the first real hand-over reads `processed`.

**Document summaries.** The client Documents › Activity timeline summaries go
through the OpenAI Responses API (`client-document-summaries-ai.ts`), on the
first model in `SUMMARY_MODEL_PREFERENCES` that the `OPENAI_API_KEY` account
serves: `gpt-6.2-sol` since 2026-12-10, at low reasoning effort, the same model
Ask Vasco ranks first. Older entries still name the model that wrote them
(`gpt-4o` before then); a super admin can rewrite one on the new model with its
refresh button. GPT-5 and later refuse `temperature`, which is why
`isResponsesOnlyModel` covers every generation from 5 up. Each entry records
the model that answered, so an entry naming `gpt-4o` after that date means the
Responses call failed and the Chat Completions fallback answered: look for
`Responses API failed` in the function logs. To pin a model, set
`OPENAI_SUMMARY_MODEL`; clearing it restores the ranking. A PDF that needs a
password to open is never sent (the provider rejects the whole request for
one); the entry names it, and filing an unlocked copy then regenerating reads
it. One encrypted only against printing or copying opens without a password and
is read as normal.

## Dependency advisories, 2026

- GHSA-86w9: **Accepted by the owner, 2026-10-02.** `node-forge` (via `@signpdf/signer-p12`) has a high advisory in RSA signature _verification_, no fixed release; `esign-pdf-protect.ts` only signs, so it is unreachable. `npm-audit-baseline` was 0 → 2; **floor back to 0 on 2026-11-13** now that `node-forge` 1.4.3 is locked and `npm audit` reports no high/critical (#472, #411). Still open: the edge import `esign-pdf-protect.ts` pins `npm:node-forge@1.4.0`; move it to 1.4.3 only with a Deno signing check, since it runs the e-signature path.
- GHSA-hq66: **Avoided, 2026-10-09.** `pdfjs-dist` from 5.6.83 up to 6.2.108 can run arbitrary JavaScript when a malicious PDF is opened; the admin e-sign viewer opens uploaded PDFs. The grouped Dependabot bump to 5.7.284 was declined: `package.json` holds `~5.5.207` (unaffected) and `.github/dependabot.yml` ignores the affected range. The way forward is the deliberate move to 6.2.108+, a major with its own API changes.
- GHSA-fc5q: **Floor raised, 2026-11-17.** A ReDoS in `picomatch` <=4.0.7 (every release; no fix exists). It reaches the tree only through dev/build tooling — vite, vitest, typescript-eslint, lint-staged — so nothing shipped can hit it. `npm-audit-baseline` 0 → 13 (one advisory counted through 13 packages). **Floor back to 0 on 2026-12-06:** `npm audit` no longer reports it for the locked picomatch 4.0.4, and reports nothing else at any severity once the `glob` override below is in.
- GHSA-c6wh: **Fixed, 2026-12-06.** `glob` <=14.0.5 ignores an absolute `ignore` pattern when the working directory's path contains braces. It reached the tree only through `exceljs` 4.4.0 (its `archiver` and `unzipper` dependencies; `exceljs` has had no release since 2023) and was reported as six moderate findings. The browser loads `exceljs`'s prebuilt bundle and never runs that code; only the unit tests load the Node build. `package.json` `overrides` now pins `glob` to `^14.0.7` for the whole tree, where `exceljs` is its only user. If another package ever needs an older `glob`, scope the override rather than remove it.
- GHSA-2756: **Fixed, 2026-12-10.** A zip-slip file write in `unzipper` <=0.12.3, published this week and reported as two high findings (`unzipper`, and `exceljs` 4.4.0 which depends on it). Only `exceljs`'s streaming workbook reader uses `unzipper`, and nothing here calls that reader: the app writes workbooks and reads them with `xlsx.load`. `package.json` `overrides` pins `exceljs`'s `unzipper` to `^0.12.5`, the first fixed line; the reader was checked against it. `npm audit` is clean at every severity again.
- GHSA-rwwr: **Fixed, 2026-12-21.** Uncontrolled recursion in `plist` <5.0.1, published that day and reported as five high findings: `plist` and the Capacitor 8 command-line tool's `native-run`, `xcode` and `simple-plist`, which all load it. Only that tool reads plists, and only the app's own `Info.plist` and Xcode project files, on a developer's machine or in `Mobile Build`; nothing shipped loads it. #877 first raised `npm-audit-baseline` 0 → 5, on the reading that `plist` 5, an ES module, would break the tool's `require`. It does not: Node 22 loads it through `require` with the same `parse` and `build`, and it reads and writes `ios/App/App/Info.plist` byte for byte as 3.1.1 did. `package.json` `overrides` now pins `plist` to `^5.0.1`, the floor is back to 0, and `Mobile Build` runs `cap sync` against it.
- GHSA-wp8c: **Fixed, 2026-12-21.** A denial of service in `parse5` 7.0.0 to 8.1.0, reported as one high finding. It reaches the tree only through `jsdom`, which the unit tests use; `jsdom` 29.1.1 already accepts the fixed 8.1.1, so only the lockfile moved (#877). `npm audit` is clean at every severity again.

## The September 2026 auth review: what it closed

- **Anyone could become super-admin in two requests.** `POST /auth/signup`
  (no caller in the SPA) created PRE-VERIFIED accounts for any address,
  unauthenticated and unlimited, and a second hardcoded super-admin address had
  no account. Both are gone. So are `/auth/ensure-dev-user` and
  `/auth/create-superadmin` (a single static secret could reset any password or
  mint a super-admin), and the unauthenticated `/auth/login-success` (it reset
  the login lockout for any address), `/login-validate`, `/login-failure` and
  `/password-reset-request`. `/auth/logout`, `/auth/security-status` and
  `/auth/clear-rate-limit` now require a session.
- **Any user could self-assign a staff role.** `resolveTrustedRole` passed any
  `user_metadata.role` other than admin/super_admin/adviser through, so
  `supabase.auth.updateUser({ data: { role: 'compliance' } })` read every
  client's full RoA context and every Ask Vasco transcript. No role is read from
  `user_metadata` any more.
- **2FA was per account, not per sign-in** — a stolen password skipped it
  whenever the owner had verified in the previous three hours. It is now bound
  to the GoTrue `session_id`, guesses sit behind the atomic limiter, codes go
  only to the account's own address, and switching it off emails the holder.
- **Any admin could take over the owner** by resetting the password, disabling
  2FA, suspending or moving the sign-in email of a super-admin.
  `ensureCanAdministerTarget` refuses all four; admin resets are audited and
  always announced to the account holder.
- **Data reads:** any signed-in user could list any adviser's clients
  (`/personnel/:id/clients`); three FNA `latest-published` reads (estate,
  investment, medical) needed no login at all; advisers could read any client's
  RoA context and FNA batch status. All now go through `client-access.ts`.
- **Smaller:** per-email lockout buckets are keyed on the normalised address;
  the owner address is exempt only from the per-account lockout, not the per-IP
  limit; the e-sign, AI and Vasco limiters and the e-sign evidence IP use
  `CF-Connecting-IP` rather than the caller-controlled first `X-Forwarded-For`
  entry; email-change codes come from a CSPRNG; the `/kv-store` denylist covers
  the namespaces that actually hold credentials (`portal-credential:` was
  readable while the reserved name guarded nothing); the login `returnUrl`
  accepted `/\host`, an open redirect.
- **E-sign signing without any credential.** `POST /esign/envelopes/:id/sign`,
  `/reject`, `/signers/:id/verify` and `/signers/:id/otp/send` took a signer id
  with no session and no signer token, and `/sign` skipped every check the
  token flow makes (state, expiry, OTP/KBA, order, field ownership) before
  triggering the platform-sealed completion. Nothing called them; they are
  deleted, with their dead SPA wrappers.
- **Staff-only routers any client could use.** Honeycomb KYC/AML (paid checks
  and the raw `/proxy` under the firm's API key, plus every client's results;
  since removed altogether), website submissions (every lead, plus firm-branded `/invite` email to any
  address), newsletter subscriber admin, policy extraction (other clients'
  extracted policies, paid bulk re-extraction) and saved retirement scenarios
  were `requireAuth`. All are `requireAdmin`; every caller is in the admin
  panel. The compliance registers had the same hole; that API has since been
  removed with the Compliance module (see Standing constraints).
- **Ownership:** policy documents (signed URL, replace, delete) take the
  caller's `clientId` through `requireClientAccess`, like the sibling
  `/policies` routes.
- **2FA sign-in order.** The login page installed the session before the
  challenge, so AuthContext hydrated with an unverified session, got
  `TWO_FACTOR_REQUIRED` and signed out mid-challenge. It now holds the tokens
  and installs only after the code passes; abandoned sign-ins are revoked.
- **Timing.** The portal-worker secret (which gates plaintext insurer-portal
  credentials), the quality-issues ingest token and the KV-cleanup,
  publications and e-sign reminder cron checks compared with `===`; all use
  `constantTimeEqual`, pinned tree-wide by `shared-secret-compare.test.ts`.
- **The e-sign sender side is staff-only.** Every sender route authenticated
  with `getAuthContext`, which any signed-in user passes, and scoped data to a
  "firm" that for a client is their own user id — so a self-registered client
  could upload a PDF, email platform-branded signing requests to anyone, and
  mint v1 API keys and webhooks. Bulk void/remind had no role check, templates
  and campaigns were global, and anyone could republish the consent text every
  signer sees. Every sender route now requires an admin (consent publishing a
  super-admin). `esign-sender-admin-gate.test.ts` walks the router's own route
  table: anything not on its short open list (signer-token flow, `verify-hash`,
  active consent text, `/me/*`, cron, the API-key `/v1/*`, a client's own
  envelope list and the four client history reads) must refuse a client.
- **E-sign ownership.** Invites, fields, recall, remind, delete, evidence pack,
  reminder config, signing mode, draft settings, recovery-bin restore/purge and
  bulk void/remind now check the envelope's firm; invites refuse a sent
  envelope. Webhook replay re-queued a delivery before checking its firm; the
  check now comes first. The client envelope list restricted only the `client`
  role, so any adviser could list any client's envelopes; it uses
  `client-access.ts`.
- **Documents.** `PATCH /documents/:userId/:documentId` spread any field over
  the stored record, so a client could repoint `filePath` at another client's
  file and then download or delete it. Unknown fields are stripped, a client
  can change only `isFavourite`/`status`, and download and delete touch only a
  path inside the owner's folder. `/link` (http(s) only), `DELETE` and `/email`
  are admin-only. `POST /profile/upload` requires a `userId` (no shared `temp/`
  folder) and `/profile/send-documents` is admin-only and skips paths outside
  the client's folder.
- **Other guards.** `/integrations/config` and `/template` (every client's
  policies for a provider) are admin-only; `POST /medical-fna/create` checks
  `body.clientId`, and the FNA coverage test now sweeps body client ids too;
  `fna-intake-routes.ts` no longer shadows the canonical `assertClientAccess`,
  and accept/request-info check the session's client; RoA drafts check the body
  client and strip lifecycle fields; staff Ask Vasco requires an admin or the
  assigned adviser; `/ai-intelligence` resolves the role with
  `resolveTrustedRole` and admits admins only (it trusted the KV profile role
  and let any adviser reach every client); the resource library, brand kit
  reads, cron and KV-cleanup status are admin-only; `GET /publications/articles`
  and `/articles/:id` serve only published articles unless the caller is an
  admin, and (since 2026-11) every public article read returns only the fields
  in `PUBLIC_ARTICLE_FIELDS` — before that it also served the research
  pipeline's `internal_*` notes and source URLs; a generic FNA update can no longer set `status` (publishing is its own
  admin route).
- **Assigned adviser.** A client's own profile save could set `adviserId` /
  `applicationId`, which decide who their assigned adviser is — the thing
  `client-access.ts` grants an adviser access by — and a full-replacement save
  erased every server-owned field it did not send. Non-admin saves now carry
  those fields over from the stored record.
- **Smaller.** New request ids come from `crypto.randomUUID()` (the id is the
  only credential on the public completion link; it was a timestamp plus
  `Math.random`). Ask Vasco's gate now sets `userId`, so the per-user AI caps
  apply rather than only the per-IP cap. A guard records the verification it
  performed, and later guards and `getAuthContext` reuse it for the same token,
  so a request verifies once however many of them it passes (a router-wide
  `requireAuth` in front of a route's `requireAdmin` used to cost a second
  GoTrue round trip and store read).

## The client portal, campaigns and the adviser Overview, December 2026

- **Clients read their policies; only staff change them** (2026-12-16). The
  `/integrations/policies` writes (create, update, delete, archive,
  reinstate, recalculate totals) and the policy-document upload and delete
  passed `requireClientAccess`, which admits the client themself, so a
  signed-in client could rewrite or delete their own policy record. They now
  use `requireStaffClientAccess` (platform admin or the assigned adviser);
  reads and the document download are unchanged. No portal screen called
  them.
- **"Make a Change" needs the client's session** (2026-12-16). The portal
  posted it to the public `POST /submissions` with the anon key and a
  client id the browser chose, so anyone could file a change request against
  any client. It now goes to `POST /client-portal/change-requests`, which
  takes the client from the session, accepts only one of their own active
  policies and allows 10 an hour; the public route refuses a
  `change_request` or a `client_portal` channel. The admin Submissions inbox
  shows it as before. The client sees their requests under "Your requests" on
  Products & Services (`GET /client-portal/change-requests`, newest 20). Each
  one makes its own To-Do task (since 2026-12-25), and the status follows that
  task: Received until someone starts it, then In progress, Done once it is
  completed, Closed if it is archived unfinished. Staff notes, the task and who
  handles a request are not sent. Submissions are keyed by id alone, so a per-client
  index (`client_change_request:<clientId>:<inverted time>:<submissionId>`) is
  written when a request is filed. Keyed by inverted time, a client's newest
  requests come first in the store's ascending read, which returns at most
  1,000. Requests filed before 2026-12-16 are not indexed, and production held
  none. Each policy shows when the practice last changed its
  record ("Last updated" in the policy table, "Updated 05 Dec 2026" in the
  policy dialog), from the record's `updatedAt`.
- **Portal Home is built around the client's plan** (2026-12-16). Home
  (`portal/home/HomeSummary.tsx`) shows net worth, how many of the five plan
  areas the adviser has reviewed ("2 of 5 areas reviewed", with no score),
  each area's verdict, the retirement outlook, what is waiting for the client
  (documents to sign and open change requests), the adviser and the latest
  documents. An area gets a verdict (shortfall, review, on track) only from a
  published needs analysis; an area without one shows what the client holds
  and "Not reviewed". Since 2026-12-18 it is laid out as the design's `Main`
  in the portal's own parts (`portal/ui/nw.ts`, `NwParts.tsx`): the net worth
  panel beside plan review, the Ask Vasco questions, what is waiting beside
  the adviser, the plan's rows (a bar only where both what is held and what
  is needed are known: life cover and the retirement projection), then the
  retirement outlook, the budget against the 50/30/20 guide (the profile's
  own lines with the known premiums and repayments, as Profile → Budget adds
  them) and the latest documents. `HomeDashboardPage` reads
  `useClientOverviewData` itself and shows the summary alone: the adviser's
  detail panels (charts, balance sheet, family, activity) are no longer
  repeated under it, and a failed load shows no figures. The design's net
  worth line ("Up R 186 000 since June") and score out of 100 are not
  shown: no history of net worth is kept, and no per-area score is defined.
  "Download my report" saves the client report as at that moment
  (`portal/report/`): a portrait A4 PDF drawn in the browser with a cover
  (headline figures and contents), the plan at a glance, protecting your
  family (cover against the published risk analysis, and how the life cover
  need was worked out), your retirement (the published analysis's projection,
  need and the extra a month that closes the gap), what you own and owe and
  your money each month (the profile's assets, debts, income and 50/30/20
  budget), your family and estate (the published estate analysis's stored
  figures and will status, never re-estimated), everything you hold, your
  funds (each policy's fund table with 1, 3 and 5-year returns, and the asset
  mix looking through the funds, from the fund library fetched at the click;
  if the library cannot be reached the report is still made and says so), and
  where the figures come from. Page 2 also lists what is waiting for the
  client. A page with nothing to show is left out. It builds the portfolio schedule first and
  reads its tables and totals, narrowed to four columns for a portrait page,
  so the report and the schedule cannot disagree. It works out no figure the
  adviser has not: a need, gap or verdict appears only from a published
  analysis. Own and owe, budget and tax, family and estate, the funds in each
  policy, markets and open items are still to come.
  "Ask for a review" opens the meeting request until a review request exists.
  Investments are graded by the published goals analysis's goal results (the
  worst goal decides; none measured reads "Review"). A signature is listed
  only while the client's own signer record is unsigned, and "Review and
  sign" opens `/sign` with the client's own token.
- **Portal Policies lists every policy by area** (2026-12-16). The page at
  `/products-services-dashboard` (nav "Policies") shows totals, then one
  section per area the client holds something in, in Home's order, each with
  the same verdict Home shows (`portal/home/useClientPlan.ts`). Short-term and
  other policies no area covers, which the old page never showed, are listed
  under "Other policies". A row opens the area's page, which shows every field
  on record. A policy with a change request the practice has not closed is
  marked "Change in progress". "Give an instruction" works on any policy in an
  area. Each area keeps the client's needs discovery and a quote, and so do
  the areas the client holds nothing in. "Download schedule" saves the
  portfolio schedule as at that moment: a landscape A4 PDF drawn in the
  browser (`productsServices/schedule/`), with a summary page, then risk cover
  and medical aid, retirement, and investments with other policies, each kind
  in its own table. It reads the same policies, analyses and plan as Home, so
  its totals leave out business cover and cover through an employer (shown,
  marked "not counted"), and a "Your plan needs" row or verdict appears only
  against a published analysis. The funds inside each policy are not on it
  yet; they come with the fund library. "Life cover" is the client's
  own life cover as Home counts it, not every risk benefit; and a living
  annuity's income is no longer read as a premium in the portal's holdings
  (`client-portal-holdings.ts`), so "Premiums a month" counts only money the
  client pays. Since 2026-12-18 the page follows the portal design: each
  area is a table (policy, cover or value, premium or contribution, status,
  Open) that becomes stacked rows on a phone, and the client's requests sit
  on their own "Instructions" tab, counted "N in progress", which appears
  only once the client has sent one.
- **Portal Documents** (2026-12-17). The page at `/transactions-documents`
  (nav "Documents", after Policies) lists what is waiting for the client's
  signature (the same envelopes Home reads), then every document the
  practice holds for them as one table: name, kind, policy number, date and
  download, folding to name over "kind · policy · date" on a phone. Packs of
  several files open in place. The filters are Document History's (`/history`):
  search (title, file name, link, description or policy number), category
  and date range. A client can star a document, and opening a new one marks
  it viewed. Those two fields are all a client can
  change (`documents-validation.ts`). The empty Transactions tab is gone:
  no provider transaction data exists. A client cannot upload a document
  yet, and "What we hold for you" (the identity and compliance checklist in
  the design) needs a source the practice does not record yet. Since
  2026-12-18 it links to "Signature history" (`/e-signatures`) and "Document
  history" (`/history`), which the phone tab bar has no tab for, and is drawn
  in the portal's parts (`portal/ui/nw.ts`); the filters are unchanged.
- **Portal Budget sets the month against 50/30/20** (2026-12-17). The
  profile's budgeting section (`portal/budget/BudgetPlan.tsx`, split by
  `shared/budget/budgetSplit.ts`) shows take-home pay, needs, wants and
  savings against the guide, then one table per group. The client edits only
  their own lines; premiums from their policies and repayments from their
  debts are listed read-only beside them, and a typed line with the same
  amount as one of those is flagged as a likely double count. It saves with
  the profile's Save button, as before. The admin budget screen
  (`BudgetingPage.tsx`) is unchanged. There is no emergency-fund figure: no
  record holds one. The client report's budget table still counts only the
  typed lines, not premiums and repayments.
- **Portal Profile is grouped** (2026-12-17). `/profile` lists its sections
  under About you, Your people, Your money, Planning and Account
  (`portal/profile/profileSections.ts`), beside the open section on a desktop
  and as the whole page on a phone until one is chosen. Beside a section is
  only what the profile records (people, accounts, the risk profile's result,
  needs as a share of take-home pay). The design's "profile complete"
  percentage is not shown: nothing defines it for a client. Sign-in and
  security stays its own page. There is no notification settings page yet.
  Family reads each person as "Spouse · 44 · born 2 Feb 1982" with "Depends
  on you" and "In your estate plan" (`portal/profile/familyView.ts`); the
  design's "How your family shapes your plan" panel is not built yet.
- **Communication campaigns: files and images** (2026-12-22). Attachments go
  out with the email and appear on the portal message. A send is refused before
  anyone is emailed if a file cannot be read, or if the files times the
  recipients pass 200 MB (an Edge Function would stop part-way). An image in the
  message is resized to email size and stored; the message carries its link.
- **Communication campaigns: who gets it, and once** (2026-12-23). Every send,
  now or scheduled, reads the client list first and uses today's addresses;
  closed accounts are dropped, from groups too. "Send now" can be repeated
  safely (the browser does so when a reply is lost): the wizard gives a message
  its id, the first send claims it, a repeat only reports on it. A client
  without an email address counts as not sent. Family sharing a mailbox gets
  one email, or one each when merge fields make them differ. The last step
  shows the real result. Merge fields come from one list,
  `src/shared/communication/mergeFields.ts`; a message with any other `{{…}}`
  is refused. Adviser name, provider and policy count were removed: two of 202
  client profiles name an adviser.
- **Transactional emails: the list is what is sent** (2026-12-23).
  `DEFAULT_TEMPLATES` in `email-core.ts` holds only emails with a sender that
  reads them; nine without one (among them the fixed-wording application and
  password emails) were taken off the screen. A stored row holds what an admin
  changed and is laid over the default by `getEmailTemplate`, for the screen and
  the senders alike. The body is stored as `bodyHtml`; `content` in older rows
  was never sent and is ignored. A save with a field that email cannot fill in is
  refused. Update schemas carry no defaults: `.partial()` keeps them, and that
  blanked subjects and emptied groups.
- **Scheduled campaigns** (2026-12-22). A message can be scheduled for a South
  African date and time, once or repeating (`src/shared/communication/schedule.ts`).
  pg_cron `communication-scheduled-send` looks every minute and calls
  `communication-scheduler.ts` only when one is due. One message goes out per
  minute, so each send has a whole Edge Function to itself. Each repeat is a
  campaign row of its own, filed when the one before it starts; cancelling the
  waiting one in History ends the series. A send that dies part-way is marked
  failed after 15 minutes and never retried, so nobody is emailed twice.
- **Portal Messages** (2026-12-17). `/communication` (nav "Messages") keeps
  the inbox's own filters (search, category, date range, Clear Filters) above
  a list of messages; each is a button and opens into a reader beside the
  list on a desktop, or as the whole page on a phone until "Back to
  messages". The adviser's HTML is sanitised as before. A client replies by
  email or phone: the portal has no reply channel, so the design's "Reply"
  box is not built. "Book a meeting" opens the same request Home does.
  Since 2026-12-18 it is drawn in the portal's parts (`portal/ui/nw.ts`):
  the open message is marked with a violet edge, the reader's subject is
  set in the serif. The filters are unchanged.
- **The portal wears the admin's Navigator theme** (2026-12-18).
  `PortalShell` puts `nw-portal-theme` on `<html>` while it is mounted, and
  `src/styles/admin-navigator.css` hangs every rule off that class or the
  admin's. So the shared components and Tailwind's neutrals inside the
  portal (the profile's forms, the will builder, security, Vasco) take the
  design's paper, ink and violet without each being restyled. The public
  site wears neither class. Portal page titles (`portal/PortalPageHeader.tsx`)
  are the design's light serif header; the dark banner is now
  `site/components/HeroPageHeader.tsx`, used by the public Ask Vasco page
  only. The profile and Sign-in and security share the design's side rail.
  The design's "Profile complete" score and the notification settings table
  are not built: nothing computes the one or stores the other. Vasco's chat
  (`shared/vasco-chat/`) marks its avatar and bubbles with `data-vasco`, and
  the sheet draws the mark and the reader's questions in ink, in the admin and
  the portal; the public site's chat keeps its own look.
- **The portal has its own frame** (2026-12-18). A signed-in, approved
  client no longer sees the website's header, the dark eight-tab bar or the
  black footer (`portal/shell/PortalShell.tsx`, from `MainLayout`). A
  desktop gets a white top bar with Home, Policies, Documents, Messages (with
  the unread count) and Profile, the Ask Vasco field and the client's
  initials, which open Profile, Sign-in and security, the admin for staff,
  and Sign out. A phone gets a slim top bar (Messages and the initials) and a
  bottom bar of Home, Policies, Vasco, Documents and Profile, left off the
  will builder, whose own footer sits there. Signatures and history are
  under Documents, security under Profile (`portal/shell/portalNav.ts`);
  every route is unchanged. Pages sit on paper at the design's 1264px width,
  and the footer keeps the regulatory text and every legal document in a
  light line. Signed-in clients not yet approved keep the old frame.
- **Ask Vasco from any portal page** (2026-12-17). The portal nav has an
  "Ask Vasco about your money" field, also opened with "/" when the client is not
  typing (`portal/vasco/AskVascoBar.tsx`). Enter takes the question to
  `/ai-advisor?ask=`, which puts it in Vasco's box for the client to send;
  nothing is sent to the model from the bar. A few words also find the
  portal page they name (`askVasco.ts`), and each page offers a few
  questions to ask. It is not shown on Vasco's own page.
- **Admin client Overview is one designed page** (2026-12-18; replaces the
  2026-12-17 card stack). On the adviser's client page the Overview is
  `overview/RecordOverview.tsx`: a "Financial position" card
  (`PositionHero.tsx`: net worth with its saved-snapshot trend and "Save
  snapshot", portfolio value, monthly premiums against gross income, and the
  health score with the five indicators it is made of), then a work column
  beside a client rail. The work column holds "Needs attention"
  (`AttentionCard.tsx`): act-now and keep-an-eye items with one action each,
  cover shortfalls of a priority grouped into one line that points to the
  plan, unstarted needs analyses as one line of areas, and the routine items
  under "Worth raising at the next meeting". Then "The plan" (`PlanTable.tsx`,
  `clientOverview/planRows.ts`): a measured need is a row with its cover drawn
  against the published recommendation, its status and gap; an unmeasured need
  is a small tile of what the policies hold, with no column of dashes. Then
  "Portfolio" (`PortfolioCard.tsx`, `clientOverview/portfolioRows.ts`), grouped
  by kind with each group's monthly cost, and the charts and needs-analysis
  cards in two closed rows. The rail (`ClientRail.tsx`) holds the client facts
  (`clientOverview/recordSummary.ts`), balance sheet, family, documents
  (identity and income papers by name, policy documents and needs analyses
  counted, every document behind one button) and recent activity. Snapshots
  are read and saved by `clientOverview/netWorthSnapshots.ts`. A figure the
  record does not hold reads "Not recorded" or "—", not R 0. Below 1280px the
  rail drops under the work column; on a phone the portfolio moves cover under
  the policy name instead of scrolling.
- **Portal Home is the client's version of that Overview** (2026-12-18;
  replaces the 2026-12-16/18 `Main` card layout described above). Home
  (`portal/home/HomeSummary.tsx`) uses the same parts as the adviser's
  Overview, given `audience="client"`, imported through the
  client-management barrel: `PositionHero` ("Your financial position": net
  worth as what you own against what you owe, with no snapshot trend, since
  `GET /net-worth-snapshots` is admin-only; invested and retirement; premiums
  against income; financial health with its indicators), then "What's next"
  (`AttentionCard`: documents to sign and open requests lead, as links, then
  the overview's own items in the client's words; needs analyses read
  "review", never "FNA"), "Your plan" (`PlanTable`, `planRowsFor(overview,
'client')`: "Reviewed <date>", "Not reviewed yet") and "Your policies"
  (`PortfolioCard`). Beside them, a rail: the adviser, Ask Vasco, the budget
  against the 50/30/20 guide and the latest documents. Money reads "R 960 000"
  across Home. The old Home cards (`PlanCards.tsx`, the money, plan review,
  plan areas and retirement outlook cards) are gone; `WaitingCard.tsx` stays
  for the Documents page.
- **Policies is laid out as Home** (2026-12-19).
  `ProductsServicesDashboardPage.tsx` opens with `PoliciesHero` (premiums a
  month, life cover against the plan's need, retirement savings,
  investments). Below it is one card per area (`PolicyAreaSection`). Where
  the plan measures that area, the card shows its "Against your plan" rows,
  using the same `PlanMeasuredRow` and `planRowsFor(overview, 'client')` as
  Home. Each policy row is a single link, and an open instruction marks it
  "Change in progress". The tabs are gone.

  The rail holds "Your instructions" (`YourRequests`) and the areas not held
  through us. A client with no policies gets no rail and sees those areas as
  full-width tiles. Money on the portal reads "R 960 000" through
  `portal/ui/money.ts` (`rand`). The schedule and report PDFs keep
  `formatCurrencyWhole`.

- **The area pages follow the same layout** (2026-12-19). These are Risk
  management, Medical aid, Retirement planning, Investment management,
  Employee benefits, Tax planning and Estate planning. All seven still render
  through `DynamicServicePageWrapper` and `ServicePageLayout`, which now draw
  in the Home layout.

  - **Header:** a link back to Policies and the area's actions, with the main
    one last.
  - **Hero:** the area's amounts added up across its policies
    (`layout/servicePageView.ts`). Cover and value come first and premium
    last. It shows only when there are at least two amounts.
  - **Against your plan:** the area's rows of the client's plan, in the main
    column, once an analysis has measured them.
  - **Policies:** one card per group of policies, each policy a single row
    that opens its details.
  - **Needs analysis:** "Your needs analysis" sits under the policies.
  - **Rail:** "Your plan" and "Worth a look" (the page's insights, most
    pressing first). "Your plan" shows the area as reviewed, with Home's
    verdict, or as not reviewed yet. Whether the area is reviewed comes from
    the plan, so investments, which have no measured row, still read as
    reviewed once their analysis is published. Tax and employee benefits are
    not one of the plan's areas and are left to the review.

  The ten-column table and the theme colours are gone.

- **Documents follows the same layout** (2026-12-19). The page opens with the
  figures across the client's documents: how many, how many are not opened
  yet, how many wait for a signature, and the latest
  (`portal/documents/DocumentsCards.tsx`). The list, with its filters, sits
  in one card. The filters are unchanged: search, category and date range.
  Beside the list, the rail holds what is waiting to be signed and the
  starred documents. Until there is a document or a signature request,
  neither the figures nor the rail show.
- **Messages follows the same cards** (2026-12-19). The inbox and its
  filters (search, category, date) sit in one "Inbox" card, with the count
  and unread in its header. The reader beside it is a card too, and with no
  message chosen it says how many are unread.
- **Profile's section cards match** (2026-12-19). Each section of
  `pages/profile/sections/` heads its card the way Home does: a sentence-case
  title and a line under it, over a rule. The decorative icon circles are
  gone. The fields are unchanged.
- **My adviser is laid out as Home** (2026-12-19). `MyAdviserPage.tsx`
  shows the adviser's card: photo, title, note, regulation, office, hours,
  languages and what we look at. Beside it, "Reach us" holds the office
  line, email, "Schedule a meeting" and "Message your adviser". The meeting
  and message tabs are gone (`AdviserContentTabs.tsx`,
  `myAdviserPageShared.tsx`). No history was ever recorded behind them, so
  they only ever showed empty states.
- **Sign-in and security reads plainly** (2026-12-19).
  `SecuritySettingsPage.tsx` names its sections "Sign-in activity", "Change
  password", "Sign-in email" and "Two-step sign-in". It heads its cards as
  Profile does. The score ring is now a card, "How well your sign-in is
  protected". It shows the score, whether two-step sign-in is on and when the
  password last changed. While two-step sign-in is off, it leads to turning
  it on. The shared `admin/ActivityLogTable.tsx` heads its card the same way
  in the admin.
- **Ask Vasco is laid out as Home** (2026-12-19). `AIAdvisorPage.tsx` puts
  the conversation in the main column. Beside it, the rail holds three
  cards: "Start with a question" (the six suggested questions, each a
  full-width row), "What Vasco reads" and "Your adviser decides with you".
  On a phone the rail now follows the chat, where before it pushed the chat
  below three cards.

## The pre-launch security pass: what it closed

Not from the June audit — found by re-reading the app against a
launch-readiness checklist, and fixed in the same change:

- **Any signed-in client could read another person's envelopes and signing
  tokens** (closed 2026-12-16, portal Home slice). `GET
/esign/clients/:clientId/envelopes` looked envelopes up by the `email`
  query whoever asked, and returned every signer whole: `access_token`,
  `access_code`, `otp_hash`. A client could pass their own id with someone
  else's address and sign as them. A client is now looked up by their own
  account address only, and no signer secret leaves the server except the
  caller's own signing token (`esign-client-envelope-view.ts`,
  `esign-client-envelopes.test.ts`).

- **A password change did not end other sessions.** Neither
  `updateUser({ password })` nor `admin.updateUserById` revokes an issued
  token, so the rotation a compromised user performs left the attacker's
  session alive. Now two-part: GoTrue revocation where a token is available,
  plus a `sessionsValidFrom` watermark on `security:{userId}` that
  `enforceAccountSecurity` enforces on every authenticated route — which is
  the only mechanism that covers an ADMIN resetting someone else's password.
  See `session-revocation.ts`.

  The watermark is the moment of the CHANGE, with no exception for the caller's
  own token. Drawing it at the caller's `iat` instead — to keep them signed in —
  admits every token minted after it, including one an attacker obtained more
  recently than the victim, which is the session a password change exists to
  evict. The caller stays signed in because the client refreshes immediately;
  if that fails they log in again with the password they just set.

- **Admin password resets emailed the new password in plaintext.** Replaced
  with a single-use GoTrue recovery link; the administrator never learns the
  credential either.
- **Authenticated AI routes had no usage cap.** Only per-call `max_tokens`,
  which bounds one answer and not the number of them. `ai-usage-limit.ts` adds
  per-user burst + daily and per-IP daily caps. Public Vasco keeps its own
  (tighter) guardrails.

  The guards sit on the ENDPOINTS that call a provider, after each route's own
  auth, reading the `userId` that auth verified. Two earlier shapes were wrong
  and are worth not repeating: metering whole prefixes charged a model-priced
  quota for ordinary CRUD and took that CRUD down whenever the counter service
  was unavailable; and metering before the route's auth left no verified
  principal, so the guard read an unverified `sub` claim — which let anyone who
  knew a user's UUID spend that user's daily allowance on requests that fail
  downstream and never refund it.

  The inventory of what is metered is NOT a comment. `ai-usage-limit-coverage.test.ts`
  recomputes it from the import graph and fails when a provider-calling router
  has no guard. It found two on its first run: the policy-extraction endpoints,
  and KB writes in `ai-management-routes.ts`, which re-embed through
  `vasco-rag-service.ts`.

- **Signup confirmed whether an address had an account** (409 `EMAIL_EXISTS`).
  For an advisory firm the client list is itself confidential. Duplicate
  signups now answer exactly like new ones and notify the real owner by email.
  "Exactly" is load-bearing and took two attempts: the first version returned
  both as 200 but with different bodies — `user` and `application` present on
  one, absent on the other — so the oracle survived in the response shape. The
  success path no longer returns them either, and the application number is
  shown in the portal after verification instead.

  That notice email needed two guards of its own, both found in review: the
  live signup handler now applies the atomic per-IP and per-email limit
  (previously only the skippable `/signup-validate` pre-flight did, so an
  unlimited caller could email-bomb a known client and churn their recovery
  links), and `firstName` is HTML-escaped before it reaches the template — it
  comes from an unauthenticated payload and the message is delivered to
  somebody else.

- **`POST /auth/password-change` was unauthenticated** and took the account
  from the request body — a way to write into a stranger's security log.
  Now `requirePrimaryAuth`, identity from the token, body ignored.
- **`NW_ALLOWED_ORIGINS=" , ,"` denied every origin, silently.** A typo could
  take the site down and look like a deliberate lock-down. It now takes the
  same path as unset (reflect + log loudly at ERROR). `isTrustedRedirectOrigin`
  is deliberately unchanged: it fails closed, where "trust nothing" is already
  the right answer for that input.
- **Three places minted a recovery link from a caller-supplied origin.** Found
  by merging #311, which added `isTrustedRedirectOrigin` for the signup
  confirmation link — the same reasoning applies to any link that sets a
  password. The worst was `POST /auth/password-reset`, which validated
  `redirectTo` against the request's own `Origin` header: an attacker supplies
  both, so the check always passed and the recovery link could be mailed to a
  host they control. All three now resolve through the allow-list.

## The Issue Manager, as built in December 2026

**Error monitoring is in-house.** The admin Issues module is the app's
"Sentry": the browser reporter (`utils/quality/runtimeIssueReporter.ts`)
captures crashes, handled errors (`logger.error` and any `Error` given to
`console.error`), gateway 5xx and network failures, with breadcrumbs, and
reports signed-out errors through a rate-limited public route; the root
observer in `create-app.ts` records every 5xx the function answers with,
thrown or hand-built. Labels come from `shared/quality/issueLabels.ts`.
Reports that cannot lead to a fix are named in
`shared/quality/runtimeNoise.ts` (stale chunks, scripts an in-app browser
injects, network failures nobody confirmed) and are refused by the reporter
and by both ingest routes. A network failure is filed only when the tab was
visible and staying for the whole request and the backend answers a probe;
an attempt the API client will retry is never filed. A to-do the Issue
Manager makes is open only while an unresolved issue links to it: resolving
the issue, or the finding leaving the feed, archives it, and a recurrence
reopens the same one (`quality-issues-automation.ts`).

Since 2026-12-06 (A17 closed):

- **One row per issue.** Signed-in reports live under
  `quality_issues:runtime_client_user:<fingerprint>` and server errors under
  `quality_issues:runtime_server_issue:<fingerprint>`, as the public and CSP
  rows already did. The old shared arrays (`quality_issues:runtime_client`,
  `quality_issues:runtime_server`) are still read, so an issue that has not
  recurred since the move is not lost, and its count is carried over the
  first time it does.
- **Every occurrence is a row** in `public.quality_issue_events` (migration
  `20261206120846`): message, stack, release, page, browser family, the
  signed-in user's id (never an email, never the raw user agent),
  breadcrumbs and the server request ids involved. Written through
  `record_quality_issue_event`, which stops at 120 events an hour per issue
  so a loop cannot fill the table; the issue's own counter keeps counting.
  A pg_cron job (`quality-issue-events-retention`, 02:17 UTC) deletes events
  older than 90 days. `quality-issue-events.ts` is the only writer.
- **Reports name their release.** The browser sends the commit it was built
  from (`VITE_NW_BUILD_ID`), and each issue keeps its sightings per release.
  `quality-issues-releases.ts` keeps a register of releases, each filed
  at the time its commit was made (the build and the CI feed both read it
  from git), so releases are ordered as the commits are and a late report
  from an old build cannot look like the newest. A release enters the
  register only when a source that can be trusted names it: the CI feed on
  `main`, or a signed-in report. A signed-out report is counted against the
  release it names but cannot register one.
- **A resolved issue reopens only when the release with the fix, or a later
  one, hits it.** A tab left open on an older build no longer reopens it. An
  issue resolved before the register existed, or one with no release on it
  (server errors, CI findings), keeps the old rule: seen after it was
  resolved. Resolving through the route stores the release; a resolution
  written straight to the workflow row is given the newest release
  registered by then, worked out on read and never written back.
  `resolvedInNextRelease` on a workflow update holds the issue closed until
  a release is registered after it.
- **Browser and server reports are linked by request id.** The browser
  keeps the `x-request-id` of each 5xx from the last 30 seconds and sends
  them with its next report; the server event carries its own id.
- **Stacks are readable.** A Vercel build writes a source map beside every
  chunk (`/assets/<chunk>.js.map`): positions and file names only, no source
  text, and no pointer from the chunk, so a browser never asks for one. When
  a report arrives, `quality-issue-sourcemaps.ts` fetches the maps for the
  chunks in its stack, turns each frame into a source file and line, and
  stores the frames and the culprit (the top frame in our own code) on the
  event (migration `20261206180604`). A server stack already names its files and is stored the same way.
  A report from a build Vercel no longer serves keeps its raw stack.
- **Source maps are private, and nothing holds a secret for it.**
  `middleware.ts` answers 404 for every `.map` on the site unless the request
  carries a grant, and asks the Edge Function whether the grant is real
  (`POST /quality-issues/sourcemap-grant/verify`). A grant is an HMAC over
  one map path and a one-minute expiry, signed with a key derived from the
  service-role key that never leaves the function. No grant, an unknown
  grant, a function that is down: all 404. **A `dist/` served by anything
  other than Vercel has no such gate**, so only a Vercel build writes maps
  (`VERCEL=1`; `NW_SOURCEMAPS=true` forces them on, `false` off). The server
  only ever requests `https://<SITE_URL host>/assets/<name>.js.map`, whatever
  a report's stack says.

- **The Issues screen shows how often and to whom.** The list has a 14-day
  bar per issue and the line of code its newest event points at. An issue's
  page has the totals, a chart of events over 24 hours, 14 days or 90 days,
  and the events broken down by browser, system, device, release and page.
  The counting is done in the database (`quality_issue_overview`,
  `quality_issue_insights`, migration `20261206183626`), read through
  `quality-issue-insights.ts` and served by `GET /quality-issues/overview`
  and `/insights` (admins only). Each is a request of its own, so a slow
  count never holds the list or the issue. Days are days in
  Africa/Johannesburg, and a count covers the same window as its chart
  (migration `20261206191102`): "14 days" is today and the 13 before it,
  "24 hours" this hour and the 23 before it. Only errors caught while the
  app runs have events; a CI finding shows none of this. Resolving such an
  issue offers "The fix ships with the next release", which keeps it closed
  until a newer build is registered.
- **An issue's page lists its events.** Each occurrence, newest first and
  twenty at a time: what it said (the event's own message, with the ids
  and numbers that grouping takes out of the issue's), when it happened,
  on which browser, system and device, on which page (or which request and
  status, for a server error), and in which release. The stack shows our own code first, each line linked to
  the file on GitHub as it was in that release; library frames and the raw
  stack are a click away, and the trail of actions before the error and the
  React component stack show when the report carried them. Read by
  `listIssueEvents` in `quality-issue-insights.ts` and served by
  `GET /quality-issues/events` (admins only), paged by a cursor over the
  event's time and id, so a page never repeats or skips an event while new
  ones arrive. Under an event, "Same server request" lists the events of
  other issues that carry one of its request ids (the browser error and the
  server error behind it, either way round), up to five, each opening its
  issue. That lookup failing costs the links, never the events.
- **An issue can be ignored, with a rule for when it comes back.** Ignored
  is a fourth status beside open, acknowledged and resolved, with its own
  view. An ignored issue leaves the unresolved and unassigned views and the
  sidebar count, has no response target and raises no alert. It comes back
  as open by itself when it is seen after 7 or 30 days have passed, or once
  it has happened 10 or 100 more times; "never" keeps it ignored. The rule
  (`ignoreUntilAt`, `ignoreUntilOccurrences`) is stored on the workflow row
  and worked out on read, like a resolved issue reopening; nothing is
  written back. The server accepts a date up to 366 days ahead. Ignoring
  does not touch a to-do raised from the issue, and its events are still
  recorded.
- **Reports can be filtered out before they are stored.** The Filters page
  of the Issues screen holds up to 25 rules. A rule is a piece of text and
  where to look for it: the error message, the page (path and query) or the
  browser's user-agent, matched anywhere and whatever the case. A browser
  report that matches one is dropped before it becomes an issue or an
  event, and the rule counts what it dropped and when it last did. Server
  errors and CI findings are never filtered. Rules live in
  `quality_issue_filters` (migration `20261206200112`), read and written by
  `quality-issue-filters.ts` through `GET`, `POST` and
  `DELETE /quality-issues/filters` (admins only). The function keeps the
  rules in memory for a minute, so a new rule takes up to a minute to
  apply everywhere. If the rules cannot be read, the ones last read stand
  for another minute, and with none to hand the report is kept: a filter
  that fails must not lose errors. The cap of 25 is checked before a
  rule is added, not with it, so two admins adding at once can leave 26;
  every rule that exists is read, applied and shown, and the cap only
  decides whether another can be added.
- **The list's search reaches the events.** The search box on the Issues
  list still matches what an issue says about itself, at once and in the
  browser. Once typing pauses it also asks the server which issues have an
  event that contains every word: in the message, the line of code, the
  release, the page, the request (method, path, status), the browser,
  system and device, a user id, a request id or the stack. The stack is
  searched both as the runtime printed it and as the page shows it, so a
  source file, a `file:line` or a function from any readable frame finds
  the event, not only the first line of our own code. Those issues join
  the list with "3 events match your search". Words under three characters
  are left out and five words are used at most. One search names at most
  200 issues, the ones with the newest matching events; when more match,
  the list says the search was cut short, and an empty view says an older
  issue there may still match instead of saying nothing does. The matching
  is done in the database (`search_quality_issue_events`, migrations
  `20261206201718` and `20261206230552`) as plain text, so nothing typed
  is read as a pattern; it reads the whole events table, which the 90-day
  retention and the hourly cap keep small. Served by
  `POST /quality-issues/events/search` (admins only); the search travels
  in the body because it can be a user id. If the search fails the list
  says so and keeps the issues whose own text matches.
- **Two issues that are the same fault can be merged.** An issue is one
  fingerprint, and a fingerprint is built from the error's wording, so the
  same fault worded two ways (Chrome and Safari do this) is filed twice.
  On an issue's page, "Merge into another issue" folds it into another:
  the list shows one row with the counts added up, the page shows the
  events of both, and the issue merged into keeps its own status, owner
  and notes. The to-do of the issue that was merged is archived. Each
  merged issue is listed on the page with "Unmerge", which puts it back as
  it was with everything reported since. Only errors caught while the app
  runs can be merged; a CI finding is rebuilt on every run. A merge is a
  pointer in `quality_issue_merges` (migration `20261206204452`) and
  nothing is rewritten: the list is folded when it is read
  (`shared/quality/issueMerges.ts`), and the three database functions that
  count events count a merged issue under the one it was merged into (the
  search does so from migration `20261206231043`, which joins this with
  the readable-frame search above). A merged issue is always shown under
  the fingerprint it was merged into, which is where the database counts
  its events: if the issue merged into has left the stored list (the
  stores keep the most recent issues), the group is still one row under
  that fingerprint, with its status and owner, saying what the most
  recently seen merged issue says. Pointers never chain, and one issue
  holds 25 merged issues at most. Both rules are kept by the database
  function `merge_quality_issue` (migration `20261207004350`), which takes
  a lock, reads the pointers and writes the merge in one transaction. The
  Edge Function does not read the table and then write it: two admins
  merging at the same moment did that from the same stale read and left a
  pointer to a pointer. If the table cannot be read the list
  still loads, unmerged. Served by
  `POST /quality-issues/merges` and `POST /quality-issues/merges/remove`
  (admins only).

- **The page suggests what to merge.** Under "Possibly the same fault" an
  issue's page names up to three other issues whose newest event points at
  the same file and function of our code (the line number is left out:
  two browsers can land a line apart in one statement), each with "Merge
  into this", which still asks before anything is merged. It reads the
  activity the list already loaded, so an issue with no recent event, or
  one whose stack could not be made readable, gets no suggestion. Nor is
  an issue suggested that has no room for this one and what is merged
  into it: the picker and the suggestions use one rule, the same 25 the
  database enforces. (`issues/issueMerging.ts`.)

## E-sign, legal PDFs and admin loading, October to December 2026

**E-sign: how it is held together (November 2026 refinement).** Sending,
signing and the signed PDF work end to end and are pinned by
`esign-round-trip.e2e.test.ts`, which drives the wizard's and the signer
client's real request bodies through the real routes, checks what the next
signer is shown, and reads the burned PDF back (see `INCIDENTS.md`,
2026-11-17). The field editor waits for a successful save before sending
and offers a discard choice on a failed save when leaving. It serialises
writes so that a slow earlier save cannot replace a later edit. On the
signing screen the signer is taken through the required fields in reading
order (`useFieldSteps`, run by both designs through `useSigningWorkflow`):
the main button reads Start, then Next field, then Finish; each step opens
its field (in place, or its dialog), and saving a required field moves on
by itself. On a phone the Navigator design asks each text and date field
in a bottom sheet (`ESignFieldSheet`) instead of in the field's own small
box, with Back and Next ("Skip for now" while a required one is empty).
`e2e/isolated/signing-steps.pw.ts` pins both on a desktop and a phone. One
field is open at a time, and its editor is drawn at the
field's own size in the type `fieldText.ts` gives it, so on a dense form the
row being typed in stays where it is. Which text fields are typed in place,
and the format checks, are in `esign-signer/fieldTextRules.ts`. Each page is one box at the PDF
page's size times the zoom (`usePageZoom`), with its drawing filling it and
its fields as percentages of it; a page wider than the screen scrolls
sideways. Until December 2026 the box was capped at the screen's width
while the drawing kept its zoomed size, so zooming in on a phone moved the
fields off their lines; `e2e/isolated/signing-zoom.pw.ts` pins it. Two rules
live in shared code; change them there, not in a renderer or route:

- `shared/esign/fieldText.ts` — how a value sits in its box, on the signing
  screen and in the PDF.
- `shared/esign/fieldReferences.ts` — re-pointing conditional rules and
  formulas when fields get new ids (at send, and when a template is
  applied; templates keep each field's saved id as `key` for this).

Decided, not open: **"Require OTP" is the sender's choice per recipient**
(owner, 2026-11-17). Until October every recipient was asked for a code
whatever the box said; the box is now honoured. Later signers see earlier
signers' completed entries (read-only). The page manager edits
single-document envelopes only and is disabled on multi-document ones.

**Legal PDFs use the Navigator layout (2026-11-23); the download is still
an image of each page.** The owner approved a redesign from a mock-up of
the Privacy Notice: a dark ink cover with the logo for dark backgrounds, the
document page's fact cards and contents card, then the text in
`.nwld-prose`'s own rules at print scale, with the site's own font files.
It is `LegalPdfNavigatorLayout` (rules and pagination in
`legalPdfNavigatorModel.ts`, styles in `legalPdfNavigatorStyles.ts`), the
default in `legalPdfRendererConfig.ts`. paged.js stays for one release as a
rollback (`?legalPdfRenderer=paged`); remove it, `legalPdfQa.ts` and
`LegalPdfQaPage` once nobody needs it. Pagination never splits a
paragraph, breaks lists only between items, never ends a page on a
heading, and checks every page after layout, because the paged.js preview
measured before the fonts loaded and clipped last lines. The download still
goes through html2canvas: `exportPdfFromPreview` now loads each page's
fonts in html2canvas's clone and sets the body to a normal line height
while it captures (html2canvas measured baselines in a scratch element that
inherited the body's 1.5, which drew large text one line low). Next step,
per the redesign proposal: generate a text PDF once at publish and store it
with the version. Open: the owner said the postal code is **0178**;
`companyFacts.ts` records 0157 as owner-confirmed in October. The PDF footer
leaves the postal code off until that is settled site-wide.

**Estate Planning reads purchase prices from Assets & liabilities.**
Advisers can record the purchase price on a property, investment or
business interest. Reopen the analysis to load the change. The report
flags eligible assets that still have neither a purchase price nor a
recorded gain (see `assetsWithUnknownGain`).

**Admin screens wait ~2 s per Edge Function call, and the size of the
function is most of it.** Measured 2026-10-11
([`edge-function-latency.md`](../runbooks/edge-function-latency.md), corrected
section at the top): almost every request starts a fresh worker, and a
fresh worker of `make-server-91ed8379` costs ~1.4 s before any code runs
against ~0.25 s for a one-file function in the same project. Landed so far
(Phase 1, frontend): the admin frame no longer downloads every module up
front (1,094 → 435 KB gzip on first load; `admin-shell-static-graph.test.ts`
guards it), staff sessions keep a per-user query cache in IndexedDB that is
shown at once and always refetched on use (`utils/query/persistedQueryCache.ts`;
wiped on sign-out and on every deploy; the refetch is forced even for
queries marked `refetchOnMount: false`, permissions among them, which until
2026-10-12 kept showing the restored copy for the whole session), the sidebar badge counts fetch in
parallel and share the dashboard's `/admin/stats`, and two duplicate list
fetches are gone. A client's policies and the policy schemas are now one
shared query each (`shared/api/clientPolicies.ts`): the Overview tab and all
seven Policies-tab sections read them (seven policy requests and up to
thirteen schema requests per client become one of each), policies refetch on
every open (a fetch under 5 s old is reused, so one screen does not fetch
twice), and every write that changes them — the policy
form, delete/archive/reinstate, applying extracted document values, the
provider-spreadsheet publish and the portfolio-table apply — invalidates
them. The six background job pollers no longer run in the admin tab (see
"No scheduled work runs in the admin browser tab"), which takes their
start-up calls off every admin page load. Next: the remaining effect-based
loaders, then a lean function for the hot admin reads (largest single
lever), then fewer calls per screen.

**A client profile never opens on old data (owner's rule, 2026-10-12).**
Opening one resets every cached query whose key names the client (the
in-memory copy and anything the IndexedDB cache restored) and fetches the
client's record fresh from `GET /profile/client-record/:userId`, the same
entry `/all-users` returns for one user. The drawer shows "Opening client
profile" until that record arrives (one round trip; the Overview's profile,
policies, policy schemas and FNA-status reads start together), and shows an
error or "Client not available" rather than ever falling back to the
client-list row or a cached copy. Before this, the header, status, ID number
and email came from a list row up to five minutes old, and the profile was
read from a five-minute cache with no refresh at all. Pinned by
`ClientDrawer.freshOnOpen.test.tsx` (fails on the old drawer) and
`useFreshClientOnOpen.test.tsx`. A new drawer query must keep the client id
in its key, or the reset cannot find it.

## The roadmap's finished sections, as they stood in December 2026

Section numbers are the roadmap's own. An item described here as open was open on the day it
was written; [`ROADMAP.md`](../ROADMAP.md) says what is left today.

### 1. Where we actually are (verified 2026-08-22, HEAD `255f708`)

#### 1.1 What is already done — do not redo, do not regress

The heavy lifting of the last two months is real and enforced in CI
(`.github/workflows/quality-check.yml`):

- **Fifteen enforced ratchets/floors are live** — the baseline files listed in
  §1.2 (lint warnings, Deno type errors, depcruise boundaries, npm audit,
  route-auth coverage, route validation, auth implementations,
  auth-without-authz discards, anon-key bearers, raw fetches, kv-direct
  imports, contract coverage), the six-metric bundle-size budget, and the two
  per-layer coverage floors. None of these debts can silently grow.
- **The auth keystone's server side landed** (P1.2/P1.4/P1.5): no
  anon-key-as-admin branch, object-level authorization on the FNA and e-sign
  families via one shared `client-access` policy, suspension enforced on both
  auth gateways, `/documents` guarded, `/tasks-digest` on `resolveTrustedRole`.
- **Backend spine seeded** (Stage B): global `onError` across all 77 lazy
  mounts, request-id in every log line via AsyncLocalStorage,
  `validateBody`/`validateOptionalBody`, a typed `repositories/` base with
  bounded reads, `src/shared/contracts` with its first real adopter.
- **Structural wins**: `integrations.ts` split into seven route modules,
  Deno check burned to 0, `quality/baselines/eslint-warning-baseline` 55, eager entry −24%
  (A16), `react-toastify` deleted and banned (A12).

Anything in the "do not regress" list of the remediation plan §3 stays binding:
strict types, the API client, lazy-router, code splitting,
`resolveTrustedRole`, all-DB-through-the-edge-function.

### 3. WS0 — Close the security remainder first (days)

Refactoring on top of open exposures is polishing a house with the door
unlocked. Every item here is small, local, and already fully specified in the
remediation plan; this is the punch list with current state folded in.

> **Status 2026-08-23 — WS0 worked; 0.1–0.5, 0.8 and 0.9 are DONE, 0.6 and 0.7
> are partial.** What was completed, and the three places reality differed from
> the estimate above:
>
> - **0.1 (S10) done.** Bigger than "apply escapeHtml": `quote-request-routes`
>   has 140+ interpolation sites across seven verticals, so hand-escaping would
>   have left the next missed one as the hole. It builds its HTML from an
>   escaped view of the payload (`escapeHtmlDeep`) instead.
> - **0.2 (S11) done**, one shared limiter replacing three inline copies. Fail
>   posture is **open**, not closed as this table speculated — reasoning in
>   `public-form-rate-limit.ts`, pinned by a test. The non-atomic
>   read-modify-write is the outstanding half.
> - **0.3 (S9), 0.4 (S8), 0.8 (A17), 0.9 (A19) done** as specified. A19 was
>   five schemas, not six: `SignerSchema` and `EsignFieldSchema` back live
>   schemas and were kept.
> - **0.5 (S4) partial.** The reader is locked down (super-admin + a secret
>   denylist that refuses `esign_config:*` to everyone + audit logging). The KV
>   cert fallback is deliberately NOT deleted — the operator must confirm the
>   env secrets first, and `NW_ESIGN_REQUIRE_ENV_CERT=true` now closes the path
>   without a deploy. **Operator step still outstanding.**
> - **0.6 (A10) partial.** Not 12 call sites but ~30, across two separate
>   constants (edge _and_ SPA, and the SPA has no allowlist at all). The
>   authorization sites are migrated, including the recovery-route lockout the
>   audit named. Deliberately excluded: the login rate-limit exemption, which
>   stays keyed on the single owner identity because widening a brute-force
>   bypass is the wrong direction. **Still open:** the SPA has no
>   `isSuperAdminEmail` equivalent, ~8 display-only sites remain, and the const
>   is not deleted. Its own docblock legitimises it as _owner identity_; only
>   _authorization_ use is deprecated.
> - **0.7 (D2) partial — but now verified rather than assumed.** Checked
>   read-only against production: the drift is worse and different than
>   recorded. `20260611000001_fna_intake_rls_draft_only.sql` is **also**
>   unapplied (an H-12 RLS tightening — possibly a live security gap), applied
>   version stamps do not match repo filenames, and **seven** tables exist with
>   no migration file, not one. Findings are written up in
>   `supabase/migrations/README.md` and the unapplied e-sign migration now
>   carries a do-not-push banner. No migration files were generated:
>   reconstructing DDL from introspection would produce files that look
>   authoritative while omitting indexes, policies and constraints — the same
>   failure one level deeper. Closing it needs `supabase db pull` by someone
>   holding the credentials.

| #   | Item                                                                                                                                                                                             | Effort | Acceptance gate                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ----------------------------------------------------------------------------------------------------------------------- |
| 0.1 | **S10** — apply the existing `escapeHtml` to every interpolated field in the three lead-gen email builders                                                                                       | S      | Test injects `<script>` into each form; rendered email escapes it                                                       |
| 0.2 | **S11** — add IP dimension to the public-form limiters (mirror the login limiter); decide and document the fail posture per limiter (public forms may fail closed)                               | S/M    | Limiter test covers IP keying; posture documented in code                                                               |
| 0.3 | **S9** — sanitize `MarkdownPreview` (DOMPurify, as `AIWritingPanel` now does) and kill the `javascript:` URI rule                                                                                | S      | Tests: `javascript:` and `<img onerror>` neutralized                                                                    |
| 0.4 | **S8** — `history.replaceState` after token read; `beforeSend` scrubber for Vercel Analytics + GA `page_location` redaction for `token` and UUIDs                                                | M      | No analytics payload contains `token=`; unit test on the scrubber                                                       |
| 0.5 | **S4** — make the env var the only signing-key source: delete the KV fallback and cached row, gate `GET /kv-store/:key` behind `requireSuperAdmin` with an `esign_config:*` denylist + audit log | M      | Key unreadable via any KV route; denylist asserted by test. **Operator step first:** set both env secrets in production |
| 0.6 | **A10** — replace the 12 `SUPER_ADMIN_EMAIL` call sites with `isSuperAdminEmail()`; delete the const                                                                                             | S      | Recovery admin passes the recovery route; `grep` shows 0 references                                                     |
| 0.7 | **D2** — commit migration files asserting what production actually has (`kv_store_91ed8379` + RLS state); apply-or-delete `esign_core_tables.sql` so the folder tells the truth                  | S/M    | `supabase/migrations/` matches applied state; decision recorded in the ledger                                           |
| 0.8 | **A17** — take the runtime-issue recorder off the request path (background task hook), coalesce same-isolate writers behind a promise chain                                                      | S/M    | A thrown 500 responds without awaiting two KV round-trips; test pins it                                                 |
| 0.9 | **A19** — correct-or-delete the six drifted e-sign schemas in `esign-validation.ts` (currently a loaded trap behind a warning comment)                                                           | S      | No unused schema left that contradicts its handler's wire format                                                        |

WS0 exit: Section 1.3 above is empty except P1.1/P1.3 (owned by WS4).
A18 was owned by WS2's entry-point refactor and closed on 2026-08-24 (§5.4).

### 4. WS1 — Frontend organisation & readability

The SPA's problem is not structure-in-the-large (the admin module convention is
good and 27/28 modules follow it); it is **enforcement gaps and a long tail of
god files**. Work the ratchets down; never mass-rename.

#### 4.1 Boundary violations (F1) — DONE

> **Completed.** `quality/baselines/depcruise-baseline` is at **0** and the three
> rules in `quality/dependency-cruiser.cjs` are at `severity: 'error'`, so a
> deliberate internal import now fails CI rather than adding to a backlog.
> `npm run depcruise` cruises ~3,090 modules clean. The gate this section set for
> itself — "baseline reaches 0; rules at `error`; a deliberate internal import
> fails CI" — is met. Kept for the record of how it was done.

- **What it was:** 109 cross-feature-internals + 100 outsider-admin-internals
  imports, all visible via `npm run depcruise`.
- **How:** for each violation either (a) import via the module's `index`
  barrel, (b) promote genuinely shared code to `src/shared`, or (c) add the
  missing barrel export. The two named leaks that defeated code-splitting were
  `HomeDashboardPage` → admin `ClientOverviewTab` and `AdminDashboardPage` → 19
  module-internal skeletons.
- **Slices:** ~10–20 violations per PR, lowering the baseline each time.

#### 4.5 Consolidate the app shell into `src/app/` (Stage A leftover) — **DONE 2026-10-08**

`src/app/` now holds `App.tsx`, `AppRoutes.tsx`, `AppProviders.tsx` and
`router/createAppRouter.tsx`; `main.tsx` stays at `src/`. `AdminDataPrefetch`
stays in `components/providers/` because admin modules and the API client use
it, so it is not shell code. A pure move: imports rewritten, no behaviour
change, build and tests green.

#### 4.7 Dead weight and readability batch (A13, A15) — **DONE (verified 2026-10-08)**

Every item here was found already done when re-checked against `main`:

- Quill CSS is no longer in `src/index.css`, which is now a single `@import`
  of `styles/globals.css`; `quill.snow.css` is imported by the four editor
  components that use it.
- `src/imports/` and `src/public/` no longer exist.
- `react-dnd` is gone from `package.json` and has no importer;
  `@hello-pangea/dnd` is the one DnD library.
- `ImageWithFallback` turned out to be a real component with 21 importers,
  not dead code. It moved from `components/figma/` to `components/shared/`
  (#422) instead of being deleted.

### 5. WS2 — Backend organisation & readability

The edge function's target layering is `transport → service → repository →
store` (enhancement plan §3). The layer exists; the migration doesn't. Three
moves matter:

#### 5.4 Make the entry point testable (A18) — **DONE 2026-08-24**

Extract `createApp()` from `index.tsx` so `Deno.serve(createApp().fetch)` is
the only module-scope side effect. This puts the root `onError`, the health
probes, and mount-failure behaviour under test, and is the natural first PR of
the Stage E split (both need the app factored out of the serve call).

- **Effort:** S/M. **Gate:** root error handler has direct tests; boot
  behaviour asserted (a failed mount is no longer silently swallowed).

> **Landed** as `src/supabase/functions/server/create-app.ts` (`createApp()`,
> with an injectable `mounts` list so a test — or a Stage E sibling function —
> can compose a different subset). `index.tsx` is now the console override plus
> `Deno.serve(createApp().fetch)`, 201 lines lighter, and a structural test
> fails if middleware, routes or mounts reappear there.
>
> Three findings from doing it, all of which changed the shipped code:
>
> - **The gate's second half was the real work.** A mount registrar that threw
>   logged to stderr and continued, so a deploy could lose a third of its routes
>   while `/health` and `/health/ready` both answered 200 — and
>   `post-deploy-smoke.mjs` would have called that deploy green. Failures are
>   now recorded per app and `/health/ready` answers 503 `checks.mounts: 'fail'`
>   with the failing registrar **names** (never the caught message — that probe
>   is unauthenticated). No new probe was needed: §8.1's smoke already asserts
>   `status: 'ready'`, so a partial boot now fails the deploy job. Continuing
>   past a bad registrar is still right; being quiet about it was not.
> - **A comment in the moved code was wrong, and a test proved it.** It claimed
>   the request-id middleware's post-`await next()` stamp "never runs when the
>   handler throws", justifying a second stamp inside `onError`. Against the
>   installed Hono it does run — the error is handled at that dispatch level and
>   `next()` resolves. The `onError` stamp is still load-bearing, but for the
>   other case: a throw in the middleware chain _before_ that line
>   (`runWithRequestContext` failing). The comment now says that, and the test
>   pins the case it is actually true of. Deleting the stamp fails CI.
> - **The health paths stay literal strings** rather than interpolating the new
>   `SERVER_PREFIX` const: the F3 route-auth scanner only matches literal paths,
>   and these three routes are its true-positive anchors — interpolating them
>   would have silently dropped them from the scan and quietly hollowed out the
>   123-route floor. Noted in both files.
> - **A CORS quirk was pinned rather than fixed.** Rewriting the allow-list
>   parse tidily turned `NW_ALLOWED_ORIGINS=" , ,"` from deny-everything into
>   permissive reflection. That is a security control loosened as a side effect
>   of a refactor, so it was reverted to the verbatim original: separators-only
>   still denies every origin (silently), empty-string still falls through to
>   permissive. Both branches now have tests. Deciding the case properly —
>   probably failing the boot on a misconfigured allow-list — is its own change.
>
> 28 tests; backend coverage floors raised 15.0/10.6/14.8/15.4 →
> 17.3/12.5/16.8/17.7.

#### 5.5 Review the route-auth list (F3) — **DONE 2026-08-24**

`quality/baselines/route-auth-baseline` = 123 is a **review list**, not a vulnerability count.
Classify every entry once: public-by-design (annotate in the test's expected
set), guarded-but-invisible (improve the detector), or genuinely unguarded
(fix). The number then becomes meaningful and the annotated list becomes the
public-API inventory the P1.3 split needs.

- **Effort:** M. **Gate:** every one of the 123 carries a classification;
  unguarded count is 0.

> **Landed.** All 123 classified in
> `src/supabase/functions/server/__tests__/route-auth-classification.ts`, each
> with a reason, grouped by the 14 distinct mechanisms in play. The split:
> **85 public by design**, **35 guarded by something the detector cannot see**,
> and **exactly 3 real gaps** — the read routes in
> `integrations-schema-routes.ts`, which served integration field schemas and
> custom key definitions to unauthenticated callers while `POST /schemas` beside
> them required admin. Fixed with `requireAuth` (not `requireAdmin`: it closes
> the anonymous exposure without risking a role-based break for non-admin staff
> who legitimately render policy forms). Baseline 123 → 120.
>
> Three findings worth carrying forward:
>
> - **The contract suite was pinning the vulnerability.**
>   `integrations-routes.contract.test.ts` asserted those reads answer 200
>   _without_ an Authorization header. That is how the gap survived review: it
>   had tests, and the tests agreed with it. Updated, plus explicit 401 cases.
> - **Widening `AUTH_MARKERS` was tried and rejected.** Adding the real guards
>   the detector is missing (`requirePrimaryAuth`, `requireRole`,
>   `assertClientAccess`, …) moved 123 → 113 — and would have masked all three
>   genuine gaps, because those files import guards they do not apply to every
>   route. The detector stays narrow and over-reports; the registry carries the
>   judgement. A number that shrinks without anyone reading the routes is worse
>   than the number it replaced.
> - **Two "gaps" were public on purpose and nearly broken.**
>   `requests-routes.ts GET /:id` is fetched by the public
>   `RequestCompletionPage` from an emailed link, and the vasco session routes
>   are capability URLs keyed on `crypto.randomUUID()`. Adding a guard to either
>   would have broken a live client-facing flow. Both are now recorded as
>   capability-URL public surface, with that reasoning attached.
>
> The registry doubles as the **public-surface inventory** §7.2/§7.3 needs: the
> `verify_jwt` flip must be driven from `PUBLIC_BY_DESIGN_ROUTES`, not a
> hand-written list.

### 7. WS4 — Platform, deployability & the last of the keystone

1. **P1.1 burn-down (78 → 0).** Classify each anon-key bearer call site:
   genuinely public endpoint → send no bearer; authenticated endpoint →
   migrate to the shared client (those calls are currently broken the way S13
   was — expect to find more dead features). The §4.2 wizard work and §4.4
   convergence remove a large fraction for free.
   _Gate:_ `quality/baselines/anon-key-bearer-baseline` → 0, then ban the pattern outright.
2. **Stage E, slice 1 — the `public` function.** Move health plus **every
   route that must work without a user session** into an unauthenticated
   sibling function. The current `PUBLIC_ROUTERS` allowlist
   (`router-auth-guard.test.ts`) is the verified starting inventory —
   `auth-signup.ts` (**account creation: the SPA posts to
   `/auth-signup/signup` before any JWT exists — leaving it behind the flip
   breaks signup outright**), the three lead-gen forms
   (quote/contact/consultation), the RSS proxy, and the static FNA directory
   — plus the token- and secret-authenticated routes that carry no user JWT
   (`sign-by-token` signer access, the openclaw webhook, the portal-worker
   secret routes need the same review). The §5.5 route classification is the
   authoritative, complete inventory; do not flip on this named list alone.
3. **P1.3 — flip `verify_jwt = true`** on the main function once slice 1
   serves the public surface. This structurally closes the "auth by
   convention" posture (S3) — the gateway rejects tokenless requests before
   Hono runs.

   > **RE-ASSESSED 2026-08-24 — this item is worth materially less than it
   > looks, and the roadmap overstated it.** `verify_jwt = true` makes the
   > gateway verify that the request carries a _validly signed_ Supabase JWT.
   > The SPA ships `publicAnonKey` (`src/utils/supabase/info`), which **is** a
   > validly signed JWT with `role: anon` — the post-deploy smoke already
   > exercises exactly this, sending the anon key as a bearer and asserting the
   > app (not the gateway) rejects it. So after the flip, any attacker who reads
   > the JS bundle sends that key and passes the gateway unchanged.
   >
   > What the flip actually buys is blocking **tokenless** probing. What it does
   > NOT buy is blocking anonymous access, which is the thing "auth by
   > convention" is scary about. The real protection remains each route's own
   > guard — which §5.5 has now verified end to end: all 123 review-list routes
   > are classified, and the only three genuine gaps are fixed.
   >
   > Risk, by contrast, is high and immediate: get the public surface wrong and
   > signup, login, the lead-gen forms and every signer link break at the
   > gateway, with health probes still green. **Recommendation: do this one
   > attended, not on a schedule**, and treat it as defence-in-depth rather than
   > as the keystone. The higher-value successor is deny-by-default _inside_
   > `createApp()` driven by `PUBLIC_BY_DESIGN_ROUTES`, which also rejects
   > anon-key-only callers on non-public routes — the protection this item was
   > assumed to give.

   **Prerequisites landed 2026-08-24** (both were called for above and did not
   exist):
   - **The smoke now probes the public surface.** `post-deploy-smoke.mjs` gained
     `POST /auth-signup/signup` (expects 400 `VALIDATION_ERROR` — reachable
     without a token, and side-effect free because `validateBody` rejects at the
     schema before Supabase Auth is touched) and `GET /contact-form/`. Probes
     now declare `surface: 'public' | 'gated'`, and the structural test enforces
     that no gated probe expects 200 and no public probe expects 401 — replacing
     a hardcoded `['/health','/health/ready']` list that would have forced
     someone to weaken the gate to add these.
   - **The inventory exists as URLs, not module paths.**
     `public-surface-inventory.test.ts` joins the §5.5 classification to the
     77-entry lazy mount table and resolves every public route to its real URL.
     Writing it surfaced two things a hand-written list would have got wrong:
     mount-core mounts **extension proxies** (`./security.ts` for
     `security.ts`), and the e-sign / publications families nest **three levels
     deep** (`lazy → esign-routes → esign-sender-routes →
esign-sender-envelope-routes`), so the resolver walks to a fixpoint rather
     than a fixed depth. 28 routes were unresolvable before those two fixes.
     _Gate:_ unauthenticated requests to business routes 401 at the gateway;
     **signup**, public forms, signer links, and health all work from the
     sibling — signup and one lead-gen submit are part of the post-flip smoke;
     live smoke passes on both functions.

4. **Stage E, slice 2 — carve out `esign`** (heaviest cold path, most
   compliance-sensitive), converting the heavy PDF/crypto libraries to dynamic
   imports at their routes. Measure cold-start before/after. Further splits
   (`integrations`, `ai`) only if deploy-blast-radius or cold-start data says
   so — six functions is the ceiling, not the goal.
5. **Metrics (the deliberately-deferred half of Stage B).** _(DONE 2026-08-25 —
   and the sink question dissolved. Supabase already records
   `request.pathname`, `response.status_code`, `execution_time_ms` and
   `request_id` per request in `function_edge_logs`, so `npm run metrics`
   queries what is already emitted instead of adding middleware that would
   have cost latency on every request. First baseline: error rate 0.02%; the
   static no-IO `/health` handler is 1,497ms p50 against 1,918ms for a real data
   route, which locates the cost OUTSIDE application query work. It does not on
   its own prove cold start — `execution_time_ms` does not distinguish warm from
   cold isolates and n=20 for health — so measure with controlled warm/cold
   probes before committing to §7.4 on this basis. See
   `docs/runbooks/edge-function-metrics.md`.)_ ~~Choose the sink deliberately … emit
   request/error counters from the shared middleware.~~ **Superseded — do not
   implement this.** The sink question dissolved: Supabase already records
   pathname, status and `execution_time_ms` per request, so there is nothing to
   emit and nothing to choose. Adding middleware now would cost latency on every
   request and duplicate data that already exists.
   _Gate (met):_ `npm run metrics` answers error-rate and latency per route
   family for the last 24h.

- **Effort:** M/M/M/M/M — each slice independent and reversible.

### 8. WS5 — Delivery confidence (tests, smoke, CI)

1. **Blocking post-deploy smoke** in `deploy-supabase-function.yml`: **DONE
   2026-08-24.** `scripts/ops/post-deploy-smoke.mjs` hits `/health` + `/health/ready`
   (200) and `/kv-store`, `/documents`, `/profile` (401), plus the anon-key-as-
   bearer case (401 `AUTH_INVALID`). The job fails on red. Rollback is documented
   in the workflow and the script header: re-run this workflow on the last green
   SHA, or revert the merge on main. Credentialed form-prefill smoke stays
   `continue-on-error`.
   _Effort:_ S.
2. **Backend coverage ratchet, worked not watched.** _(Started 2026-08-25:
   `resources-routes` and `tasks-routes` contract suites landed — chosen because
   the first straddles the public/gated boundary in one file and the second puts
   247 statements behind a single router-scope `use('*', requireAdmin)`. Writing
   them surfaced a real defect: `POST /tasks` answered **500** to malformed JSON,
   so a truncated request or a bad Content-Type was reported as a server fault
   and recorded as an unexpected 500 in the runtime-issue pipeline. Now a 400.
   Coverage 17.39% → 17.70%, floors raised.)_ Floors only prevent
   regression; the plan is contract tests. Every route family gets an
   `*-routes.contract.test.ts` (mount the real router, mock only IO, assert
   status/authz/validation) — required for new routes, added for existing ones
   as WS2 touches them. Ratchet `quality/vitest.config.server.ts` floors upward on
   every land. Target: 40% statements by the time Stage D's first entity cuts
   over.
   _Effort:_ ongoing, absorbed into WS2/WS3 PRs.
3. **One real e2e journey in CI (A9).** _(Started 2026-08-25: the `e2e-smoke`
   workflow runs a credential-free public-render journey in real Chromium on
   every PR — `/` and `/get-quote`, desktop + mobile, plus a click that proves
   the quote wizard advances. It closes the gap that **nothing in CI verified
   the app RUNS**: a crashed React tree still serves 200 with an empty
   `#root`, so a dead lazy chunk shipped green. Not yet a required check —
   promote after ~3 green runs. The seeded login / quote-submit / e-sign
   round trip still needs the accounts §7 is blocked on, and must not submit
   against production.)_ Programmatically seed (bootstrap-UAT
   scripts already exist for FNA), then run login + quote submit + the e-sign
   round trip against a preview deploy on PRs. Start with one journey required
   in CI; grow to three.
   _Effort:_ M.
4. **CI hygiene remnant (A11 tail).** The FNA-intake and form-prefill CI steps
   still write `.exit` files nothing reads (their suites also run inside the
   main test step — it's redundancy theatre, not coverage). Either enforce
   those two exits or delete the steps. Add `continue-on-error` to the
   quality-snapshot publish so a Supabase blip cannot fail every PR.
   _Effort:_ S.
5. **Component-test rebalance** — under touch-it-you-fix-it, upgrade
   mount-only tests to behaviour tests when their component is next edited.
   No scheduled sweep.

### 9. Assets & bundle hygiene (batch, high visual payoff)

- **A7 — the 853 MB of raw Figma images** — **DONE 2026-08-30.**
  Two halves, because either alone fails a different way.
  `scripts/build/generate-figma-webp.mjs` runs as a pre-build step and emits
  `<hash>.webp` into `node_modules/.cache/figma-webp/`, which
  `figmaAssetResolver` checks first. That closed the disconnect this entry
  described: the resolver's `.webp` preference was dead code because nothing
  generated a sibling, so every import fell through to a camera-resolution
  original (the largest 8256x5504, 31 MB). The cache stays out of git and is one
  of the few directories Vercel persists, so the resize is paid once (~18 s cold,
  ~1 s warm) rather than per deploy. Its key is a hash of file _contents_, not
  mtime: git does not preserve timestamps, so an mtime key would miss on every
  asset on every fresh checkout and regenerate them all, defeating the point.
  The resolver then falls through to the optimized siblings already committed in
  `src/assets` (`.webp`, `.avif`, `.jpg`, `.jpeg`) before the original, so a cold
  or failed cache degrades to a ~300 KB JPEG rather than silently reinstating the
  31 MB PNGs. `src/__tests__/figma-asset-weight.test.ts` measures that cold path
  deliberately — it is the half no build step is watching — and checks its own
  candidate list against `vite.config.ts` so the mirror cannot drift.
  **Measured:** 811.5 MB of originals → 10.0 MB of WebP (−98.8%);
  `imageBytes` 906 MB → 55.6 MB; `totalDistBytes` 927 MB → 70.9 MB. 82 emitted
  images, all WebP, largest 408 KB — held there by an encode ladder that
  re-compresses anything over a hard 500 KB ceiling and exits non-zero if a
  source ever defeats it, so the gate is a property of the pipeline rather than
  of today's files. Transparency is checked the same way: `stats().isOpaque`
  distinguishes a logo with real alpha from one carrying a redundant fully-opaque
  channel, and losing the former fails the build.
  **Residual:** the 55.6 MB that remains is `public/`, copied verbatim — the
  `img/optimized` variants plus `brand-assets`. The `< 50 MB` target was written
  before that composition was known, and closing the gap means decisions about
  material `public/brand-assets/README.md` documents as deliberate
  download/reference content (the high-res PNG fallbacks, `approved-source/`,
  the `rollback-2026-03-24/` archive). That is an owner call, not cleanup.
  Three imported assets still have no committed sibling and so are oversized on
  the cold path only (`KNOWN_UNOPTIMIZED` in the test); the generator converts
  all three, so nothing oversized ships from a normal build.
  _Gate:_ largest emitted image < 500 KB ✅; no 28 MB PNG reachable from any
  route ✅; `imageBytes` floored at 55.6 MB so the regression cannot return.
- **Bundle budget steps.** After A16's −24%, ratchet `entryGzipBytes`
  deliberately downward (e.g. 496 KB → 400 KB) as Quill CSS scoping (§4.7)
  and image work land, instead of only preventing growth.

### 9a. Policy data — the two update paths (feature track)

_Added 2026-09-30, after the portfolio table landed on `main`._

Policy details now change two ways. Both publish through `publishSyncRun`, so
locked fields, provenance and client totals behave identically; they differ in
who drives them and whether an adviser approves the change first.

| Path                       | Driven by                                                                                                                  | Before anything is written                   | Where it lives                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Native policy update agent | The portal worker, and the Review tab's template upload                                                                    | A staged run that an adviser publishes       | `integrations-portal-*`, `scripts/portal-worker/`                                                             |
| Portfolio table            | The Integrations **Portfolio** tab (download, amend, upload) and an external agent calling `/integrations/portfolio-table` | Its own preview or `dryRun`, then it applies | `integrations-portfolio-table-*`, contract in [`runbooks/portfolio-table.md`](../runbooks/portfolio-table.md) |

A policy's PDF has its own two doors, both through
`replacePolicyDocumentForPolicy`: the app's upload, and, for an agent with no
login, a hand-over through SQL that a worker stores — **DONE 2026-10-01**
(migration `policy_document_intake`, contract in
[`runbooks/policy-document-intake.md`](../runbooks/policy-document-intake.md)).

The owner is still building the native agent; nothing below changes it. What
remains for the external path, in order:

1. **Issue each agent its own token**, check that its first `dryRun` gets a
   200 back, then revoke `shared`. This is an operator step, listed in
   [`STATUS.md`](../STATUS.md). Items 4 and 5 wait for a real agent's traffic, so
   they are designed against how it actually behaves.
2. **One token per agent** — **DONE 2026-10-01** (migration
   `20261001083546`). Tokens live in
   `public.portfolio_agent_tokens` as SHA-256 hashes only; the gate names the
   agent from its token, the persisted run records `actor: agent:<name>`, and a
   `submittedBy` in the body no longer decides it. A super admin issues and
   revokes tokens in the Portfolio tab (`/integrations/portfolio-agents`, which
   no agent token can reach). The old shared secret was carried over as the
   agent `shared`, so nothing configured with it broke.
   _Gate (met):_ the actor on a published run comes from the token, not the
   body, pinned by the portfolio-table contract tests.
3. **Retire the shared Vault secret.** Nothing reads
   `navigatewealth_portfolio_table_token` or
   `public.verify_portfolio_table_token` since item 2 deployed; they stayed
   only so the code live before it kept working. Once `shared` is revoked, a
   migration drops the function and deletes the secret.
   _Gate:_ neither exists in production, and no code names them.
4. **Rate-limit the token tier.** Nothing bounds how often a token holder may
   call, and every call reads the whole policy namespace (item 6). A per-token
   limit on the atomic Postgres limiter that auth already uses
   (`20260821210412_atomic_auth_rate_limit.sql`) closes it; the agent name the
   gate now resolves is the natural key.
5. **Whether agent writes wait for review** — **DECIDED 2026-10-01 by the
   owner: they do not.** An external agent's update applies automatically and
   updates the client's profile with no further action or approval. The
   endpoint already published directly; what was missing was the profile for
   an agent writing through the Supabase connector, which never recalculated
   the client's totals. Migration `client_totals_refresh` now marks such a
   client stale and a worker recalculates them
   ([`runbooks/client-totals-refresh.md`](../runbooks/client-totals-refresh.md)).
   Do not add a review step to agent writes without a new owner decision.
6. **Indexed reads.** `listPoliciesForProviderCategory` reads every
   `policies:client:*` row to build one book. This rides on §6's `policies`
   cutover rather than being fixed separately:
   `repositories/integration-book-repository.ts` is the seam, and a book
   becomes one indexed query by provider and category.
   _Gate:_ no whole-namespace read behind the portfolio routes.
7. **Values from an agent that only has the Supabase connector.** The update
   bot writes policy values straight into `policies:client:*` through the
   connector, so its changes go around `publishSyncRun`. The client's totals
   are now recalculated automatically after such a write (item 5). What is
   still missing: locked fields are not honoured, nothing is recorded in
   `integrationSyncHistory`, and a write can race the document worker (the
   intake runbook's "Order with value updates"). A SQL hand-over for rows,
   swept by a worker that calls `applyPortfolioRows` the way the document
   intake calls the upload path, puts it on the same rails as the endpoint.
   _Gate:_ no agent writes `kv_store_91ed8379` directly.

- **Effort:** items 2 and 5 done; S/S for items 3 and 4; item 6 is part of §6, not extra work; item 7 is M.

### 9c. Calculators (feature track)

Resources › Calculators is being built out from one calculator to the full
planning set. The contract is in `src/shared/calculators/types.ts`: a
calculator is one pure `CalculatorDefinition`, and the admin workspace
(`resources/calculators/framework/`) renders any definition. The build list is
`PLANNED_CALCULATORS` in `src/shared/calculators/catalogue.ts`; an entry moves
to `CALCULATORS` when it is built.

One slice per pull request, in this order:

1. **Framework, catalogue and the first calculators** — done: investment
   growth, savings goal, bond repayment, inflation.
2. **Who it is for, saved scenarios and one printed report** — done. An
   existing client or a person who is not on the system; scenarios saved per
   client for every calculator (this also repaired saving, which the route's
   validation had been refusing); a Navigator-layout report from any
   `CalculatorResult`.
3. **The retirement planner on the shared engine** — done. It runs
   `src/shared/fna-calculations/retirement.ts`, is pre-filled from the client's
   profile, and shows capital needed, shortfall, the contribution that closes
   it and how long the capital lasts. The old screen, its inline engine and
   both old PDF templates are gone.
4. **Review of slices 1 to 3** — done. Every percentage has a range (inflation
   of −100% divided by zero in the retirement planner); only the answer is
   announced to a screen reader, not the tables; the report prints a figure's
   colour and "1 year"; saving under a name in use replaces that scenario.
   The contract gained what the remaining calculators need: grouped fields,
   fields that show only when called for, decimals.
5. **One assumptions table, then tax** — done. The tax-year figures are in
   `src/shared/tax/taxYear.ts` (each block names its SARS page) and the tax on
   an income in `src/shared/tax/incomeTax.ts`; the Tax Planning FNA and the
   calculators both read them. Income tax (pre-filled from the client's tax
   figures), capital gains tax, interest and dividends.
6. **Tax, second half** — done. Provisional tax, donations tax, medical
   credits, travel allowance or company car. Their figures (the travel cost
   table, the donations exemptions, the provisional tax tests) are in the same
   tax-year table.
7. **Estate** — done. Estate duty, estate liquidity (with the life cover
   that closes a shortfall) and trust or personal ownership. The Estate
   Planning FNA's statutory constants now read the same tax-year table.
8. **Risk needs** — done. Life, disability and income protection, and severe
   illness run on the Risk Planning FNA's engine
   (`fna-calculations/riskPlanning.ts`), so a calculator and the analysis give
   the same answer, to the rand; funeral and final expenses and business
   assurance are their own sums.
9. **Retirement income** — done. Living annuity drawdown, living or life
   annuity, retirement lump sum, two-pot withdrawal, preserve or cash out,
   retirement annuity tax benefit, cost of delay. The lump sum tables are in
   the tax-year table and `src/shared/tax/lumpSumTax.ts` applies them
   cumulatively.
10. **Investment** — done. Fee impact, tax-free savings, wrapper comparison,
    offshore allowance, education funding. The exchange control allowances
    joined the tax-year table.
11. **Debt and cash flow** — done. Budget and net worth, bond affordability,
    pay the bond or invest, rent or buy, debt payoff plan, vehicle finance,
    emergency fund. The transfer duty table joined the tax-year table, applied
    by `src/shared/tax/transferDuty.ts`.
12. **Everyday tools** — done. Present and future value (any one of the
    five worked out from the other four), real return, and the medical aid
    late-joiner penalty. The build list in `catalogue.ts` is empty.
13. **Scenarios side by side** — done. A client's saved scenarios for one
    calculator in one table: the inputs that differ and the figures that
    follow. On screen only; it is not in the printed report.
14. **Hand-off** — done. A calculator names the ones that follow from its
    answer (`handOffs` on the definition); "Take this further" opens the next
    with the figures and the client carried, and Back returns to the first
    with its inputs as they were.
15. **Opens empty** — done. A calculator used to open on an answer for the
    worked example in its `defaults`, as though those figures were somebody's.
    It now opens with every figure about the person empty (`openingInputs` in
    `types.ts`) until a client's profile, another calculator, a saved scenario
    or the adviser supplies it. The assumptions keep the house figure. An
    amount left empty is R0; an age, a count, a term or a rate left empty is
    waited for, and the screen names what is still to enter. `defaults` stays
    on each definition as the worked example the tests run.
16. **Public calculators** — a lead resource on the logged-out website, built
    in five slices, each merged before the next:
    1. _Done._ `/calculators` and `/calculators/:id` for the retirement
       planner, bond repayment and income tax. They are listed in
       `src/shared/calculators/public-calculators.json`, which the build's
       prerender reads too: titles, descriptions, share pictures, the
       sitemap and llms.txt. The pages draw the admin's definitions through
       `readScreen` (`src/shared/calculators/screen.ts`), so the two screens
       give the same answer. They open empty, carry the line Ask Vasco
       already publishes ("General information only — not personal financial
       advice."), and keep figures in the page: nothing is stored, sent or
       put in the address. Reached from a Calculators tab on Resources
       (`?section=calculators`), the footer and the HTML sitemap; the header
       menu does not list them, and a calculator page marks Resources.
    2. _Done._ A next step under each answer
       (`src/site/sections/calculatorNextStep.ts`): a line that follows the
       answer (a retirement shortfall reads differently from a plan on
       track) and links to the consultation and the matching `/get-quote`
       form. The funnel is reported to GA4 as `calculator_view`,
       `calculator_started`, `calculator_answered` and
       `calculator_next_step`, each once per visit to a page, carrying only
       the calculator's id and which kind of next step was followed
       (`trackCalculatorEvent` in `src/utils/analytics.ts` builds the
       payload from those fields alone).
    3. _Done._ "Email me my report" under the answer
       (`src/site/sections/CalculatorReportForm.tsx`), sent to the
       `calculators` Edge Function (`src/supabase/functions/calculators`).
       It works the report out again from the inputs, keeps it as a
       `calculator` submission in Submissions and emails it to the visitor,
       with an alert to the firm. The form uses the callback form's consent
       sentence unchanged.
       Download PDF under each answer prints the admin's own report
       (`src/shared/calculators/report.ts`), built in the page with the
       general information line, through the browser's "Save as PDF".
    4. _Done._ The rest of the starter set: two-pot, cost of delay, bond
       affordability, emergency fund, tax-free savings, savings goal,
       education funding, life cover and estate duty, each with its own next
       step and share picture. The index and the Resources tab group the
       twelve by planning area, and a calculator's page suggests three more
       (its own area first) and links to them all. The shared definitions
       no longer say "the client" anywhere a visitor reads;
       `publicCatalogue.test.ts` checks it.
    5. _Done._ "Take this further" under an answer
       (`src/site/sections/CalculatorTakeFurther.tsx`) follows the
       definition's `handOffs` to another public calculator and carries the
       visitor's figures there in memory (`calculatorHandOff.ts`), not in the
       address or storage; the next page says which figures came with them.
       Nine more hand-offs join the definitions, so the admin offers them too.
       Seven service pages show their calculators under "Work out the
       numbers" (`src/site/sections/serviceCalculators.ts`).

Client-facing versions follow the client portal (§8.7); the definitions are in
`src/shared/` so the portal can render the same calculators.

### 9d. The will builder (feature track)

A signed-in client drafts and updates their own will in the portal. A
questionnaire gathers the details, Claude drafts the will inside a frame the
code controls, and the issued document carries a verification code. It replaces
the admin will chat on OpenAI (`will-chat-service.ts`), which decides a will is
finished by finding the words "LAST WILL AND TESTAMENT" in a reply.

**How a will is written.** The rules in `src/shared/wills/` read the answers
and decide what the will must contain. The fixed clauses (revocation, executor
appointment and fee, security, attestation) are inserted by code and never
written by a model. Claude drafts the clauses that vary, as structured output,
from people and assets identified by token, so no name, identity number or
address reaches the model (GUIDELINES §24.2). Code validates the draft, a
second model pass reviews it against the answers, and only then is the PDF
rendered, stored and fingerprinted.

**Decided by the owner (11 December 2026).**

- The first executor is Wealthfront (Pty) Ltd, trading as Navigate Wealth. The
  client may add one co-executor, who must be a natural person.
- The will fixes the executor's fee at 3.5% of the gross value of the assets
  and 6% of the income collected after death, plus VAT where applicable, paid
  to Wealthfront. The figures are in `src/shared/wills/willLaw.ts`.
- A will the rules class as complex is drafted but held for an adviser before
  the client receives it. Simple and family wills are issued at once.
- The builder ships dark: hidden from clients behind an admin setting until an
  attorney has read the fixed clauses, and switched on by the owner.

**Two limits in law that shape it.** A will cannot be signed electronically
(Electronic Communications and Transactions Act 25 of 2002 s4(4)), so the
client prints it and signs in ink before two witnesses; the e-sign module is
not used. An updated will has no effect until it is signed, so the earlier
signed will stays in force and the portal says so.

**It has its own Edge Function.** The main function has no room for a
feature (`STATUS.md`, "Standing constraints"). The will builder's server side
is the `wills` function (`src/supabase/functions/wills`), with its own
entrypoint and deploy step. It imports the main function's sign-in checks,
CORS list and error handler; nothing under `src/supabase/functions/server`
imports it or `src/shared/wills/`, and `wills-function-graph.test.ts` fails if
either side starts to.

One slice per pull request, in this order:

1. **Answers and rules** — done. `src/shared/wills/`: the answers schema, the
   legal table, and `assessWill`, which returns every issue with its level
   (blocker, review, warning, note), the will's complexity and whether it is
   held. `assess.test.ts` has a case for every issue in the catalogue and
   fails when one is added without a case.
2. **Fixed clauses and the plan** — done. `src/shared/wills/draft/`: the
   clauses code writes (revocation, family, executor and fee, how the will is
   read, a young heir's inheritance, guardian, protection of inheritances,
   wishes, attestation), `planWill`, which lists the ones a set of answers
   requires in reading order, and the tokens that stand for people, assets,
   amounts and shares until the will is written out. The header of
   `fixedClauses.ts` lists the drafting decisions for the attorney.
3. **The drafting tasks** — done. `draftTasks.ts`: what a model is asked to
   write for each gift and for the rest of the estate, as one requirement per
   thing the clause must say, in tokens. `checkDraft` refuses a draft that
   drops or adds a token, mistypes one, writes a figure of its own or runs
   long. `draftTasks.test.ts` fails if a name, a number or a description
   reaches the tasks.
4. **The `wills` function** — done. A second Edge Function, deployed and
   checked after the main one by the same workflow. `POST /wills/assess` is
   the server's own reading of a set of answers, on South Africa's date.
   For admins, and for clients once the builder is switched on (slice 12).
5. **The Claude client** — done. `wills/claude.ts`: the one place the will
   builder calls a model. A fixed prompt, a message in tokens and a JSON
   schema go in; a parsed answer or a named failure comes out, inside the time
   the caller allows. `POST /wills/drafting/check` asks one question about
   nobody and says whether drafting works. Needs `ANTHROPIC_API_KEY` as an
   Edge Function secret; without it the route says drafting is not set up.
6. **Drafting** — done. `POST /wills/draft` takes a set of answers and
   returns the will written out in full, or says why there is none. Claude
   drafts the gifts and the rest of the estate from the tasks of slice 3, in
   tokens; `checkDraft` reads every item, and what fails is drafted once more
   with what was wrong. If that fails too there is no will, and the answer
   says an adviser is needed. `writeWill` replaces the tokens after the model
   has finished. Admins only. Slice 8 replaced the route with one that does
   not wait.
7. **The review pass** — done. After the code has read a draft, a second
   request reads each item that passed against its requirements, as a
   reviewer who did not write it: complete, nothing added, one meaning,
   consistent. What either reading fails is drafted once more with the
   reasons, and read again by both. A will is written out only when every
   item has passed both.
8. **Stored wills, drafted in the background** — done. A draft is several
   model requests and takes minutes, and the platform ends a request that has
   sent nothing for 150 seconds. `POST /wills/drafts` checks the answers,
   stores them in the `wills` table as a will marked `drafting` and answers at
   once with its id; the drafting runs after the response and writes how it
   ended into the same row (`ready`, `held_for_review`, `needs_adviser` or
   `failed` with a code). `GET /wills/drafts/:id` is what the browser polls,
   for the will's owner or an admin; to anyone else the will does not exist.
   A draft whose worker was stopped is marked failed by the next read. The
   table has Row Level Security on and no policy: only the function reads it.
   It replaces `POST /wills/draft`.
9. **The will as a PDF** — done. `will-pdf.ts` lays the written will out to
   print and sign in ink: a serif face, numbered clauses, the brand's ink and
   violet and nothing else of it. Every page but the last has a place at its
   foot for the testator and both witnesses, and says which page of how many
   it is. The signatures stay whole and on a page that carries the end of the
   will. A heading or a single line is never left at the foot of a page.
   `GET /wills/drafts/:id/preview.pdf` serves it marked as a draft on every
   page, for the owner or an admin; a will held for an adviser is not shown to
   its owner, here or in `GET /wills/drafts/:id`.
   The will's text is set in Noto Serif, embedded in the file, which has
   every letter South Africa's languages are written with (the Tshivenda ṱ,
   ḓ, ḽ, ṋ, ṅ and the Afrikaans ŉ among them). A will with a letter from
   another script is refused (`WILL_NOT_PRINTABLE`, naming the letter) and
   never printed with another in its place.
10. **Issue** — done. `POST /wills/drafts/:id/issue` makes the drafted will
    the document to sign: the same pages without the draft mark, carrying a
    verification code (`NW-XXXX-XXXX-XXXX`) on every one. The file is stored
    once in the private `wills` bucket and its SHA-256 is recorded beside the
    code. `GET /wills/drafts/:id/document.pdf` serves that stored file, and
    refuses to if it no longer matches its fingerprint; the will is never made
    again from the answers (GUIDELINES §25.4). A `ready` will is issued by its
    owner or by an admin for them. A will held for an adviser is issued by an
    admin only, which is how it is released to the client. Issuing twice
    answers with the first issue, and an issued will has no draft preview.
    Each issue is written to the admin audit trail.
11. **Public verify**, in two parts.
    - **The check** — done. `POST /wills/verify` answers without a session,
      for whoever holds an issued will. It takes the code, however it was
      typed from the paper (small letters, spaces, I or L for 1, O for 0, the
      NW left off), or the SHA-256 of the file, worked out in the person's own
      browser so that the file is never sent. It says whose will it is, when
      it was issued and how many pages it has, and whether the match was the
      code or the stored file itself; a code or a file that matches nothing
      gets a plain `verified: false`. Each address is limited to 30 checks in
      ten minutes.
    - **The page** — done. `/verify` has a second card that checks a will by
      its code, and a dropped file that is no signed document is checked
      against issued wills with the same fingerprint. A code that matches
      says the will was issued and shows the name, date and pages to compare;
      a file that matches says it is the will that was issued, unchanged.
      Both say what they do not show: that the will was signed, or that it is
      the person's latest.
12. **The portal questionnaire,** behind the admin setting, in parts of about a
    thousand lines each, one pull request a part.
    - **The setting and the gate** — done. One setting says whether clients
      may use the builder. It is off until an admin switches it on
      (`POST /wills/setting`), every change is in the audit trail, and
      `GET /wills/status` tells anyone which it is. Every route but the public
      ones now takes a signed-in caller and then asks the setting: an admin
      always passes, a client only while it is on. The drafting check and the
      setting itself stay for admins. A client may ask for five drafts in a
      day, counted only once the answers are known to make a will.
    - **Saved answers** — done. A person's unfinished answers are kept on the
      server, one set each (`GET` and `POST /wills/answers`, the table
      `will_questionnaires`), so that the questionnaire can be left and picked
      up on another device. They are kept as sent and nothing judges them; a
      drafted will keeps its own copy of the finished answers.
      `GET /wills/drafts` lists the caller's wills, newest first, without
      their text. One draft runs at a time for each person: a second request
      is answered with the one that is running, and the table refuses the two
      that arrive together.
    - **The working copy** — done. The answers while a person is still giving
      them (`src/shared/wills/questionnaire/working.ts`): a choice not made
      and a yes-or-no not answered are kept as such, which a finished set of
      answers cannot hold. What the server kept is read back trusting none of
      it, so answers saved by an older questionnaire open in a newer one. A
      finished set, as a drafted will keeps it, opens as a working copy too,
      which is where changing a will starts. Removing a person removes them
      from every place the answers named them. No screen uses it yet.
    - **The reading** — done. From a working copy
      (`src/shared/wills/questionnaire/reading.ts`): which steps apply to this
      person, which questions are still unanswered on each, what the rules say
      about the answers that are there, and the finished set once nothing is
      left open. The rules only read a finished set, so an unanswered question
      is filled with a stand-in first; a step's findings are shown only once
      that step and every step before it have no question open, and the
      finished set is given only when no step has one, so a stand-in is never
      shown or drafted from. Findings
      about the will as a whole wait until every step is answered. No screen
      uses it yet.
    - **The client** — done. The browser's calls to the will builder's routes
      (`src/utils/wills/willsApi.ts`), each failure carrying the server's
      code, so a screen can tell "switched off" from "a draft is already
      running". A questionnaire started from what the client's profile already
      says (`prefillFromProfile.ts`): name, identity number, address, marital
      status and family members, and only where the profile means the same
      thing a will does; the rest stays unanswered. One shared way to hand
      over a file the page holds (`src/utils/platform/saveFile.ts`,
      GUIDELINES §8.8). In the store app such a download does nothing yet
      (§9b item 3). No screen uses these yet.
    - **The fields** — done. A question with its label, hint and message, a
      row of choice cards that are real radio buttons, a yes-or-no and the
      inputs (`src/components/portal/will-builder/fields.tsx`); the words on
      each choice (`labels.ts`), which explain a question and are not the
      will's wording; and the portal's dialog for a short form, a full-screen
      sheet on a phone (`src/components/portal/PortalSheetDialog.tsx`). A test
      refuses a height or a field's text size written in rem, because this
      app's root font is 14px and such a button came out 39px tall
      (GUIDELINES §8.7). No screen uses them yet.
    - **The step list and the saving** — done. The list of steps with where
      the person is, what is answered and what still has a question open
      (`WillStepList.tsx`), and what the rules say on one step
      (`WillIssueList.tsx`). The questionnaire's state
      (`useWillQuestionnaire.ts`) opens with what the server kept, or, for a
      person who has kept nothing, with what their profile says; nothing is
      kept until they change an answer, and then each change is saved about a
      second later, one save at a time, and again when they move to another
      page of the portal. A reload, a closed tab or another site within that
      second sends the change as the browser hides the page
      (`visibilitychange`, `pagehide`), in a `keepalive` request started at
      once with the session token already in hand. It relies on the CORS
      preflight cached when the questionnaire opened (Chromium keeps it for
      two hours), because Chromium drops a keepalive request whose preflight
      it must send while the page unloads. A save still out at that moment
      makes the newer change wait for it, and can lose it. No screen uses
      them yet.
    - **The page, About you and the executor** — done. The portal route
      `/dashboard/estate-planning/will` (`WillBuilderPage.tsx`): one step at a
      time, the step in the address so that the back button goes to the step
      before, the steps as a rail beside the form on a desktop and a sheet on
      a phone, Back and Continue held at the bottom of a phone's screen
      (GUIDELINES §8.7). Its first two steps, About you and Your executor,
      with the dialog that adds a person. A step with no screen yet is left
      out. Nothing links to the page until its last part is in: an admin
      reaches it by its address, and a client is told it is not available
      while the setting is off. Not yet opened with a real sign-in.
    - **Family, guardians, the rest of the estate and young heirs** — done.
      Four more steps of the page: how the person is married and the people
      the will names, each added, changed or removed in a dialog, with a
      warning that says where the will names someone before they are removed;
      who looks after children under 18, asked only of someone who has one;
      who inherits what is left, in shares that must add up to 100%, and who
      takes an heir's place; and how a young heir's inheritance is looked
      after, asked only when one could inherit. Not yet opened with a real
      sign-in.
    - **Gifts, circumstances and wishes** — done. The last two question
      steps: particular things and sums left to particular people, each added
      or changed in a dialog that says at each field what is still open; and
      the facts that decide whether an adviser reads the will first (something
      owned abroad, a trust, an earlier will), with the person's wishes for
      their funeral and organ donation. Who receives a gift, how much a sum of money is, and anyone a
      gift says is named are now questions of the gift, asked whatever is
      open on other steps; before, they were left to the rules, which wait
      for the steps before. Not yet opened with a real sign-in.
    - **The drafted will** — done. One of the person's wills in place of the
      questionnaire (`?will=<id>`, `WillResult.tsx`): it waits while the will
      is written and asks again every few seconds; shows the drafted will to
      read, with the draft to download; makes it the person's will only after
      they confirm; then shows the verification code, the document to
      download and, in the will's own words, how it is signed. A will an
      adviser holds, one that needs an adviser and one that could not be
      drafted each say so in plain words, without the fault's own. The
      answers in plain words (`summary.ts`) come with it. Not yet opened with a real sign-in or a will
      the model drafted.
    - **Review, draft and the way in** — done. The last step reads the
      answers back in plain words, lists the steps with a question still open
      and what the rules refuse, and has the will drafted only when none is
      left; a draft already running opens instead of starting a second. It
      also finds the person's newest will again, so a draft made in an earlier
      sitting is one tap away. The estate planning page has "Draft My Will"
      for an admin always, and for a client only while the setting is on
      (`GET /wills/status`); when the setting cannot be read, it is not
      shown. Not yet opened with a real sign-in or a will the model drafted:
      known to work when an admin drafts, issues and downloads a will from the
      page and its code checks out on `/verify`.
    - **The switch** — done. A card on AI Management's Overview tab, under
      the Vasco switch, says whether the builder is open to clients and when
      it was last changed, and switches it either way after a confirmation:
      switching on reminds the admin of the attorney's read and the
      administration question below, switching off says clients' answers and
      wills are kept. The switch is locked while the setting loads, when it
      cannot be read and while a change is saved. Not yet opened with a real
      sign-in: known to work when an admin flips it, `GET /wills/status`
      follows, and the change is in the audit trail.
13. **The Get a Quote entry:** "Draft My Will — AI-Assisted" on the quote page
    (`WillDraftingFlow`, and the admin's "AI will drafting" invite that links
    to it) opens the same questionnaire and engine. Today it is a six-step
    form with no model behind it that saves the answers as a quote request.
    A visitor answers without an account and signs up or logs in before the
    will is drafted, with the answers carried over; the lead is still
    captured if they stop. The current form stays until the admin setting is
    on. In three parts:
    - **Answers carried over — done.** Answers a visitor gives are kept on
      their device only, for seven days at most (`visitorWill.ts`). When
      they sign in with nothing kept on their account, the questionnaire
      opens on those answers, saves them to the account at once and forgets
      them on the device. When the account already has answers, those stay
      and the device's are set aside: the person can use them instead, after
      being told the saved ones cannot be brought back, or forget them.
      Starting again forgets both. Not yet opened with a real sign-in.
    - **The visitor's questionnaire — done.** The same steps at
      `/get-quote/estate-planning/will`, open while the setting is on, with
      every answer kept on the device at once and the name from the quote
      page filled in. The review ends in "Create an account" or "Log in"
      (which returns to the review) and drafts nothing; the answers can be
      forgotten there after a second ask. Logging in with answers on the
      device, and no page asked for, returns to the review too. Someone
      signed in who can open the portal is sent to its questionnaire;
      someone who cannot yet, such as a new account, answers and drafts on
      that page against their account. A new account's confirmation email
      opened on another device leaves the answers behind on the first.
    - **The quote page — done.** While the setting is on, "Start Will
      Drafting" sends the lead as the quote page sends any other (product
      "Last Will & Testament") and then opens the visitor's questionnaire;
      a refused lead keeps the visitor on the form with the reason. While
      it is off, or cannot be read, it opens `WillDraftingFlow` as before.
      Both site designs do the same. The admin's "AI will drafting" invite
      links to the same page, so it follows.
14. **Updates and review,** in parts:
    - **The adviser's list — done.** AI Management has a Wills tab of the
      wills the rules held for an adviser, every client's, the one waiting
      longest first, with why each was held (`GET /wills/review`, admins
      only). One opens as a page of its own (`?tab=wills&will=<id>`): the
      reasons with their law, the will's text, the draft to download, and
      "Issue to the client" after a confirmation, which releases it. The tab
      counts what waits. Not yet opened with a real sign-in.
    - **The adviser is told — done.** When a draft ends held, the client's
      adviser is emailed a link to the will's page (`will_held_alert`), or
      the practice mailbox when nobody is assigned or the adviser is not an
      admin. It says whose will it is and how many things held it, not what
      they are. Not yet seen sent from production.
    - **The signed copy:** the client uploads the will once signed and
      witnessed, kept privately beside the issued one.
    - **Updates:** reopening a will with what changed on the profile.
15. **Admin drafting on the same engine,** and the OpenAI will chat retired.

A deleted account's will files are removed by a nightly sweep
(`wills/file-sweep.ts`, job `wills-file-sweep`), along with any file an
issue left behind with no will pointing at it.

**Open on the owner's desk.** An attorney's read of the fixed clauses, and
confirmation that Wealthfront may administer estates for a fee (Regulation
R910 of 1968 limits who may). Neither blocks a slice; both come before the
setting is switched on.

### 9e. The audit trail (feature track)

The admin audit trail records what staff, connected agents and scheduled jobs
did. What is in place is in `STATUS.md` ("The admin audit trail is a table").
One slice per pull request, in this order:

1. **The record itself** — done. `admin_audit_log`, append-only; the person
   named from the verified session; search, person, category, severity and
   date filters; paging; one entry in full; the export covers everything that
   matches.
2. **Every staff write is recorded** — done. A recorder at the root of the
   app writes one entry for every successful POST, PUT, PATCH and DELETE made
   by a verified non-client, unless the handler already wrote a more specific
   one. The requests that are not an action are listed route by route and left
   out. The rules it depends on are in `STATUS.md`.
3. **Sign-ins and refusals.** Staff sign-in and sign-out, and requests the
   server refused (403), so the trail also shows who tried what. Known to work
   when: a sign-in and a refused request each appear within a minute.

The Edge Function is at its deploy guard (see "Standing constraints" in
`STATUS.md`): after slice 2 it has about 4 KB of room. Slice 3 is small, but
measure before starting it.
