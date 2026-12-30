# Incident Log

Append-only. Add an entry for every regression, near miss, and confusing
cleanup event a future maintainer could repeat. Newest first.

Each entry should carry: what happened, why it was not caught, and the lesson
that changes behaviour next time. An entry without a lesson is just a story.

> Entries before 2026-09 were lifted verbatim from the former
> `docs/PRODUCTION-READINESS.md` Section 6, now archived at
> [`archive/production-readiness-ledger-2026.md`](archive/production-readiness-ledger-2026.md).

---

### 2026-12-29 - The Installed App Lost Every Link To The Website

- **What was wrong:** a phone hands the installed app each link to `www`. The app sent
  every public page to Log in or to the dashboard, so somebody who pressed a link to
  the contact page ended there, and nothing said why (issue #671). An article link
  opened a window whose button led to the address without `www`. While the app was
  open, no link was followed at all, not even one to sign a document: the browser
  leaves that to the page, and the page did not listen.
- **Why it was not caught:** the tests drew the redirect alone and said that it fires.
  None began with a link and asked where the person ends up. The manifest's
  `launch_handler` was chosen for the icon, so that a tap on it does not reload a
  half-filled form (#208). Its other half, the links, was never written.
- **Fix:** the app shows a public page that was asked for, with a bar that leads to the
  portal and out to the browser (`WebsiteInApp.tsx`), and it follows a link that
  arrives while it is open (`launchedLinks.ts`). "Home" still leads to the portal.
  Tried in Chrome on a computer, with the app really installed; not on a phone.
- **Lesson:** an app that takes over an address must also keep what the address
  promises. Begin a test at the link and look where it ends. An option in the manifest
  that leaves work to the page belongs in one change with the code that does it.

### 2026-12-29 - Links In Emails Led To An Address Nobody Answered

- **What was wrong:** `navigatewealth.co` without `www` had stopped answering, and
  nobody knew. Article emails since June, the newsletter's button and email templates
  stored before then named that address, so their buttons led to an error page.
- **Why it was not caught:** the address depends on the domain's DNS and on Vercel's
  list of domains, and no check looks at either. The tests said that the links were
  spelled as intended.
- **Also found:** the steps in the runbook that would bring it back had never been
  tried. In a browser, with the rules of that day, every script of an article page ran
  twice, once from each address.
- **Fix:** the server looks at the address before it puts it into an article email
  (`article-link-origin.ts`), every other link in an email names `www`, a rule test
  keeps it that way, and `vercel.json` serves the scripts on both addresses. The DNS is
  the owner's to change: [`runbooks/deployment.md`](runbooks/deployment.md).
- **Lesson:** a link that is sent out lives for years. Name an address the repository
  deploys, or look at the other one right before sending. And try an operator's
  instruction before handing it over.

### 2026-12-28 - The Unsaved Changes Question Did Not Open Again After A Refused Save

- **What was wrong:** `useUnsavedChangesGuard` opened its question when the
  router's blocker turned to "blocked". A refused "Save & Leave" sets the blocker
  back. When the next attempt to leave came before React had redrawn, the hook
  read "blocked" both times and the question stayed closed. Every link was then
  blocked, with nothing on the screen to say why.
- **Why it was not caught:** a person hardly ever clicks that fast, but a test
  does. The one for the AI Management instructions (#996) makes that second
  attempt. It passed wherever React drew first, then failed the required check of
  a pull request that does not touch the screen (#999). The hook's own test mocks
  the router with a blocker that never changes.
- **Fix:** the hook also watches where the blocked attempt was going, which is a
  new object every time. `useUnsavedChangesGuard.router.test.tsx` makes the second
  attempt before the redraw with the real router, and always fails without it.
- **Lesson:** code that waits for a state misses a second event that finds the
  same state, so watch what is new about the event. And a test that fails now and
  then on code nobody changed can be right: find the cause before running it
  again.

### 2026-12-27 - Ask Vasco Stopped In The Middle Of An Answer And The Log Called It A Success

- **What was wrong:** Vasco searches the library before it answers and again for
  every lookup it makes while writing. Each search read and parsed the vectors of
  all passages again, about 22 MB of JSON. A few searches used up the two seconds
  of CPU that an Edge Function worker is given, and Supabase stopped the worker
  while the answer was on its way.
- **Why it was not caught:** a streamed answer is logged as a `200` when it
  begins. The end is a separate line, "CPU Time exceeded", which names no route,
  so issue #598 had listed it as untraced since 3 December. The tests search a
  library of a few passages. The real one grows with every article the firm
  publishes.
- **Fix:** the vectors are read once per worker and kept as numbers
  (`vasco-library-vectors.ts`). A source is read again as soon as it has been
  indexed again. `vasco-rag-search.contract.test.ts` counts the reads.
- **Lesson:** a `200` on a streamed response only says that it began, so look at
  the shutdown reasons too. Whatever a request reads in full has to be measured
  at the size it has in production.

### 2026-12-27 - The Server's Own Log Lines Never Reached The Logs

- **What was wrong:** `stderr-logger.ts` wrote every line to `Deno.stderr`.
  Supabase keeps only what a function writes through `console`, so nothing the
  server's 2,280 log calls said could be read in production. The function logs
  held a function starting and stopping, and little else.
- **What it cost:** STATUS and five runbooks sent people to those logs. An agent
  that had lost its sign-in (the next entry) was refused on every call for a day
  without a trace.
- **Why it was not caught:** the write sat in a `try` that hid any failure, a
  local run prints stderr in the terminal, and an empty log looks like a quiet
  day.
- **Fix:** errors and warnings go through `console.error` and `console.warn`.
  Ordinary notes are written only while the secret `NW_LOG_LEVEL` is `info`,
  because Supabase drops lines past 100 in ten seconds. Now that the lines can be
  read, the logger hides email addresses, phone numbers, identity numbers and
  file names, and the calls that named a client no longer do.
  `stderr-logger.test.ts` pins both.
- **Lesson:** a log, an alert or a report is not working until someone has seen
  one line of it in the place where it will be read. After the deploy, cause a
  line and look for it.

### 2026-12-27 - An Outside Agent Lost The Agent Hub After 30 Days While The Screen Said It Was Connected

- **What was wrong:** signing in gave the agent a token for at most 30 days and
  no way to renew it. After that every call was refused, while **Agents** went on
  showing the connection as active until its own end date, months later.
- **What it broke:** one agent stopped on 26 December. A second would have
  stopped on the 28th.
- **Why it was not caught:** the tests signed in and called at once, so no test
  ever stood on day 31. The refusals were ordinary notes in a log nobody could
  read (the entry above).
- **Fix:** the sign-in now also gives a renewal that lasts as long as the
  connection and works only with the agent's own secret. Pausing or
  disconnecting ends it. **Agents** shows when a sign-in has ended and what to
  do. An agent that signed in before this fix has to sign in once more.
  `agent-sign-in-renewal.contract.test.ts` moves the clock past each end.
- **Lesson:** whatever expires needs a test that stands after the end, and the
  screen has to show the end that comes first.

### 2026-12-27 - Applicants Could Be Found For A To-Do Card But Never Linked

- **What was wrong:** from 24 December the server offered applicants under
  "Link client", as the owner had chosen, but `set_task_client` in the database
  still asked for an active or approved account. It refused every applicant, who
  are nearly everyone on the client list. The screen said "Refresh the task", and
  a card made with a client already known was made without its link.
- **Why it was not caught:** the rule was written twice, in `task-client.ts` and
  in SQL, and only the first was changed. Every test answered for the database
  with a stand-in that always said yes. Nobody linked an applicant on the live
  site before it was called done.
- **How it was found:** the owner asked again, twice, and was twice told that it
  worked, from reading the code. It showed when real cards were about to be linked.
- **Fix:** the function now leaves out only people who are closed, suspended,
  deleted or declined. `quality/task-client-link.test.mjs` asks the real function,
  in an in-memory PostgreSQL.
- **Lesson:** when someone asks again for a thing already shipped, do it once on
  the live system before answering. A test with a stand-in database says nothing
  about a rule that the database holds.

### 2026-12-27 - Reads Stopped At 1,000 Rows And Nothing Said So

- **What was wrong:** the data API returns at most 1,000 rows for one request,
  with no error and nothing on the answer to show it was cut. `kv.getByPrefix`
  asked once and took that for everything. Supabase Auth does the same with
  accounts: `listUsers()` without arguments returns the newest 50.
- **What it broke:** the nightly cleanup checked the first 1,000 audit entries
  only. The security statistics counted from the 1,000 oldest sign-in events, so
  "last 24 hours" had read zero since March. The three super admin profile
  routes answered "Super admin not found", because that account is one of the
  oldest, and an older account's email address could not be confirmed.
- **Found with it:** the ten-minute check for interrupted article emails read
  every tracking row ever written, then asked again for each article. That was a
  third of all requests to the database. The article email report did the same
  each time an admin opened it.
- **Why it was not caught:** a cut answer looks like a complete one, the key
  families passed 1,000 one at a time, and every test double returned all the
  rows it held.
- **Fix:** `kv_store.tsx` asks again until it has every match, and
  `kv-store-paging.test.ts` holds it to that with a stand-in that cuts its
  answers as production does. Account lookups go through
  `auth-admin-list-users.ts`. The check for interrupted emails asks the database
  for undelivered rows only.
- **Lesson:** a test double has to keep the limits of the thing it stands in
  for. A direct table query is still cut at 1,000, so page it, or filter it until
  it cannot match that many.

### 2026-12-26 - The Hosted Provider Portal Job Stored Its Recordings Where Anyone Could Download Them

- **What was wrong:** from May 2026 the job recorded each session in a
  provider's portal and kept the recording for 7 days as a GitHub artifact. Its
  log named clients and policies. This repository is public, so both could be
  read by anyone with a GitHub account. When it became public is not known here.
- **What is left:** nothing. The job last ran on 5 September, and no recording
  or log of its 84 runs can be downloaded any more. Whether anyone downloaded one
  earlier cannot be seen.
- **Why it was not caught:** the recordings were added to find faults, and the
  guide told people to download them. Nobody asked who else could.
- **Fix:** the hosted job records and stores nothing, and prints one fixed line
  when it fails. Progress, errors and the live screen are on the job in Navigate
  Wealth. A recording can still be made on your own computer.
  `providerPortalWorkflow.test.ts` pins this. Every other workflow was read the
  same day, and none stores or prints client data.
- **Lesson:** the entry below was found first, and this one only by asking the
  same question of every other workflow. When one job turns out to publish
  something, check them all before closing it.

### 2026-12-26 - The Weekly Backup Would Have Published The Client Database (Near Miss)

- **What was wrong:** the job kept its database dump and every stored document
  as a GitHub artifact, unencrypted, for 90 days. This repository is public, so
  anyone with a GitHub account could have downloaded them. Nothing leaked: the
  job's secrets were never added, so it never made a backup.
- **Also found,** by running the job's own steps against throwaway databases:
  the log could name clients (file names in errors, and the scratch database's
  own log, which GitHub prints at the end and which quotes a row that will not
  load), and the restore rehearsal asked for TLS from a database that has none,
  so the first real run would have failed.
- **Why it was not caught:** the job's comments weighed who could delete the
  artifact, never who could download it. The open item in `STATUS.md` asked for
  the secrets to be added, which was the step that would have leaked. Every run
  so far skipped every step, so nothing in it had been tried.
- **Fix:** files are encrypted to the owner's key before they are stored, the job
  reads no data without that key, and `backupEncryption.test.ts` pins both, along
  with what the log may say.
- **Lesson:** in a public repository, ask of every workflow who can read what it
  stores and prints. Run a job that is waiting for its secrets against stand-ins
  before asking for the secrets.

### 2026-12-24 - Supabase Refuses Two In Three Deploys Of The Main Function, And Our First Explanation Was Wrong

- **Symptom:** #909 replaced the PDF library that the entry below blames for
  the refused deploys. Its own deploy was then refused on all six attempts with
  the same `500 {"message":"Function deploy failed due to an internal error"}`,
  and went through on the second attempt of a re-run.
- **What the logs show.** Every deploy log since 27 September was read: about
  460 of 660 attempts to deploy `make-server-91ed8379` were refused, in every
  week and whatever had changed (424 of 623 before #904, 38 of 41 since). The
  seven smaller functions, deployed by the same job minutes later, had 188 real
  deploys and no refusal at all.
- **Cause:** not the time of day, not one change and not the PDF library. It is
  something only the main function has, and its size is the likely reason. It
  uploads about 700 files, 4.06 MB, and `--use-api` leaves the bundling to
  Supabase, which documents 5 MB as the limit for that and 20 MB for a function
  bundled locally by its CLI. Supabase gives no reason with its 500, so this is
  not proven. Why this day was worse than others is not known.
- **Still open:** six attempts and a re-run get most changes out, so a merge can
  sit undeployed until someone looks. The way out to try next is to bundle on
  the runner instead of at Supabase.
- **Why we got it wrong:** the "revision before #904 deployed first time" was a
  redeploy of what was already live. Supabase answers that in about a second
  without building anything. The real deploy of that revision had been refused
  twice. One comparison was taken as proof while the logs of 250 runs were
  there to read.
- **Lesson:** before blaming the latest change for a failure that comes and
  goes, count how often it happened before that change. A deploy that finishes
  in a second proves nothing.

### 2026-12-24 - Deploys Were Refused 31 Times In 33: A PDF Library Brought In A Drawing Library For Eleven Platforms

> **Corrected the same day.** The PDF library was not the cause: see the entry
> above. The upgrade did add the weight described here, and the new check stays.

- **Symptom:** after #904 the `Deploy Supabase Edge Function` run answered
  `500 {"message":"Function deploy failed due to an internal error"}` 16 times
  and then went through on the 17th attempt. #907 (`7c5ec5e`), merged later the
  same day, was refused on all 12 attempts, so its server part was not live for
  49 minutes, until the deploy of #908 (tests only, the same server files) went
  through on its fourth attempt. Production stayed healthy on `7ea354c`.
- **What was compared.** The revision before #904 deployed on its first
  attempt. #907 added no file and no package to the main function's upload;
  its three new files and every changed package came with #904. One change
  stands out: `pdfjs-dist` went from 4.7.76 to 4.10.38. From 4.9 on it asks for
  `@napi-rs/canvas`, which comes as eleven compiled builds, 293 MB unpacked.
  Downloading the library the way Deno does takes 99 MB against 43 MB. The
  server reads text and positions from PDFs and never draws one.
- **What is not proven:** Supabase gives no reason with its 500, and the same
  files were refused 15 times and accepted once. That fits a limit the packages
  push the deploy up against, but the weight is the likely cause, not a
  confirmed one. The deploys after the fix are the test: they should go through
  on the first attempt again. If they do not, look next at the other packages #904
  changed (`hono`, `zod`, `node-forge`, `supabase-js`).
- **Why it was not caught:** the payload guard measures our own source, not the
  packages Supabase installs for it, and nothing before the merge does a real
  deploy. Both times a green run in the end hid the refusals before it.
- **Fix:** `pdfjs-dist` 4.8.69 on the server: no compiled builds, 41 MB, and no
  known advisory. Going back to 4.7.76 was not an option: `npm audit` reports
  four, through the install helper of its own drawing library. 4.8.69 reads the
  same sample PDF exactly as 4.10.38 did.
  `edge-function-payload.test.ts` now fails when the server's lock file holds a
  package compiled for a platform.
- **Lesson:** a deploy that needs many attempts is a failing deploy, even when
  one gets through. Find what changed at the first red run, before the next
  change lands behind it. A server package upgrade is checked for what it brings
  in, not only for its own version.

### 2026-12-22 - The Communication Composer Froze On Any Paste Or Apostrophe

- **Symptom:** the owner reported that writing to one or several clients from
  the admin Communication screen froze and crashed the app, above all when
  text was pasted into the message.
- **Cause:** the composer sanitised the editor's HTML on every change and gave
  the result back to the editor as its value. `react-quill-new` 3.8 reports
  semantic HTML, which writes an apostrophe as `&#39;`, a quote as `&quot;`
  and a link with a `target`; DOMPurify writes all three differently. The
  editor saw a value it had not reported, reset itself and reported a change
  again, without end. Any message with an apostrophe, a quote or a link did it.
- **Why it was not caught:** the composer's test replaced the editor with a
  stub, so nothing ran the editor and the sanitiser together.
- **Fix:** the editor gets back exactly what it reported. The HTML is
  sanitised where it leaves the composer: both previews and the send
  (`composerHtml.ts`). `Step2Compose.editor.test.tsx` runs the real editor and
  failed on the old code.
- **Lesson:** never transform the value of a controlled rich-text editor in
  its own `onChange`. Keep what it reported and clean a copy on the way out. A
  screen built around an editor needs one test with the real editor in it.

### 2026-12-21 - Signing Page Fields Left Their Lines When The Signer Zoomed

- **Symptom:** the owner reported, with phone screenshots of a consent form,
  that zooming the signing page moved the fields instead of keeping them on
  the boxes they belong to, on a phone and on a desktop.
- **Cause:** a page was three things sized three ways. pdf.js gave its canvas
  a pixel size (page width times zoom); the page box asked for the same width
  but was capped at the screen's width (`max-width: 100%`) and animated its
  width; the fields were percentages of the box. On a phone, zooming in past
  the screen's width shrank the box while the drawing kept its size and was
  cropped, so the fields slid towards the top-left (to about 87% at the
  owner's 70%). The phone's opening zoom assumed an A4 page, so a wider page
  was already over the edge. On a desktop the box's 0.3 s animation and pages
  not yet redrawn at the new zoom parted them too.
- **Why it was not caught:** the page tests run in jsdom, which does no
  layout, and no browser test opened the signer's page at more than one zoom.
  The field studio's placement test covers the admin viewer only.
- **Fix:** each page is one box at the PDF page's size times the zoom
  (`usePageZoom`); its canvas always fills it and its fields are percentages
  of it. A page wider than the screen scrolls sideways. The page opens fitted
  to a phone from the PDF's own width, zooming keeps the spot in the middle
  of the view, and a redraw is swapped in whole. Both designs.
  `e2e/isolated/signing-zoom.pw.ts` reads the drawing under each field at each
  zoom on a desktop and a phone, and failed on the old code.
- **Lesson:** an overlay positioned in percentages of a box is only right if
  whatever it overlays is sized from that same box. Never cap or animate the
  box separately from its content; let it overflow and scroll. A layout bug
  needs a real-browser test that measures it: jsdom cannot see it.

### 2026-12-12 - The Service Pages' Hero Broke: Another Screen's Stylesheet Used Their Class Names

- **Symptom:** on the service pages the hero copy was centred and the hero
  badge ("Employee Benefits Solutions") was squeezed into a 28px box under the
  photo, so it read as a stray button behind the image. With the badge gone
  the breadcrumb sat straight on the title like a menu.
- **Cause:** the error / "new version" screen (#555, 2026-11-24) styled
  itself with the prefix `nws`, which the service pages (#523, 2026-11-18)
  already used. `status-screen.css` is imported by `ErrorBoundary`, so it
  loads on every page, and most of its rules are bare classes: `.nws`
  (`text-align: center`), `.nws-lead` (`max-width: 36ch; margin: auto`) and
  `.nws-badge` (absolute, 28px, bottom right) all landed on the service hero.
  The service rules are more specific but did not set those properties, so
  nothing overrode them.
- **Why it was not caught:** the status screen was checked on its own and the
  service pages were not looked at again; jsdom tests do not apply CSS. No
  check knew which prefix belongs to which screen.
- **Fix:** the status screen's prefix is now `nwss`.
  `src/site/__tests__/cssPrefixes.test.ts` fails if any stylesheet outside
  `src/site/styles` defines an `nws` class, or if the status screen defines a
  class without its own prefix. At the owner's request the same change took
  the breadcrumb out of the hero and removed the sticky "On this page" bars
  (standard and jump layouts), so every service page now opens like Risk
  Management. The BreadcrumbList JSON-LD is unchanged.
- **Lesson:** a stylesheet that loads everywhere (anything imported by the app
  shell, an error boundary or a provider) must scope every rule under a root
  class and pick a prefix nobody uses: `grep -rn '\.<prefix>[-\s{.]' src`
  before naming one. After changing shared CSS, open a page that is not the
  one you changed.

---

### 2026-12-10 - The Client Profile Asked "Save Before Leaving?" With Nothing To Save

- **Symptom:** in a client's Personal details, "You have unsaved changes" came
  back a few seconds after every save, so leaving the section or the tab asked
  to save again, and a section nobody had touched opened as a form. In the
  dialog, "Save & Leave" saved and then asked again without leaving, and
  "Discard Changes" did the same. "Saving…" stayed up for several seconds.
- **Cause:** three defects in one flow. (1) `useClientProfile.handleSave`
  waited for the whole client list to reload and only then recorded what it
  had sent as the "last saved" copy. The drawer had already refetched the
  client's record by then and the editor had reloaded the profile from it in a
  slightly different shape (the compliance record normalised), so the two
  copies no longer matched and the editor read as changed for good. (2)
  `hasChanges` was a flag set by hand in 45 places and reconciled by an effect,
  compared exactly: a stored `180` against a typed `'180'` was a change. (3)
  `useUnsavedChangesGuard` ran the action a person was waiting for while its
  `isDirty` ref still held the old value; the action passes a second check on
  its way (`useUrlState` asks the registry), which reopened the dialog.
- **Why it was not caught:** the viewer's test mocked `useClientProfile`, the
  hook's test mocked the query client (so every reload resolved at once and in
  order), and jsdom re-renders between the save and the second check where a
  browser does not. Each layer's tests passed. Reproducing it took the real
  drawer in Chromium with the client list mounted behind it and slow.
- **Fix:** the baseline is set in the same step as the profile, to the same
  value, on load and on save (`settle`); `hasChanges` is derived from comparing
  the two (`clientProfile/profileSnapshot.ts` says what counts as a change);
  the save no longer waits for the list; a reload behind the editor no longer
  replaces edits not saved yet; the guard treats the question as answered
  before it runs the action. Pinned by `useClientProfile.test.ts` ("unsaved
  changes"), `ClientProfileViewerFull.unsavedChanges.test.tsx` (real hook) and
  `useUnsavedChangesGuard.test.ts`.
- **Lesson:** "is anything unsaved?" is a comparison, not a flag: derive it,
  and set the two things it compares together. And a value read from a ref is
  only as fresh as the last render, so code that acts between two renders must
  not trust it. The per-row "Save" inside a section (a bank account, an
  employer) closed the row and stored nothing until "Save changes"; since
  2026-12-11 it stores the profile (`storeAfter` in `useClientProfile.ts`).

### 2026-12-07 - A Merged Change Could Not Deploy: The Edge Function Went Over Its Size Guard

- **Symptom:** `Deploy Supabase Edge Function` failed on #620 (`8a693d5d`)
  before uploading anything: "Edge Function payload is 4.26 MB after
  stripping, over the 4.25 MB guard". The SPA shipped #620; the server stayed
  on #619. Nothing broke for a user, because #620's screen only reads a field
  the older server does not send. The pull request after it (merge controls)
  would have shown buttons whose routes did not exist.
- **Cause:** the payload had been within a few kilobytes of the guard since
  the guard was last raised (2026-11-29, Compliance module). Eight pull
  requests of Issue Manager server code in two days used what was left; the
  one that crossed the line added 5 KB.
- **Why it was not caught:** the guard ran only in the deploy workflow, which
  runs after the merge. `npm run verify` and the `Quality Check` workflow
  measured the SPA bundle and never the function. Every gate was green.
- **Fix:** the measurement now runs before the merge
  (`node scripts/build/strip-edge-function.mjs --check`, called by
  `src/__tests__/edge-function-payload.test.ts`; it writes nothing). Room was
  made without changing behaviour: the server imported all of
  `shared/compliance/clientCompliance.ts` (12 KB) to read one half of the
  record, which now has a module of its own, and a screen-only helper left
  `shared/quality/qualityIssues.ts`. 4.246 MB after, with the merge controls
  in.
- **Lesson:** a limit that is only checked after the merge will be found by
  merging. If a deploy can refuse a change, the same check belongs in the
  gates. And the room made here is about 4 KB: the function has to be split
  (`ROADMAP.md`, Stage E) before the next server feature of any size.

### 2026-12-06 - The Issues Screen Kept Refilling With Reports Nobody Could Fix, And 112 Issue To-Dos Never Closed

- **Symptom:** 155 stored issues and 112 open issue to-dos on the task board,
  for 6 findings that were open. A daily routine resolved the same kinds of
  report as noise, they came back after the next deploy, and each return opened
  or refreshed a to-do. Two real bugs sat among them unfixed.
- **Cause 1, stale chunks:** the crash paths drop a stale-chunk error and
  reload. The error boundary returned early for one without marking it, React
  then logged the caught error, and the `console.error` capture filed it as a
  handled error. 27 of the rows from three weeks were that.
- **Cause 2, "Failed to fetch":** a tab that reloads, navigates away, closes or
  sleeps cancels its requests, and `fetch` rejects each with the same error as
  an outage. The reporter filed every one, and filed each failed attempt of a
  request the API client then retried successfully. 32 rows; the edge logs
  showed the requests had never arrived.
- **Cause 3, expected answers logged as errors:** a wrong password, an article
  address that does not exist (crawlers guess slugs) and a second click sent
  with a stale revision in the password vault.
- **Cause 4, to-dos:** the automation opened a to-do per alert and nothing
  closed one. Resolving an issue left its to-do behind.
- **The real bugs:** E-sign "Save fields" answered 400 on the second save of
  any session (the route returns `value: null`, the schema refused null) and
  when the last field was deleted (the schema refused an empty list). PR #511
  had diagnosed the first on 2026-11-15 and never merged. Six npm audit
  findings were one `glob` advisory reached through `exceljs`, each published
  as "upgrade to 0.3.0", which is the `exceljs` version npm would downgrade to.
- **Why not caught:** each report was triaged alone, and closing it was the
  action. Nobody counted how many times the same kind had been closed.
- **Fix:** `src/shared/quality/runtimeNoise.ts` names the reports that cannot
  lead to a fix; the reporter and both ingest routes read it, so a bundle
  cached before the change cannot reopen them. A network failure is filed only
  when the tab was visible and staying for the whole request and the backend
  answers a probe. A to-do the Issue Manager made is open only while an
  unresolved issue links to it.
- **Lesson:** when the same kind of report is closed twice, fix the reporter
  or the code, not the report. An issue closed "as noise" with no change behind
  it will be back.

---

### 2026-11-23 - E-Sign Completion Silently Lost: Signed Copy Never Built, Nobody Emailed

- **Symptom:** a client signed envelope `e4202ae5`. The envelope was marked
  `completed`, but no signed PDF was ever built and neither the client nor
  the adviser was emailed. "Download Copy" on the completion screen did
  nothing, and no PIN arrived until the signer pressed "resend".
- **Cause 1, completion:** the completion queue was drained only by a
  `setInterval` tick in `esign-scheduler.ts`. The tick fired about 10 s after
  the submit response, in an isolate with no open request, and the runtime
  dropped it (`shutdown`, reason `EarlyDrop`, CPU only 1.3 s) two seconds into
  `completeEnvelope`. That was after the status flip and before the seal or
  any email. The queue deleted each job _before_ working it, so nothing
  retried, and an orphaned in-flight key blocked any re-enqueue.
- **Cause 2, download:** submit rotates the signer's token (single-use
  links), and the completion screen downloaded with the old one, so every
  press got a 404, which the hook swallowed.
- **Cause 3, PIN:** the OTP auto-send in `POST /signer/validate` sat after
  the `missing_factors` early return. That return is taken by every signer who
  needs a PIN, so the auto-send never ran for anyone.
- **Why not caught:** tests mock `enqueueCompletion`, and no test exercises
  the runtime dropping an idle isolate. No test opened a link for a
  PIN-required signer and checked that an email went out.
- **Fix:** the submit route now kicks the drain under `EdgeRuntime.waitUntil`
  (`kickCompletionDrain`). Jobs are leased, not deleted, so a dropped isolate's
  job is retried when its lease expires. `completeEnvelope` is idempotent
  (`completion_notified_at`). Submit returns a download-only grant. The auto-send
  moved ahead of the early return, with a 60 s reuse guard. Tests:
  `esign-completion-queue.test.ts` and
  `esign-signer-access-otp-download.test.ts`.
- **Lesson:** on Supabase Edge, work after the response must be held open by
  `EdgeRuntime.waitUntil`. A `setInterval` is a backstop at best, never the
  primary path. Any queue on this runtime must survive its worker vanishing
  mid-job: lease, don't delete. And code after an early `return` deserves a
  test that proves it runs.

### 2026-11-17 - Merged E-Sign Fixes (#517) Sat Undeployed: Supabase Deploy API Answered 500 Twelve Times

- **Symptom:** `Deploy Supabase Edge Function` run 309 (#517, `45ad0fb`)
  failed all three attempts with
  `500 {"message":"Function deploy failed due to an internal error"}`. Three
  reruns over 45 minutes failed the same way: twelve attempts, twelve 500s.
  Production stayed on #516 (version 1395), healthy; only #517's backend
  changes were missing. The SPA had already shipped #517 and degrades
  cleanly against the older backend (`completed_fields ?? []`).
- **What was ruled out, locally:** payload size (3.90 MB stripped, identical
  to the last green deploy; the 5 MB limit answers 413, not 500); module
  resolution (`deno info` on the stripped tree: 581 modules, 0 errors, the
  new `src/shared/esign/fieldReferences.ts` uploaded once); types
  (`deno check` 0 errors); boot (the stripped tree starts under Deno in ~1 s
  and answers `/health`); and every construct #517 introduced already ships
  elsewhere in the live graph.
- **What the logs show:** the same opaque 500 has hit this pipeline before.
  Run 305 (#504, 14 Nov) failed all three attempts; runs 307 and 308 (#515,
  #516, earlier on 17 Nov) each needed a retry. Every failing attempt ends
  14-16 s after the upload; every success takes ~21 s. Redeploying the
  already-live #516 revision (run 311) succeeded first try between two of
  #517's failing reruns, so the failure is tied to the tree being deployed,
  not only to the time of day. Supabase returns no detail, so the root cause
  on their side is not established.
- **Why it was not caught:** nothing before the deploy exercises Supabase's
  server-side bundling; every local gate passed. Three attempts 15-30 s
  apart were also too few to ride out a flaky endpoint.
- **Fix:** the deploy step now makes six attempts with 20-100 s spacing
  (~5.5 min), and the redundant re-export of `remapFieldReferences` from
  `esign-services.ts` was removed, which changes the tree the pipeline sees.
- **Lesson:** a red deploy after a green Quality Check is not "CI flakiness"
  to rerun once and forget. Rerun it, and if it fails again, redeploy the
  last green revision through the workflow's `revision` input. If that
  passes while the new revision keeps failing, the trigger is in the new
  tree and retries alone will not ship it. Check the deploy run after every
  merge; this one was found by a scheduled check, not by the merge.

### 2026-11-17 - E-Sign Could Not Complete An Envelope End To End; Every Layer's Tests Passed

- **Symptom:** The owner reported prepare-screen problems (fields that could
  not be sized to a form's boxes, zoom shrinking the PDF into a corner, no way
  to choose whose client details fill a field). An audit of the rest of the
  path found that nothing sent since early October could have been completed.
- **What was found.** Several independent breaks, each invisible to its own
  layer's tests:
  - `/signer/submit` validated `signature_data` as `z.string()` (#421) while
    the signer client sends an array. Every "Finish" was a 400.
  - `/invites` rebuilt each field from geometry alone, so sending dropped
    every field's `metadata` and `value` (prefill bindings, dropdown options,
    validation, labels). In production all 19 send-path fields had no
    metadata; all 314 studio-saved fields had it.
  - The prefill step and the attachment upload read the envelope's field
    list as field objects; it stores field IDs. Prefill never filled anything.
  - The draft-recipients schema took `role` as an enum of lowercase kinds;
    the wizard sends display labels ("Client"). Draft recipients were never
    saved — 1 of 11 envelopes ever had any.
  - Void posted to a `/void` route that does not exist and still said
    "Voided successfully"; send and void ignored their hooks' `false`.
- **Why it hid:** Each side was tested against a stand-in for the other: the
  signer service test mocks `fetch`, the server prefill test calls the
  resolver directly, the draft-recipients test used lowercase `'signer'`, and
  the PDF viewer is stubbed in every studio test. No envelope had been sent
  since the regressions, so production never reported them either.
- **Fix:** Phase 0 and Phase 1 of the e-sign refinement (this PR): the schema
  accepts the client's shape, the send path keeps field data, readers resolve
  IDs, recipients save with free-text roles and a stable `recipientKey`, void
  goes to `/recall`, and failures are reported. Regression pins in
  `esign-phase0-send-and-sign.test.ts`, `esign-happy-path.test.ts` and
  `recipientIdentity.test.ts`.
- **Lesson:** A contract between two of our own components needs one test
  that runs both real halves together — at minimum, the client's real request
  body through the server's real validator. A schema written "by reading the
  handler" must also be read against the CALLER, and the comment above
  `SignerSubmitBodySchema` now says so.

### 2026-11-14 - Admin Redesign Reported Live While Its Pull Requests Sat Unmerged

Reconstructed on 2026-12-05 from the pull request history and the session
record.

- **Symptom:** the owner was told the admin redesign was live. The admin still
  showed the old page layouts; the Notes page was the example the owner gave.
  Two phone-layout passes (#502, #503) were then built and merged on top of
  screens that had never been redesigned on `main`.
- **Cause:** the redesign was in three pull requests, #496, #500 and #501,
  opened between 01:19 and 02:37 UTC. `main` requires every review
  conversation to be resolved, and the automated Codex reviewer had commented
  on them. A PR with an open conversation does not merge, however green its
  checks are. While the three waited, #502 and #503 merged, and the redesign
  branches fell into conflict with `main`.
- **Why not caught:** the shipping protocol in `AGENTS.md` ended at "auto-merge
  armed". No step checked that the merge had happened, and nothing said that a
  review conversation blocks one. The work was reported as live on the strength
  of having been pushed, not of having been seen on `main`. A second session,
  working at the same time, combined the same branches (#505) minutes after
  #504 had already merged them.
- **Fix:** #504 landed all three at 19:51 UTC and superseded them; #505 was
  closed as a duplicate. #506 and #508 then rebuilt the page components to
  match the design boards.
- **Lesson:** "pushed" and "armed" are not "merged". Before saying a change is
  live, look at `main`. A PR with an unresolved review conversation never
  auto-merges: answer and resolve each one in the same turn, or tell the owner
  which PR needs it. Before starting, check for an open PR that already does
  the work. `AGENTS.md` now carries all three as steps.

### 2026-10-01 - Bulk Delete Of 120 Draft Articles Took 7.5 Minutes With No Visible Progress

- **Symptom:** The owner selected the unwanted drafts in Publications → Articles
  and pressed Delete. The rows stayed on screen and the refresh button spun
  for over ten minutes, so it looked as if nothing was being deleted.
- **What was found.** The deletes were landing, slowly. The KV tombstones show
  120 drafts removed between 21:25:07 and 21:32:34 UTC, about 3.7 s each, all
  `previous_status = draft`; the 133 published articles were untouched. The
  "Delete selected" handler awaited one `DELETE /articles/:id` per article.
  Each id is a distinct URL, so the browser's preflight cache (`maxAge` 86400) never helped and every id paid its own CORS preflight (~1.5 s) and
  its own request (~2 s). After each delete the hook called `refetch()` twice
  (`onSuccess` and `onDelete`), which produced 225 full article-list reads in
  the window, up to 13.7 s each. Each refetch cancelled the last, so the list's
  `isFetching` and the refresh spinner stayed on for the entire loop, and the
  rows only left the screen when it ended.
- **Why it hid:** A bulk action built from the single-item path works fine on
  three items. Nothing tested the selection size real cleanup involves.
- **Fix:** `POST /articles/bulk-delete` deletes up to 200 ids in a handful of
  batched KV round-trips (`publications-article-bulk-actions.ts`). It never
  deletes a published article: those come back as `kept`, and the check is
  enforced again inside the DELETE statement itself (`kv.mdelUnlessFieldEquals`),
  so an article the scheduler publishes mid-request is kept too. The list now
  goes through `useDeleteArticles`, which removes the rows from the cache as
  soon as the delete is confirmed, puts back anything kept or failed, and
  refetches once when it settles. "Archive selected" had the same loop and got
  the same treatment: `POST /articles/bulk-archive` and `useArchiveArticles`.
  Archive still takes published articles, as the single archive always has,
  and the confirm dialog says how many will leave the live site.
- **Lesson:** A bulk action must be one request, not a loop over the
  single-item endpoint. Per-item requests to per-item URLs each pay the full
  request floor (`runbooks/edge-function-latency.md`) plus a preflight, and a
  per-item `refetch()` multiplies that by the size of the whole list.

### 2026-09-20 - Search Console "Page With Redirect" On The Home Page; vercel.json Redirects Were Never Live

- **Symptom:** Search Console listed `http://navigatewealth.co/`,
  `https://navigatewealth.co/`, `http://www.navigatewealth.co/` and several
  apex article and service URLs under _Page with redirect_, and the owner read
  it as the home page not being indexed.
- **What was found.** Two independent faults.
  (1) `vercel.json` had carried a legacy `routes` array _and_ the modern
  `redirects` / `headers` arrays since 2026-09-05 (#285). Vercel treats
  `routes` as mutually exclusive with the modern keys; the build did not fail,
  it just deployed the `routes` block and dropped the rest. Verified on the
  live site: the `…-this-easter` article URL that `redirects` sends to its
  canonical twin returned `200`, and none of the configured security headers
  (`X-Frame-Options`, CSP, `Permissions-Policy`) were present, while the
  `X-Robots-Tag` headers that lived in `routes` were. The apex→www redirect
  with the article carve-out from #319 had therefore never executed either.
  (2) The apex domain never reaches Vercel at all. `navigatewealth.co` is not
  attached to the `navigate-wealth` project (only `www` is), and its DNS is
  hosted at the registrar with the apex `A` record pointing at a registrar
  web-forwarding host (`204.69.207.1`), not at Vercel. Every apex request is
  answered by that forwarder, so the redirect Google records for the apex is
  one the repository does not configure, with a status code it does not choose.
- **Why it hid:** The `www` host, which the sitemap and every canonical tag
  name, was serving correctly with a `200` and the right canonical, so nothing
  user-visible broke. The `routes` block still produced the noindex headers
  and the SPA fallback, so the routing looked alive. The apex routing test
  (`src/__tests__/apex-article-escape-routing.test.ts`) reads the `redirects`
  array and passed, because it proves what the config _says_, not what Vercel
  deploys; the runbook's curl check that would have caught both faults was
  never run after #319 merged.
- **Fix:** `vercel.json` rewritten without `routes`: the SPA fallback is a
  `rewrites` entry, the asset caching and noindex headers are `headers`
  entries, and `redirects` is unchanged, so all three now compose. The test
  suite pins that no `routes` key returns. Because the `headers` block goes
  live for the first time with this change, it was re-read against the app:
  `Permissions-Policy` had `microphone=()`, which would have disabled the admin
  notes voice recorder (`useVoiceRecorder` calls `getUserMedia`); it is now
  `microphone=(self)`. The enforced CSP had `object-src 'none'`, which would
  have blanked the public newsletter page: `NewsletterDetailPage` embeds the
  issue with a plain `<object>` whose `data` is the Supabase storage public
  URL. It is now `object-src 'self' https://*.supabase.co`, in the enforced
  and the report-only policy alike. Nothing uses camera, geolocation or the
  Payment Request API, and no `<form action>` or `<embed>` exists. HSTS was
  declared as `includeSubDomains; preload`; once the apex is served by Vercel
  that would pin every `navigatewealth.co` subdomain to HTTPS in visitors'
  browsers, and the registrar-hosted DNS may still carry HTTP-only hosts
  (webmail, forwarding). It ships as `max-age=31536000` only; add
  `includeSubDomains` deliberately after auditing the zone, and `preload`
  only when submitting to the HSTS preload list. The apex attachment and the DNS
  `A` record are dashboard and registrar changes documented in
  `docs/runbooks/deployment.md`; the Vercel token available to agents cannot
  modify project domains, so the owner does those two steps.
- **Lesson:** A config key that Vercel _ignores_ is worse than one it rejects,
  so any change to `vercel.json` is verified against the deployed host with
  `curl -I`, never by reading the file. And "Page with redirect" on a
  non-canonical host variant is only correct when _we_ serve that redirect:
  check `dig` before assuming the platform is the thing answering.

### 2026-09-14 - The Rest Of The Idle Polling, Found By Auditing After The Disk IO Incident

- **Symptom:** None. This was a deliberate sweep of the other resource
  dimensions after the entry below, asking what else cost money while doing
  nothing. Three more instances of the same pattern turned up.
- **What was found.**
  (1) `publications-process-scheduled` ran every minute and called
  `kv.getByPrefix('article:')`, reading all 165 article records and 660 kB of
  JSONB to filter for the ones due in Deno. Zero were scheduled. That is ~950
  MB a day out of Postgres, through PostgREST, into the Edge Function, and
  discarded. In `pg_stat_statements` the prefix-scan statement had consumed
  3,794 s of database time, the largest remaining consumer after the pg_net
  cleanup below.
  (2) `processArticleNotificationJobs` read its job namespace to find work and
  then `buildArticleNotificationProcessorState` read the identical namespace
  again to compute counts, so every tick scanned it twice.
  (3) Five browser accelerators mount at `AdminDashboardPage` level for the
  whole admin session, two of them every 15 seconds, and none checked
  `document.hidden`. One backgrounded admin tab issued 480 Edge Function
  invocations an hour to drain queues nobody was watching.
  Taken together with the cron jobs, more than 99% of the project's Edge
  Function invocations were idle polling: 7,192 in 24 hours, against roughly 60
  for everything else including real user traffic.
- **Why it hid:** Each piece was individually defensible. A prefix scan is the
  obvious way to read a KV namespace and is genuinely fine for a one-off admin
  read; the duplicate scan was two correct functions each doing their own job;
  the pollers were deliberate accelerators, documented as such, and worked. The
  cost only appears when you multiply by the schedule, and nothing in the
  system reports invocations-that-did-nothing.
- **Fix:** `kv.getByPrefixWhereFieldEquals` pushes the filter into Postgres, and
  migration `20260914083818` adds a partial index on `(value->>'status')` so
  the scheduled-publish tick is an index scan touching 2 buffers rather than a
  660 kB read. `buildArticleNotificationProcessorState` accepts the caller's
  snapshot, and reuses it only on a tick that advanced nothing, because a
  working tick has changed statuses the snapshot does not carry. The three
  frequent accelerators moved to `useVisibilityAwarePoll`, which pauses while
  the tab is hidden and ticks immediately on return. The two email-delivery
  crons went from 30 seconds to 2 minutes, an accepted latency the owner
  agreed, which also required raising `SCHEDULER_STALE_AFTER_MS` from 5 to 10
  minutes so a healthy job's skipped heartbeat cannot read as stale.
- **Lesson:** After fixing a resource problem, audit for its siblings rather
  than closing the ticket. The shape to search for is _work whose cost scales
  with how much data exists rather than with how much work is pending_, and its
  companion, _work that runs when nobody is there to benefit_. Two questions
  find most of it: what does an idle tick of this read, and who is waiting for
  the answer? Note also that the partial index predicate had to stay narrow:
  adding the obvious `AND key LIKE 'article:%'` would have made the index
  unusable, because Postgres cannot prove a range bound implies a LIKE.

### 2026-09-13 - Disk IO Budget Depleted By Unpurged pg_cron History And pg_net Bloat

- **Symptom:** Supabase emailed that project `vpjmdsltwrnpefzcgdmz` was
  depleting its Disk IO budget. The database was 1,952 MB; the application's
  own data was under 100 MB of it.
- **Root cause:** Three compounding things, none of them application data.
  (1) `cron.job_run_details` had never been purged. pg_cron appends a row per
  run and each row stores the full job command (~1.5 kB, bearer token
  included); eleven jobs, two of them every 30 seconds, had left ~800,000 rows
  and 1.3 GB. (2) `net._http_response` is trimmed by pg_net's 6-hour TTL
  delete, but the freed space was only ever pruned in place and never
  vacuumed (opportunistic pruning kept `n_dead_tup` under the autovacuum
  threshold), so the file grew to 609 MB for ~1,100 live rows and the TTL
  delete — which runs every few seconds — walked 527 index pages to find
  nothing. (3) Every 30-second tick of both background processors upserted its
  processor-state KV row even when idle: ~5,800 writes a day, 771,000 since
  April, whose only content was a fresh timestamp — the single largest writer
  to the KV table.
  The Sunday `weekly-backup` `pg_dump` reads the whole database, so 1.9 GB of
  junk was pulled from disk every week on a compute tier whose baseline disk
  throughput is a few tens of MB/s (a `count(*)` over the two tables took 97
  s); the runbook's query A and every ad-hoc `cron.job_run_details` query did
  the same at 10 s each. The warning arrived the morning of the third backup
  run.
- **Why it hid:** Both tables live in extension schemas that `list_tables` and
  the dashboard's table view do not show by default, and the performance
  advisor only flagged `net._http_response` as "bloat", not `cron.job_run_details`,
  whose rows were all live. The heartbeat writes looked like health, and were
  even asserted by tests ("records a processor heartbeat either way").
- **Fix:** One-off reclaim by hand (TRUNCATE + reinsert of the last 7 days of
  cron history: 1,294 MB → 51 MB; TRUNCATE of the 6-hour response table: 609
  MB → 32 kB; the TTL delete now touches 1 buffer). Migration `20260913181044`
  installs two nightly pg_cron jobs, `db-maintenance-purge-cron-history` (7-day
  retention, as Supabase's docs recommend) and
  `db-maintenance-vacuum-system-tables`. Both processors now skip the
  processor-state write on an idle tick while the stored heartbeat is younger
  than `IDLE_HEARTBEAT_INTERVAL_MS` (2 minutes, kept under the dashboard's
  5-minute stale threshold), with contract tests for the skip, the refresh,
  the mode change and the error-clear cases.
- **Lesson:** Disk IO on a small Supabase tier is spent by whatever gets read
  in full, and that is rarely the application's tables. Anything that appends
  forever — cron history, HTTP responses, audit trails — needs a retention job
  the day it is created, and a heartbeat that nobody reads more often than
  every few minutes should not be written more often than that either. When a
  disk or IO warning arrives, look at `pg_total_relation_size` across _all_
  schemas first (`cron`, `net`, `auth`, `storage`), and never `count(*)` a
  suspect table on production to find out — read `pg_class.relpages`.

### 2026-09-05 - Newsletter Studio Shipped Without Its Delivery Job, Audience Or A Working Composer

- **Symptom:** The Newsletter Studio admin module looked live (206 reachable
  subscribers on the dashboard) but could not have sent a newsletter to anyone.
  Its own dashboard was warning "The scheduled delivery job has not checked in
  yet", and the composer crashed on open.
- **Root cause:** Three independent gaps, none visible from the code review
  that shipped the module. (1) `supabase/cron/newsletter-studio-jobs.sql` was
  committed but never run, so only the browser accelerator ever ticked
  (`nlstudio:processor:state` had `lastCronRunAt: null`) and scheduled sends
  could not fire unattended. (2) The composer's default audience,
  `sys_newsletter_contacts`, is created lazily by the public sign-up flow, and
  every one of the 218 subscribers had arrived by admin import, so the group
  never existed and a send would have resolved to zero recipients. (3) The
  shared TipTap editor was mounted through `React.lazy` + `Suspense`; TipTap's
  `useEditor` builds the editor during render and schedules its destruction
  when a render is discarded, which a resolving Suspense boundary does, so the
  first effect ran against a destroyed editor.
- **Why it hid:** Each layer reported success from its own point of view. The
  KPI tiles counted consent records, not reachable audience members; the
  processor state said "healthy" because the manual ticks it did run succeeded;
  the cron SQL file existing read as the job existing; and the composer had no
  test that mounted it.
- **Fix:** Job installed in production (jobid 31) and verified by the processor
  state flipping to cron mode, not by `cron.job_run_details` — see
  `runbooks/scheduled-jobs.md`. The subscriber base became a first-class
  audience list backed directly by the consent records
  (`newsletter-studio-service.ts`), with contract tests for the missing-group
  case. The editor loads through an effect-driven loader
  (`components/LazyRichTextEditor.tsx`), reproduced and pinned with a test.
- **Lesson:** "Is it working?" for a module with a background job means checking
  the job's own heartbeat in production, the audience it will actually resolve,
  and the screen a user will open — not the presence of the SQL, the KPI, or
  the component. A cron SQL file in the repo is a to-do, not a deployment.

### 2026-09-05 - Knowledge Base Entries Were Written But Never Read

- **Symptom:** Admins added entries in AI Management → Knowledge Base, tested
  Vasco, and Vasco answered as if the entries did not exist. Reported as "the
  seeding of the articles is not working".
- **Root cause:** Two disconnected systems that the UI presented as one.
  `kb-service.ts` stored entries at `ai:kb:*`; nothing on the server ever read
  them back except the admin list. The only retrieval path — `retrieveContext`
  in `vasco-rag-service.ts` — searched a separate index built from published
  Publications articles, and that index was refreshed only when an admin
  pressed "Re-index Articles" on a different tab. The portal advisor
  (`ai-advisor-chat.ts`) retrieved nothing at all despite `ragEnabled: true`.
- **Why it hid:** The KB tab reported "Active" with a green badge, the
  dashboard card was titled "Knowledge Base Index", and nothing compared what
  was stored with what was retrievable. A green status was describing the
  database row, not Vasco.
- **Fix (this change):** One index for both source kinds. Live KB entries are
  embedded into `vasco:emb:kb:*` / `vasco:chunk:kb:*` on every write
  (`syncKnowledgeEntry`, awaited by the KB routes, outcome returned to the UI);
  published articles sync on publish/unpublish/delete via fire-and-forget hooks
  (`vasco-index-sync.ts`); both Vasco agents retrieve through
  `retrieveContext(query, { agentId })`, which honours per-entry agent scope and
  priority. `GET /vasco/index` now reports indexed-vs-published/live counts so
  the Knowledge tab can say "up to date" or "N waiting to be indexed" with a
  rebuild button. Contract suite: `vasco-rag-service.contract.test.ts`.
- **Operator step:** Existing entries created before this change are not in
  the index until the first **Rebuild index** (AI Management → Knowledge). The
  tab shows them as "waiting to be indexed" until then.
- **Lesson:** A status badge must describe the effect, not the write. When a
  feature's value is "the AI knows X", the UI has to show whether the AI can
  actually retrieve X, and the thing that makes it retrievable has to happen on
  the same save — not on a button on another tab.

### 2026-08-25 - Scheduled Jobs Silently Not Running

- **Symptom:** None visible. No errors, no alerts, no failed requests. Found by
  reading `function_edge_logs` for 401/404 responses after unrelated work.
- **Scope:** 13 of 15 active `pg_cron` jobs were not performing their work —
  three never had, since creation.
- **Root causes:** (1) unsubstituted `<YOUR_PROJECT_REF>` / `<YOUR_ANON_KEY>`
  placeholder text in the job command, so `net.http_post` errored before sending;
  (2) six jobs targeting paths with no handler in the codebase; (3) cron auth
  comparing the bearer against `SUPABASE_SERVICE_ROLE_KEY`, which does not match
  the token the cron rows send.
- **Why it hid:** `cron.job_run_details.status` reports `succeeded` for all of
  them. `net.http_post` is asynchronous — it enqueues and returns a row id, so
  the job is green regardless of the HTTP outcome.
- **Fix:** Not applied. Every fix is a production write and most touch the
  service-role secret; the options are written up in
  `docs/runbooks/scheduled-jobs.md` for an operator decision.
- **Lesson:** A green scheduler is not a working scheduler. Any job that reaches
  a service over HTTP needs its _response_ checked, not its dispatch. Check the
  two planes separately (`cron.job_run_details` **and** `function_edge_logs`) —
  and when adding a scheduled job, verify the target path resolves to a mounted
  route before trusting the first green run.

### 2026-04-18 - CORS Allowlist Locked Production Out

- **Symptom:** Admin dashboard showed "Some dashboard data failed to load -
  Network error". `shawn@navigatewealth.co` lost module visibility. Browser API
  calls to the Edge Function were blocked by CORS.
- **Root cause:** The CORS fallback allowed only `http://localhost:3000` when
  `NW_ALLOWED_ORIGINS` was unset. Production origins were rejected.
- **Fix:** `index.tsx` now reflects any origin and logs a warning when
  `NW_ALLOWED_ORIGINS` is unset. Strict allow-list behavior applies only after
  the operator explicitly sets the env var.
- **Lesson:** Defense-in-depth controls must not become the sole gate. Auth is
  the real boundary; CORS should not brick the app during missing config.

### 2026-04-20 - CORS Restore Deployed And Verified

- **Action:** Deployed `make-server-91ed8379` to Supabase project
  `vpjmdsltwrnpefzcgdmz`.
- **Command used:**
  `npx supabase functions deploy make-server-91ed8379 --project-ref vpjmdsltwrnpefzcgdmz --use-api --workdir .`
- **Commit:** `a9df9358 fix: restore Supabase Edge Function CORS`.
- **Verification:** Live health endpoint returned `version: 4.1.0`.
- **CORS verification:** Preflight from `https://www.navigatewealth.co`
  returned `204 No Content` with
  `Access-Control-Allow-Origin: https://www.navigatewealth.co`. Preflight from
  `https://navigatewealth.co` also passed.
- **Follow-up:** Set `NW_ALLOWED_ORIGINS` explicitly once all active origins are
  known, then redeploy and repeat preflight checks.

### 2026-04-20 - Broad Tooling Update Blocked Hotfix Commit

- **Symptom:** `git commit` failed because a Husky/lint-staged pre-commit path
  ran `eslint --fix`.
- **Root cause:** The broad Claude update included an `eslint.config.js` that
  imported `eslint-plugin-react-refresh`, but that package was not available in
  the current dependency set.
- **Resolution:** The emergency restore commit was made with `--no-verify`, and
  the broad tooling/code/docs update was stashed for review instead of shipping
  with the hotfix.
- **Lesson:** Do not bundle new tooling gates with production hotfixes. Tooling
  must first prove its own dependencies and scripts pass.

### 2026-04-20 - Roadmap Doc Corrected For Actual Repo State

- **Symptom:** Claude's first version of this file claimed broad tooling,
  workflows, migrations, compliance docs, strict TypeScript config, and other
  items were "done" on `main`.
- **Root cause:** The doc described the broad proposed update, not the cleaned
  repository after the CORS hotfix and stash quarantine.
- **Resolution:** This file was rewritten to distinguish landed, deployed work
  from proposed/stashed work.
- **Lesson:** Status documents must be verified against the working tree, not
  generated from an agent's memory of attempted changes.

---
