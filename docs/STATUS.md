# Status

**What this is.** The current state of Navigate Wealth on `main`: what runs,
what is deliberately the way it is, and what is still open on an operator's
desk. Read this before proposing a large change.

**What this is not.** A history. Dated snapshots, superseded plans and closed
launch records live in [`archive/`](archive/). The sequenced list of what to
build next is [`ROADMAP.md`](ROADMAP.md). Incidents are in
[`INCIDENTS.md`](INCIDENTS.md).

**How to keep it true.** This file is rewritten, never appended to. If you find
yourself adding "Addendum as of &lt;date&gt;", you are turning it back into the
1,791-line ledger it replaced — edit the statement that is now wrong instead.
Where a number lives in a file, this document links to that file rather than
repeating the number, because a repeated number is a number that will be stale.

---

## The shape of the system

| Part               | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend           | React SPA on Vite + TypeScript. A single `package.json` — not a monorepo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Backend            | One Supabase Edge Function (Deno + Hono), `make-server-91ed8379`, at `https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Deploy entrypoint  | `supabase/functions/make-server-91ed8379/index.ts`, which imports `src/supabase/functions/server/index.tsx`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Data               | Supabase Postgres. A large amount still lives in the `kv_store_91ed8379` KV table, reached with the service-role key; migration to real tables is incremental and tracked in the roadmap.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Hosting            | Vercel for the SPA, with `middleware.ts` at the edge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Local dev          | No local backend needed. `npm run dev` serves the SPA against the deployed Edge Function.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Store app          | Android and iOS apps are set up as a Capacitor 8 shell around the same web build (`capacitor.config.ts`, `android/`, `ios/`, app ID `co.navigatewealth.app`), with the brand icon and splash. Inside the shell the app is portal-only like the installed PWA, registers no service worker, and builds emailed links on the public site; the Edge Function's CORS list always includes the shell's two origins. The `Mobile Build` workflow builds both and keeps an Android debug APK; it does not block a merge. **Not released, and not yet run on a phone.** The Firebase project `navigate-wealth-app` exists and the push plugin is linked into both apps, switched off. Push to the PWA is built as far as the opt-in (the `notifications` function, `push_devices`, `push_delivery_log`, and a "Notifications on this device" card on the client's communication preferences), but the card stays hidden and nothing sends until two Edge Function secrets are set, and no event sends a notification yet; the app itself does not register; see [`architecture/push-notifications.md`](architecture/push-notifications.md). No Apple Developer or Google Play account exists, and there is no biometric sign-in and no deep links, and downloads and new tabs are not adapted to a WebView. See [`architecture/mobile-app.md`](architecture/mobile-app.md) and ROADMAP §9b.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Public site design | The Navigator redesign (`src/site/`) is live: since 2026-11-19 it is the default for logged-out public pages. `VITE_SITE_DESIGN=legacy` (set per Vercel environment, at build time) brings the old design back; unset or anything else serves the redesign, so no Vercel variable is needed. Rolling back is setting `legacy` and redeploying, or Vercel's instant rollback. Pages not yet redesigned render their legacy body inside the Navigator header and footer until their turn. The unit suite runs with `VITE_SITE_DESIGN=legacy` (vitest.config.ts), because the page tests outside `src/site` cover the legacy rollback path; the Navigator page tests mock the switch to `navigator`. The pre-redesign site is also kept on the `legacy-website-2026-11` branch. Done in the redesign so far: header and footer; the eight service pages (`ServicePageTemplate` hands its config to `src/site/pages/NavigatorServicePage.tsx` when the switch is on, so each page's content serves both designs; their heroes and product pictures are one generated photograph series, `src/assets/service-pages/`, whose README holds the art direction); the home page (`HomePage` hands over to `src/site/pages/NavigatorHomePage.tsx`, which reads the same `homePageData.tsx`, FAQs, provider groups and featured articles); About, Why Us, Team, Careers and Press (each `<X>Page` hands over to `src/site/pages/Navigator<X>Page.tsx`; their copy is duplicated from the legacy page until the legacy design is deleted); Services, the three Solutions pages and Contact (their static copy moved verbatim into `src/components/pages/<x>PageData.ts`, which both designs read); Get a Quote, the quote "your details" step, consultation booking, Ask Vasco and the Resources hub (each keeps the live endpoints, payloads and hooks; booking reads its meeting types and slots from `src/components/modals/consultationBooking.ts`, shared with `ConsultationModal`). Heading sizes are px in `navigator.css` because the site's root font size is 14px and the boards are drawn on 16px. Also done: the article and newsletter-issue pages, the Legal hub and legal document pages (document text still comes from `/resources/legal/:slug`; helpers moved verbatim into `src/components/pages/legalDocumentContent.ts`), Sitemap, 404, Links, and the newsletter confirm, unsubscribe and link-redirect pages. Also done: the account pages (Log in, Sign up, Forgot and Reset password, Verify email, Verification success); Log in and Sign up run their live logic through `src/components/pages/auth/useLoginForm.ts` and `useSignupForm.ts`, moved verbatim and shared by both designs. Also done: the per-product quote forms (`/get-quote/:service`; the session helpers moved verbatim to `quote/productQuoteSession.ts`), document verification, request completion, the install prompt (its logic in `useInstallAppPrompt`, shared by both designs), the Design System page, and the share images (`public/brand-assets/share/`, named in both `src/components/seo/shareImages.ts` and the prerender's `scripts/seo/seo-static-data.mjs`, which crawlers read). Also done: e-signing (`/sign`); its live logic moved verbatim into hooks under `src/components/esign-signer/hooks/` that both designs run. Every public page now has its Navigator version. The site-wide loader (`src/components/ui/brand-loader.tsx`: compass mark over a compass heading tape, on paper) is in the Navigator design too; it is not behind the switch, because the client portal and the admin use it as well, so a `legacy` rollback keeps the new loader. The signed-in app's offline screen (`src/components/shared/OfflineScreen.tsx`: the compass mark in range rings with a violet ping, on the same paper and grid) follows it, for the same reason; it borrows the loader's tokens through the `.nwl-tokens` class in `brand-loader.css`. The installed app's Log in and Sign up (2026-11-23) now run the Navigator forms inside an app shell, `src/site/layout/NavigatorAppAuthShell.tsx` (compass mark and wordmark, a Log in / Sign up switch, the card, the FSP line); the legacy design keeps `MobileAuthLayout` there. The error screen and its stale-build "A new version is ready" state (`ErrorBoundary`, full-screen and inline) and the installed app's own 404 (`src/components/pwa/AppNotFoundPage.tsx`, without the website's header and footer, via `MainLayout`'s `bareInInstalledApp`) share one card, `src/components/shared/StatusScreen.tsx`, in the offline screen's family; like the loader it is not behind the switch. A crash's raw message now sits in folded technical details rather than the headline. The Navigator @font-face rules moved to `src/site/styles/fonts.css` (imported by `navigator.css`), which StatusScreen loads on demand. |
| Email design       | Every platform email is wrapped in one layout, `src/shared/email/emailLayout.ts`, in the Navigator design: paper canvas, an ink-topped white card, a serif headline, violet only on the button, and the ink footer band the website ends on, carrying the FSP and registration line. It has its own dark palette for clients that honour `prefers-color-scheme` (Apple Mail, iOS, Outlook for Mac) and for Outlook.com's dark-mode attributes, and in dark mode it also remaps the inline colours email bodies commonly use (grey panels, amber and green notices). No images and no web fonts: the wordmark is live text, set in the True North wordmark's serif (Newsreader, Georgia where it is not installed) in one colour, so blocked images and Gmail's inversion cannot break it. The Edge Function sends it (`createEmailTemplate` in `email-core.ts`) and the admin Communication previews (template editor, compose, review) render the same function, with a Light / Dark switch, so the preview cannot drift from what is sent. `src/shared/email/**` is in the deploy workflow's paths, so a change there alone redeploys the function. The footer prints the admin's Global Footer settings (none are saved yet, so the defaults show); the four e-sign emails in `esign-email-templates.ts` are built synchronously and still print the defaults.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Email delivery log | Every email the platform sends goes through `sendEmail()` (`email-core.ts`), and every attempt — accepted, rejected, or never started — is now written to `public.email_delivery_log` (migration `20261123205911`) under a kind from the catalogue in `src/shared/email/emailKinds.ts`. `kind` is a required field of `sendEmail`, so an untagged send does not type-check under `deno check`. Bulk sends carry a `batchId` (`newsletter:<campaign>`, `publication:<article>`). Sensitive kinds (sign-in codes, e-sign codes, email-change codes, password resets) are stored without a preview and under their type label instead of their subject (the sign-in code email carries the code in its subject), and links are stripped from every preview. The Communication Centre History reads campaigns and the log together through `GET /communication/history/unified` (`communication-history-unified.ts`): one row per send, an email-type filter, and a recipients list with each outcome. The client profile's communication history shows that client's logged emails as read-only "Automated" rows: rows attributed to them through `client_id` (migration `20261123221000`; the birthday greeting passes it), plus unattributed rows sent to their own sign-in address, so a linked client on a shared mailbox sees their own emails and not the household's. Opening one shows the log's stored preview as its content (plain text, links removed, up to 400 characters); the email itself is not kept, sensitive kinds have no preview, and the backfilled publication and newsletter rows have none either, so the dialog says which. Publication and newsletter sends were backfilled from their KV tracking records (4,301 rows); every other kind starts from the day this shipped. "Sent" means the provider accepted the message, not that it reached the inbox: bounces after acceptance are not yet fed back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Admin design       | The admin wears the website's Navigator design (2026-11-22), matching the admin design canvases. `AdminLayout` puts `nw-admin-theme` on `<html>` while it is mounted, and `src/styles/admin-navigator.css` (loaded with the admin chunk only) hangs every rule off that class. It redefines Tailwind's colour scale (warm neutrals and navy ink, one violet, the website's status colours) and the shared components' theme variables, then gives Button, Input, Switch, Badge, Tabs, Card and Table the website's look by `data-slot`; a rule only overrides a component default that is still on the element, so colours a screen passes in are kept. `admin-ds.css` (the `ds-` classes) and the `--nw-*` tokens in `globals.css` are the Navigator values. Form controls (inputs, selects, textareas, checkboxes, radios, switch tracks) are outlined in the design system's `nw-control-border` (#8c8577, 3.66:1, WCAG 1.4.11), not the 1.6:1 hairline; Newsreader is for page and dialog titles only (section and card titles stay Inter, so a page never mixes the two at one rank). Client documents previewed and exported from the admin (`.pdf-page`, `.letter-page`, `[data-pdf-export-root]` and the other PDF roots) get the previous palette, font and corners back, so exported PDFs are unchanged. `AdminLayout.theme.test.tsx` pins the scoping.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Brand identity     | True North (2026-12-12): a compass mark (ink ring, violet north needle) and a Newsreader wordmark, from the Brand and Social Pack v1 in `brand-source/true-north-2026-12/`. It replaced the sail identity everywhere in one change: site, portal and admin (`Logo.tsx`, the loader's compass mark), every PDF drawn in the browser or the Edge Function, the Word letter, the email wordmark, the favicons and PWA icons, the Android and iOS icons and splash screens, the OG image, the 25 share cards and the newsletter template. Code reads every logo file and its proportions from `src/shared/brand/brandLogo.ts`; `npm run brand:assets` generates the files, and `brandLogo.test.ts` fails on any reference to a retired sail file. `vercel.json` redirects the retired files' addresses to their True North counterparts. The Corporate Identity logos in storage (used by the ROA PDF) were already the True North set, uploaded by the owner on 2026-12-11.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Ask Vasco          | One engine on the OpenAI Responses API (`vasco-engine.ts`), working in three places: the website (general information), the client portal (the client's own record plus general and advanced planning material) and the team's Ask Vasco in the admin (any client, book figures, tasks, calendar, practice overview, platform guide). What a place may read is set by the tools it is given, not by its prompt. The model is chosen from what the `OPENAI_API_KEY` account can serve, newest first, and can be pinned per place. Bespoke material is uploaded as Markdown into three libraries (General, Advanced, Team only) in AI Management. Book figures (assets under management, cover, by demographic) are one calculation shared by Reporting › Book insights and Vasco. Reporting › Opportunities and Vasco's "who should I call?" share a second one: screens over the book that name the clients worth a call and why (near retirement, thin or no life cover, no income protection, no retirement savings, nothing captured, applicants waiting). They describe the record and are not needs analyses. In the portal, each answer has an "Ask my adviser to look at this" button: a press puts a task on the To-Do board with the question, Vasco's answer and the client's note, and emails the client's adviser, or the practice mailbox when no adviser is assigned (on 2026-12-05 an active adviser could be found for 4 of 201 client profiles, so most requests arrive unassigned at the practice mailbox until advisers are assigned in Personnel › Client book). Not built yet: adviser and staff access to the team Vasco (platform admins only today), tools for the remaining modules, and a scheduled job for the daily book reading (it is recorded when the figures are first read each day). See [`architecture/ask-vasco.md`](architecture/ask-vasco.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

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
three typechecks (SPA, middleware, Deno), dependency-cruiser boundaries, unit
tests, coverage floors, and the production build. `e2e-smoke` is a required
check as well. The gates run as three parallel jobs (`static-checks`,
`vitest`, `backend-coverage`) and the required `quality-check` job collects
their results and decides; a superseded PR run is cancelled. Both required
checks take their Node version from `.nvmrc` (22). Vercel builds production on
its own project setting (24.x), which `.nvmrc` does not change.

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
  CI: a clean tree read 0 errors in a cloud session on 2026-12-06. Where the
  network blocks `jsr.io` (`403 host_not_allowed`) the check reports dozens of
  spurious `TS7006` implicit-`any` errors and, worse, checks query rows as
  `any`, so that result is not valid. The runbook says what to do then.
- **`tsconfig.typecheck.json` deliberately excludes the Edge Function source.**
  It runs under Deno with `jsr:`/`npm:` imports and Deno globals, and must be
  checked with `deno check`, not `tsc`.

## Deliberate fallbacks — do not "fix" these in passing

Each of these looks like a bug and is not. Removing one without meeting its
stated prerequisite has already caused a production outage once.

| Where                                          | The fallback                                                                                                                                                                                                                                             | Why it exists                                                                                                                                                                                                                                         | What must be true before removing it                                                                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/supabase/functions/server/cors-origin.ts` | When `NW_ALLOWED_ORIGINS` is unset, reflect the incoming browser origin and log a warning. A strict allow-list applies when it is set. Hand-built `Response`s (streams, downloads) read the same list via `corsResponseHeaders` rather than sending `*`. | Prevents a repeat of the 2026-04-18 CORS lockout. Auth, not CORS, is the authorization boundary.                                                                                                                                                      | Every real SPA origin is known and set in `NW_ALLOWED_ORIGINS`, and preflights pass from each one.                                                             |
| `supabase/config.toml`                         | `verify_jwt = false` on the function.                                                                                                                                                                                                                    | The function exposes anonymous health probes.                                                                                                                                                                                                         | Health probes move to an unauthenticated sibling function. Until then, **every sub-router must apply its own auth at mount time** — this is the real boundary. |
| `src/utils/supabase/info.tsx`                  | Hardcoded project ref and anon key fallback.                                                                                                                                                                                                             | Lets the SPA boot without local env vars.                                                                                                                                                                                                             | Vercel production and preview env vars are pinned and verified.                                                                                                |
| `src/supabase/functions/server/constants.ts`   | `SUPER_ADMIN_EMAIL` as a single const, alongside the `SUPER_ADMIN_EMAILS` allowlist.                                                                                                                                                                     | **Closed by decision, 2026-08-27 — do not remove.** Its two readers are a pre-auth exemption from the per-ACCOUNT login lockout (the per-IP limit still applies) and a singular owner lookup. Widening either to the allowlist would reduce security. | Nothing. Authorization goes through `isSuperAdminEmail()`; the pre-auth exemption stays narrow; the owner lookup stays singular.                               |
| `middleware.ts`                                | Kept free of imports from the SPA source tree.                                                                                                                                                                                                           | Importing SPA modules breaks the Vercel Edge build.                                                                                                                                                                                                   | Nothing — this is a permanent constraint of the Edge runtime.                                                                                                  |

## Standing constraints

- **The Edge Function is at its size limit. The next server feature needs the
  function split first.** A deploy uploads every module the function imports
  as source. Supabase refuses above 5 MB as it measures it, and the deploy
  stops earlier, at a guard of 4.25 MB of stripped source
  (`scripts/build/strip-edge-function.mjs`, which says why the guard cannot
  be raised again). On 2026-12-07 the payload was 4.246 MB, about 4 KB of
  room; removing 37 functions and constants that nothing imported took it to
  4.232 MB, about 18 KB of room. That is enough for a repair, not for a
  feature. On 2026-12-12 it was back within 1.3 KB of the guard; the audit
  trail's request recorder went in after 26 more functions and schemas that
  nothing referenced came out (`rateLimiter.ts`, `authLogger.ts`,
  `group-matcher.ts`, `common-schemas.ts`), which left about 4 KB of room. The same measurement now runs in the unit suite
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
  apart. `npm run typecheck:deno` checks both.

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
  is healthy — see [`runbooks/scheduled-jobs.md`](runbooks/scheduled-jobs.md).
- **`cron.job_run_details` and `net._http_response` are kept small on purpose.**
  Two migration-managed pg_cron jobs (`db-maintenance-*`, migration
  `20260913181044`) purge cron history past 7 days and vacuum both tables
  nightly. Before that, 1.9 GB of unpurged history and pg_net bloat was
  re-read by every health query and the weekly backup and depleted the disk IO
  budget — see [`INCIDENTS.md`](INCIDENTS.md) 2026-09-13. Do not `count(*)` or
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
  ([`INCIDENTS.md`](INCIDENTS.md) 2026-10-01). Articles now use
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
- **The Compliance admin module was rebuilt from scratch (2026-11-29, owner
  approved a prototype first).** It lives in
  `src/components/admin/modules/compliance/` with five tabs: Overview, RMCP,
  Registers, Legal and Form builder. Rules and types are pure functions in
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
    nothing to do. Limits, stated plainly:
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
- **Policy details have two write paths, on purpose.** The native path, the
  portal worker and the Review tab's template upload, stages a run that an
  adviser publishes. The portfolio table, the Integrations **Portfolio** tab's
  upload and the `/integrations/portfolio-table` endpoint an external agent
  calls, applies directly after its own preview or `dryRun`. Both publish
  through `publishSyncRun`, so locked fields hold, provenance is recorded in
  `integrationSyncHistory` (source `portfolio_table` for the second path) and
  client totals are recalculated the same way. Each agent has its own token,
  and the actor on its writes (`agent:<name>`) comes from that token, never
  from the request body. **External agent updates are automatic, by owner
  decision (2026-10-01):** they apply and the client's profile follows, with
  no further action or approval. That holds for an agent writing straight
  into the database too: a trigger marks the client's totals stale and a
  worker recalculates them (migrations `client_totals_refresh` and
  `client_totals_refresh_claims`). Do not route agent writes through the
  Review tab or add any review step without a new owner decision, and do not
  let either path write around `publishSyncRun` or take an agent's name from
  the body. A policy's PDF has two doors as well: the app's upload, and the
  intake an agent with no login uses (a file over HTTPS, or base64 in SQL).
  Both store through `replacePolicyDocumentForPolicy`; keep it that way rather
  than giving the intake its own write.
- **Every typed number goes through the two shared numeric inputs.**
  `NumberInputField` for plain numbers (what is typed shows as typed, no
  leading 0) and `CurrencyInputField` for rands (the comma every three digits
  and the "." for cents appear while typing, not after). This is an owner rule
  (2026-10-09) and ESLint enforces it: a native `type="number"` input, or the
  blur-time `formatCurrencyInput` / `cleanCurrencyInput` helpers in a
  component, fail lint. See [`GUIDELINES.md`](GUIDELINES.md) §8.3. Do not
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
  [`architecture/fna-wizards.md`](architecture/fna-wizards.md).
- **Investments have one goals model: "Goals", which is the Investment INA.**
  Advisers and clients see the investment analysis as "Goals" / "Investment
  Goals" (a goals analysis of discretionary needs, not a full FNA); the code,
  routes and KV keys keep the `investment-ina` name. The standalone Goal
  Planner (the old "Goals" dialog, `/goals` routes, `client_goals:` KV) was
  retired on 2026-11-24 because it kept a second list of goals with different
  maths. The "linked goal" marks on investment policies now come from the
  latest published goals analysis (`goalLinksByPolicyId`). Do not reintroduce
  a second goal store. The one planner goal left in production
  (`client_goals:8c4158a6-…`, "Education Fund") was not migrated; the KV row
  is kept, unread, until an adviser re-captures it in Goals.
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
- **Link previews read only the prerendered head.** WhatsApp, LinkedIn,
  Facebook, X, iMessage and Slack never run the SPA, so a page's share card is
  whatever `scripts/seo/seo-static-data.mjs` (`createStaticSeoHead`) wrote at
  build time. The card has its own text (`shareTitle`, `shareDescription`),
  separate from the 60/160-character search snippet, which in a chat read as
  sentences cut off mid-word; articles carry their whole headline and excerpt.
  Every public page has its own 1200×630 card under 300 KB (WhatsApp drops a
  bigger picture) in `public/brand-assets/share/`: the service pages' and the
  brand card come from the redesign canvas, the rest are drawn in the same two
  layouts by `scripts/seo/generate-share-images.mjs` (manual; re-run it when a
  page's hero copy changes). Article heroes go through Supabase Storage's image
  endpoint at 1200×630 (`format=origin`, about 100 KB) — a Pro-plan feature,
  billed per source image past 100 a month. Newsletter issues are prerendered
  too. An article or issue published after the last build has no prerender
  (publishing through the content pipeline does not rebuild the site), so
  `middleware.ts` gives link-preview user agents its tags from the public API
  (`src/middleware/share-meta.ts`); browsers are left alone. The edge port and
  the build must write the same tags: `share-meta-parity.test.ts`. WhatsApp
  caches a preview per URL, so a link shared before a fix keeps its old card
  for a while.
- **Tooling changes ship separately from runtime fixes.** New hooks, required
  scripts, CI checks and formatter sweeps change how every future change is
  made, and have blocked a hotfix before.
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

## Open operator items

These need dashboard or credential access. An agent can prepare and verify them
but cannot complete them.

| Item                                    | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Detail                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Backup secrets and first verified run   | **The largest open resilience gap.** `weekly-backup` has three legs and not one has ever executed: all three scheduled runs were green because every step skipped. Leg 1 needs `SUPABASE_DB_URL` (use the **session pooler** string on port 5432 — the direct host is IPv6-only and runners are IPv4). Leg 2 needs `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`. Leg 3 needs an Object Lock bucket and `NW_BACKUP_S3_BUCKET`. Closes when a dispatched run shows every leg `true` in its job summary — not before.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | [`runbooks/backup-and-restore.md`](runbooks/backup-and-restore.md)         |
| Two-factor auth on privileged accounts  | Two-factor is built and works, and it is opt-in. Nothing enforces it by role, and **no admin, super-admin or adviser account has it enabled** (1 of 193 users overall). One phished adviser password is currently enough. Enforcement needs a code change; enabling it on the existing privileged accounts does not. Verification is now bound to the sign-in that performed it (`2fa_sessions:{userId}`), so turning it on protects against a stolen password even while the owner is signed in elsewhere.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `security-2fa-routes.ts`, `auth-mw.ts`                                     |
| Super-admin / admin allowlists          | Super-admin and admin are granted by EMAIL (`SUPER_ADMIN_EMAILS`, `NW_ADMIN_EMAILS`), so every address listed — hardcoded or in those two Edge Function secrets — must already have an account. An address with none is a seat for whoever registers it first. The hardcoded set now holds only the owner; check both secrets for addresses with no account.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `constants.ts`                                                             |
| Legacy staff role backfill              | Two admins and one adviser carry their role only in `user_metadata`, which the server no longer reads for any role. The admins keep access only while `NW_ADMIN_EMAILS` lists them; the adviser resolves as a client. Run the personnel backfill (super-admin) so each gets `app_metadata.role`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `client-management-personnel-service.ts`                                   |
| `SUPER_ADMIN_PASSWORD` rotation         | Until the September 2026 auth review this one secret could reset any account's password through `/auth/ensure-dev-user`. Those routes are gone and it now only authenticates cron calls, but anyone who ever held it held the platform: rotate it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `cron-auth.ts`                                                             |
| Supabase password policy                | The leaked-password toggle is on and verified. Minimum length 12 and leaving "required characters" alone are operator assertions — Supabase auth config is not readable over the API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Archived ledger § 3.6                                                      |
| `NW_ALLOWED_ORIGINS`                    | Set it deliberately once every origin is known; until then the permissive fallback above is load-bearing. The store app's two origins need not be listed: the code adds them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Archived ledger § 3.2                                                      |
| Social automation — cron jobs           | Open until `supabase/cron/social-automation-jobs.sql` is run after the `/social-assets` Edge Function deploys, and query C shows both paths answering 200.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `runbooks/social-automation.md`                                            |
| Social automation — X channel in Buffer | Open until the X account is connected in Buffer (third channel slot). The scheduling routine skips X until then.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `runbooks/social-automation.md`                                            |
| Social automation — Routines            | Open until the two weekly Routines (Sat 04:00 UTC generate, Sun 14:00 UTC schedule; connectors Buffer + Supabase) exist on the Claude and/or ChatGPT side. The playbooks they read are seeded by the migration.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `runbooks/social-automation.md`                                            |
| Password Manager — AI bridge            | Rebuilt 2026-11-24 as a sidebar module (Practice → Password Manager) around services, logins and plain-English skills, exposed to outside agents (Claude, ChatGPT) over MCP at `/mcp/password-vault`. Navigate Wealth is a built-in service whose logins carry the platform map. Open until the owner adds the Navigate Wealth platform account agents sign in with, writes the first skills and connects the first agent. Super admins open it without two-factor; the code step in `vault-unlock.ts` is dormant. The broker-operations backend (`broker-ops-*.ts`) no longer has a screen and holds no data: remove it or give it one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `runbooks/password-manager.md`                                             |
| Policy document intake — agents         | Live (2026-10-01). Migration `policy_document_intake` was run by the owner in the SQL editor, because the connector's approval prompt for SQL containing DELETE kept timing out, and recorded as `20261001120000`. That approval was for the install only. An agent that can make an HTTPS request uploads the PDF whole to `POST /policy-document-intake/upload` with its own agent token (a super admin issues one in the Portfolio tab), and it is normally stored in the same request. An agent with only the connector uses `policy_document_intake_submit(…)`, or `put_part` then submit; base64 rarely fits one statement, which is how the update bot was left with three short pieces under `agra678002-statement-2026-10-01`. Those are not a whole file: the worker refuses a PDF with no `%%EOF`, and an upload under that key clears them and submits its own file whole. Open until the first real hand-over reads `processed`.                                                                                                                                                                                                                                                           | `runbooks/policy-document-intake.md`                                       |
| SubQ — second AI provider               | Built, off by default, and verified live on 2026-12-02 (structured JSON and PDF input both answered by SubQ). SubQ accepts no `temperature` but 1 and counts reasoning against `max_tokens`, so its requests omit the first and add headroom to the second. `callResponses` sends any model id starting `subq-` (e.g. `subq-savant-1.4`) to SubQ's OpenAI-compatible API and falls back to OpenAI on any failure, a missing key included. Two features can opt in, one secret each: the client document summariser (`OPENAI_SUMMARY_MODEL`) and the RoA module conversation (`OPENAI_ROA_MODEL`). Open until the owner saves `SUBQ_API_KEY` as an Edge Function secret and sets one of those to a SubQ id. Clearing it rolls back. Nothing else reaches SubQ: the bare Chat Completions callers have no fallback and must stay on OpenAI.                                                                                                                                                                                                                                                                                                                                                               | `ai-model-config.ts`                                                       |
| Will builder — Claude key               | Built: `POST /wills/drafts` stores a signed-in admin's answers in the `wills` table and drafts the will after the response; `GET /wills/drafts/:id` reads how it ended, and `GET /wills/drafts/:id/preview.pdf` is the will laid out to print, marked as a draft. A will with a letter the PDF's typeface lacks (the Tshivenda ṱ, ḓ, ḽ, ṋ, ṅ) is refused with `WILL_NOT_PRINTABLE` rather than printed wrongly, until the issue slice embeds a fuller typeface. No client can reach either until the portal slice (`ROADMAP.md` §9d). Without the key a draft ends as `failed` with `AI_NOT_CONFIGURED`. Open until the owner saves `ANTHROPIC_API_KEY` as an Edge Function secret in the Supabase dashboard, and a signed-in admin's `POST /functions/v1/wills/drafting/check` answers `{ "ready": true }`. That request asks the model one fixed question about nobody, in the form a drafting request takes, so it proves the key, the model id and the request options together. Without the key it answers 503 `AI_NOT_CONFIGURED` and sends nothing. The model is `claude-opus-5-5` unless `WILLS_CLAUDE_MODEL` names another; an id the account cannot serve answers 502 `AI_MODEL_UNAVAILABLE`. | `src/supabase/functions/wills/claude.ts`                                   |
| Push notifications — Firebase secrets   | Built and switched off (slice 1 of 5). Open until the owner registers a Web app and a Web Push certificate in the Firebase project `navigate-wealth-app`, downloads a service account key, and sets `NW_FCM_SERVICE_ACCOUNT_JSON` and `NW_FCM_WEB_CONFIG` as Edge Function secrets; a signed-in user's `GET /functions/v1/notifications/push/config` then answers `enabled: true`. Until then every send is logged as `not_configured` and nothing fails.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | [`architecture/push-notifications.md`](architecture/push-notifications.md) |
| Portfolio table — external agent        | Live and deployed. Each outside agent gets its own token: a super admin issues it under Integrations → Portfolio → Endpoint for external agents → Agent tokens, and the agent's name is recorded on every write it makes (a name in the body cannot change it). The original shared Vault token was carried over as the agent `shared` (migration `portfolio_agent_tokens`, applied). Open until the owner issues each bot (Grok/ChatGPT) its own token, sees its first dry run answer 200, and revokes `shared`. Run every bot every few hours, not every few minutes: the known debt below says why.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `runbooks/portfolio-table.md`                                              |

### In place, and changed only by an operator

Nothing here is waiting to be done. These are recorded because an agent cannot
change them: each lives in a dashboard, a secret or a routine outside the
repository.

| Item                              | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Detail                              |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Newsletter intake — Routine       | Live from 2026-11-28. A Claude routine, "The Wealth Compass — monthly newsletter", runs on the 27th of each month at 07:41 SAST with the `newsletter-monthly-generate` skill. It researches the month, writes the issue into the newsletter template, renders it and submits it on the HTTPS path (`npm run newsletter:submit`, token from Vault `navigatewealth_newsletter_intake_token`). The result is a draft awaiting admin approval. It steers by the KV row `editorial_brief:newsletter` and stops if the month already has an issue. The September to November 2026 issues came from an earlier routine, which the owner is switching off. Admins can still upload a PDF by hand.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `runbooks/newsletter-intake.md`     |
| Newsletter website archive        | Live. Published newsletters appear at Resources → Newsletters and at `/resources/newsletter/<slug>`. The public bucket `make-91ed8379-newsletters-public` is created lazily on the first publish — no operator step. Two public read routes were added, so `quality/baselines/route-auth-baseline` rose 129 → 131.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `runbooks/newsletter-intake.md`     |
| Agent updates — profile totals    | Live and verified (2026-10-01). Migrations `client_totals_refresh` (`20261001105937`) and `client_totals_refresh_claims` (`20261001122441`) applied; the worker deployed with #399. Owner decision: an external agent's update applies automatically and the client's profile follows. A write straight into the database (the update bot, through the connector) marks the client's totals stale and a worker recalculates them within seconds, one client at a time under a claim, storing them only while the policies it totalled are unchanged. A failure is recorded and retried after a back-off, never reported done. The one-off recalculation of all 4 clients with policies ran at 13:18 UTC, right after the deploy, with no failures; AGRA678002's profile now reads 569,366.18, matching the policy. If a client stays stale or shows a `last_error`, start with the runbook.                                                                                                                                                                                                                                                                                   | `runbooks/client-totals-refresh.md` |
| Ask Vasco — OpenAI key and model  | Vasco uses the `OPENAI_API_KEY` Edge Function secret. Replacing the key is a dashboard action (Project → Edge Functions → Secrets); nothing in the code names a key. Vasco then picks the newest model that key can serve, shown per place in AI Management › Overview. To hold a place on a cheaper or specific model, set `OPENAI_VASCO_PUBLIC_MODEL`, `OPENAI_VASCO_PORTAL_MODEL` or `OPENAI_VASCO_TEAM_MODEL`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Document summaries — OpenAI model | The client Documents › Activity timeline summaries go through the OpenAI Responses API (`client-document-summaries-ai.ts`), on the first model in `SUMMARY_MODEL_PREFERENCES` that the `OPENAI_API_KEY` account serves: `gpt-6.2-sol` since 2026-12-10, at low reasoning effort, the same model Ask Vasco ranks first. Older entries still name the model that wrote them (`gpt-4o` before then); a super admin can rewrite one on the new model with its refresh button. GPT-5 and later refuse `temperature`, which is why `isResponsesOnlyModel` covers every generation from 5 up. Each entry records the model that answered, so an entry naming `gpt-4o` after that date means the Responses call failed and the Chat Completions fallback answered: look for `Responses API failed` in the function logs. To pin a model, set `OPENAI_SUMMARY_MODEL`; clearing it restores the ranking. A PDF that needs a password to open is never sent (the provider rejects the whole request for one); the entry names it, and filing an unlocked copy then regenerating reads it. One encrypted only against printing or copying opens without a password and is read as normal. |

## Open security follow-ups

The June 2026 audit's P0/Critical findings were remediated in the August
migrations. These follow-ups from the same audit were **not**, and are recorded
here so the archive banner is not mistaken for an all-clear. Detail and finding
IDs: [`archive/2026-06-security-audit.md`](archive/2026-06-security-audit.md).

| Finding        | What is still open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H-5 (rotation) | **Owner action.** When no platform signing certificate is provisioned in the environment, `esign-pdf-protect.ts` falls back to storing the private key and its passphrase in KV — application-readable storage. The code logs a warning when it takes that path. Provision the certificate and rotate the key to close it.                                                                                                                                                                                                                                                                                                               |
| H-3 / H-4      | **Closed.** The limiter is atomic (RPC, migration 20260821210412) and fails closed, and OTP brute-force is bounded by `esign-rate-limit.ts`. The remaining half — that the login and password-reset limits sat BESIDE the auth path rather than in it, so a caller could skip them entirely — is closed by `POST /auth/login` and `POST /auth/password-reset`.                                                                                                                                                                                                                                                                           |
| H-6 / H-9      | **Closed.** Download, audit, document and certificate reads use `requireOwnedEnvelope` (S6); the attachment LIST (`GET /esign/envelopes/:id/attachments`) was the last one that authenticated and then ignored the answer, and now checks envelope ownership too.                                                                                                                                                                                                                                                                                                                                                                        |
| H-11           | **Closed.** Content-type-aware body ceiling in `create-app.ts` (2 MB JSON / 55 MB upload, with a named exception for transcription's base64 audio), enforced ahead of every route.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| M-7            | XSS sink hardening                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| M-12           | Idempotency body caching                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| —              | `POST /requests/:id/submit` has never existed server-side; the client-facing request completion flow 404s on submit. Needs a product decision, not just a fix.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| GHSA-86w9      | **Accepted by the owner, 2026-10-02.** `node-forge` (via `@signpdf/signer-p12`) has a high advisory in RSA signature _verification_, no fixed release; `esign-pdf-protect.ts` only signs, so it is unreachable. `npm-audit-baseline` was 0 → 2; **floor back to 0 on 2026-11-13** now that `node-forge` 1.4.3 is locked and `npm audit` reports no high/critical (#472, #411). Still open: the edge import `esign-pdf-protect.ts` pins `npm:node-forge@1.4.0`; move it to 1.4.3 only with a Deno signing check, since it runs the e-signature path.                                                                                      |
| GHSA-hq66      | **Avoided, 2026-10-09.** `pdfjs-dist` from 5.6.83 up to 6.2.108 can run arbitrary JavaScript when a malicious PDF is opened; the admin e-sign viewer opens uploaded PDFs. The grouped Dependabot bump to 5.7.284 was declined: `package.json` holds `~5.5.207` (unaffected) and `.github/dependabot.yml` ignores the affected range. The way forward is the deliberate move to 6.2.108+, a major with its own API changes.                                                                                                                                                                                                               |
| GHSA-fc5q      | **Floor raised, 2026-11-17.** A ReDoS in `picomatch` <=4.0.7 (every release; no fix exists). It reaches the tree only through dev/build tooling — vite, vitest, typescript-eslint, lint-staged — so nothing shipped can hit it. `npm-audit-baseline` 0 → 13 (one advisory counted through 13 packages). **Floor back to 0 on 2026-12-06:** `npm audit` no longer reports it for the locked picomatch 4.0.4, and reports nothing else at any severity once the `glob` override below is in.                                                                                                                                               |
| GHSA-c6wh      | **Fixed, 2026-12-06.** `glob` <=14.0.5 ignores an absolute `ignore` pattern when the working directory's path contains braces. It reached the tree only through `exceljs` 4.4.0 (its `archiver` and `unzipper` dependencies; `exceljs` has had no release since 2023) and was reported as six moderate findings. The browser loads `exceljs`'s prebuilt bundle and never runs that code; only the unit tests load the Node build. `package.json` `overrides` now pins `glob` to `^14.0.7` for the whole tree, where `exceljs` is its only user. If another package ever needs an older `glob`, scope the override rather than remove it. |
| GHSA-2756      | **Fixed, 2026-12-10.** A zip-slip file write in `unzipper` <=0.12.3, published this week and reported as two high findings (`unzipper`, and `exceljs` 4.4.0 which depends on it). Only `exceljs`'s streaming workbook reader uses `unzipper`, and nothing here calls that reader: the app writes workbooks and reads them with `xlsx.load`. `package.json` `overrides` pins `exceljs`'s `unzipper` to `^0.12.5`, the first fixed line; the reader was checked against it. `npm audit` is clean at every severity again.                                                                                                                  |

### Closed by the September 2026 auth review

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

### Found by the September 2026 auth review, still open

Code, deliberately deferred:

- **Saved signatures are keyed on email alone** (`esign:signer-profile:<email>`),
  so anyone holding a signer token for an envelope addressed to that email is
  shown the signature adopted on another firm's envelope. With the sender side
  staff-only and one firm, only an admin can create that envelope today; key it
  by firm before a second firm is onboarded.
- **Signer tokens have no TTL of their own** (audit L-9, partly closed): envelope
  expiry and rotation after submit or reminder bound the main flows, but the
  download, saved-signature, pause and KBA routes accept a token without an
  active-state check.
- **`GET /newsletter/unsubscribe?email=` opts out any address.** It is
  rate-limited and only ever unsubscribes, but needs a per-recipient token like
  the newsletter-studio one-click route. Welcome emails already sent carry
  email-only links, so tokenless requests need a confirm-by-email step rather
  than a hard refusal — a POPIA opt-out must keep working.
- **`GET /requests/:id` returns the whole internal record** to anyone with the
  id. The id is now unguessable; the response should shrink to what the public
  completion page needs, which is part of the open product decision on that
  flow (the page is broken anyway: it reads `data.request` and posts to a
  `/submit` route that has never existed).
- **Clients cannot open their own envelopes.** The client history reads use
  `requireOwnedEnvelope`, whose firm scope is the client's own user id, so a
  client's download, audit, document and certificate reads 404. Not a leak —
  a missing feature that needs a signer- or client-scoped read.

Larger or operator work:

- **Custom 2FA does not cover GoTrue itself.** Anyone holding a password can
  still call GoTrue directly — password sign-in with the public anon key
  (skipping `/auth/login`'s lockout; only GoTrue's own per-IP limit applies, and
  there is no CAPTCHA) and `updateUser({ password })` from an unverified
  session. The Edge Function refuses that session everything until its code
  passes, but the account's password can be changed. The fix is Supabase's
  native MFA (AAL2) plus Auth CAPTCHA, an operator and design change.
- Per-module admin permissions are enforced only in the SPA (the server checks
  them for personnel and newsletter-studio); the Locked module's access code is
  checked only in the browser; the POPIA/FAIS terms flag and the approved-client
  gate are client-editable or browser-only; `detectSessionInUrl` accepts tokens
  on any page.
- Database: `anon`/`authenticated` still hold table grants on six legacy
  tables the SPA never uses (PostgREST writes), default privileges leave new
  functions executable by those roles, and the message-attachment bucket
  `make-91ed8379-communication` is public. Each is a production write that
  needs owner confirmation.
- The weekly social routines connect as `postgres` while reading web content;
  give them a narrow role.

### Closed by the pre-launch security pass

Not from the June audit — found by re-reading the app against a
launch-readiness checklist, and fixed in the same change:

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

| Item                   | Decision                                 | Compensating control                                                                                                                                                                                                                                                | Residual risk                                                                                                                                      |
| ---------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Staging project        | Not affordable                           | Vercel previews; `quality-check` and `e2e-smoke` both required                                                                                                                                                                                                      | Migrations reach production with no prior run                                                                                                      |
| Point-in-Time Recovery | Declined at ~$100/mo for 7-day retention | Supabase daily backup (7-day). A weekly off-vendor dump with a restore check, a weekly Storage archive and an Object Lock copy are built but **have never run**: every leg is skipped until its secrets are set (see "Backup secrets and first verified run" above) | RPO up to 24 hours: a failure at 23:00 can lose that day's work. The compensating controls raise the disaster floor; they do not narrow the window |

Everything else is achievable at no additional cost, so anything else still open
is work not yet done, not budget.

## Known debt, tracked not blocking

- **Estate Planning reads purchase prices from Assets & liabilities.**
  Advisers can record the purchase price on a property, investment or
  business interest. Reopen the analysis to load the change. The report
  flags eligible assets that still have neither a purchase price nor a
  recorded gain (see `assetsWithUnknownGain`).

- **Legal PDFs use the Navigator layout (2026-11-23); the download is still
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

- **Company facts live in one place; the copies outside the code were
  reconciled on 2026-10-18.** Address (First Floor, Milestone Place Block A,
  25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157), phone, `info@` as
  the only mailbox, office hours 08:30–16:30, English and Afrikaans, in-person
  or online meetings, and tax through Profin Accounting are in
  `src/config/companyFacts.ts` (owner-confirmed, October 2026). Three copies are
  data, not code:
  - **Ask Vasco prompt: republished.** `ai:prompt:vasco-public:public:active`
    and `:draft` now hold the code seed. The previous prompt, which was the
    untouched old seed, is kept as a version, so the admin AI prompt editor
    can roll back to it.
  - **E-sign platform certificate: retired, replacement pending.** The
    certificate from 2026-02-25 (serial `01c959c39a345859c3`) carried the old
    organisation name and city. Its Vault and KV copies now have `expiresAt`
    2026-10-18; the original date is kept in `originalExpiresAt`. The next
    envelope completion generates a replacement with the Pretoria subject and
    stores it in Vault. This generation path was checked locally under Deno
    2.8.1 on 2026-10-18: a key in about 0.4 s, the right subject, and a sealed
    PDF. Completions are rare (the last was in May 2026), so confirm the first
    one logs "Platform signing certificate generated". To undo before then,
    set `expiresAt` back to `originalExpiresAt` in both copies.
  - **Articles: left as they are.** Some published articles say "our team of
    experienced financial advisors" or carry the "Navigate Wealth Editorial
    Team" byline. The owner decided not to change them.

  The admin Publications → Settings "Press Page Stats" panel and
  `/publications/press/{config,stats}` are no longer read and can be removed.

- **The Edge Function source is still mostly flat** (440+ files in one
  directory), organised by filename prefix. `advice-engine/`, `honeycomb/` (since
  removed) and `social/` were the first prefixes moved into folders (2026-10-08), alongside
  the older `locked/`, `quote-verticals/` and `repositories/`. Split one prefix
  per PR, lowest fan-in first; `esign-*`, `integrations-*` and `client-*` have
  the most inbound imports and test paths and are the expensive ones. See
  [`ROADMAP.md`](ROADMAP.md).
- **E-sign: how it is held together (November 2026 refinement).** Sending,
  signing and the signed PDF work end to end and are pinned by
  `esign-round-trip.e2e.test.ts`, which drives the wizard's and the signer
  client's real request bodies through the real routes, checks what the next
  signer is shown, and reads the burned PDF back (see `INCIDENTS.md`,
  2026-11-17). The field editor waits for a successful save before sending
  and offers a discard choice on a failed save when leaving. It serialises
  writes so that a slow earlier save cannot replace a later edit. Two rules
  live in shared code; change them there, not in a
  renderer or route:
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

- **KV-first data access.** Large parts of the domain still read and write the
  KV table with the service-role key, bypassing row-level security. The
  `kv-direct-access` ratchet holds the line while it is migrated.
- **A provider/product policy book is built from a whole-namespace read.**
  `listPoliciesForProviderCategory` reads every `policies:client:*` row and
  filters in the isolate. The Review path's policy index has always done this;
  the portfolio table now does it on every call, including the calls a
  scheduled agent makes unattended. The cost is negligible at today's book
  size and grows with every client's policies, so keep an agent's cadence in
  hours rather than minutes. It goes away with the `policies` move to Postgres
  ([`ROADMAP.md`](ROADMAP.md) §6 and §9a).
- **Tracked asset weight, and the clone size behind it.** `src/assets` holds
  Figma exports at camera resolution. The build never serves them —
  `figmaAssetResolver` prefers a generated `.webp`, then a committed
  `.webp`/`.avif`/`.jpg` sibling, and only falls through to the original — but
  they are tracked, so every clone and CI checkout pays for them.
  `src/__tests__/tracked-file-size.test.ts` now stops the pile growing: a hard
  ceiling on any tracked file, and a 2 MB cap on anything **new** under
  `src/assets/` or `public/`, with today's oversized files listed explicitly in
  a grandfather set that may only shrink. Reclaiming the weight already in
  history is a separate decision — it means a `git filter-repo` rewrite and a
  one-time re-clone for every collaborator, and it has not been done.

- **Error monitoring is in-house.** The admin Issues module is the app's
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

- **What is left after an FNA's lifecycle was made whole.** Every type now
  lists, opens, publishes, unpublishes and deletes through a real route (see
  [`architecture/fna-wizards.md`](architecture/fna-wizards.md)). To reopen
  an accepted, uncalculated client intake, use **View → Resume draft** on
  the client's list. This restores the original answers. Adviser changes
  made in the wizard are not saved in the intake. Still open:
  - "Delete" means two things: on a Risk FNA it archives (the record is kept,
    off the list); on the other five it removes the record.
  - Four Risk and four Retirement intake drafts made before 2026-10-10 are on
    no client's FNA list, because the intake did not list them then. They are
    invisible until a one-off backfill adds them.

- **Coverage floors are low.** They prevent regression; they do not indicate
  good coverage. Report the SPA and backend figures as two separate numbers.

- **Admin screens wait ~2 s per Edge Function call, and the size of the
  function is most of it.** Measured 2026-10-11
  ([`edge-function-latency.md`](runbooks/edge-function-latency.md), corrected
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
- **A client profile never opens on old data (owner's rule, 2026-10-12).**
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
