# AGENTS.md

The working agreement for coding agents in this repository. It is loaded into
every session, so it holds only what applies to every change. The reasons, the
traps and the history live in the documents it points to.

## Read first

`docs/STATUS.md` is the state of `main`: what runs, what is deliberately the way
it is, and what is still open on an operator's desk. It is long. Read it down to
"Standing constraints", then search the rest for the area you are changing
instead of reading it whole:

```bash
grep -n -i '<area>' docs/STATUS.md    # e-sign, newsletter, compliance, vasco, ...
```

Then, for the work in front of you:

| Before you...                                          | Read                                        |
| ------------------------------------------------------ | ------------------------------------------- |
| Write or restructure code                              | `docs/GUIDELINES.md`                        |
| Build or change an admin screen                        | `docs/GUIDELINES.md` §8, above all §8.5–8.6 |
| Build or change a client portal screen                 | `docs/GUIDELINES.md` §8.7–8.8               |
| Touch `android/`, `ios/` or `capacitor.config.ts`      | `docs/architecture/mobile-app.md`           |
| Add a table, a migration or a stored key               | `docs/GUIDELINES.md` §21                    |
| Touch consent, disclosures, legal or marketing wording | `docs/GUIDELINES.md` §23                    |
| Change what an AI model or an outside agent can reach  | `docs/GUIDELINES.md` §24                    |
| Send an email or issue a document                      | `docs/GUIDELINES.md` §25                    |
| Work in an area that has broken before                 | `docs/INCIDENTS.md`                         |
| Push, or a gate fails or cannot run                    | `docs/runbooks/shipping.md`                 |

A document can be out of date. If one disagrees with the repository, check the
repository and correct the document.

Answer "is this production grade?", "what is left?", "why is CORS permissive?"
and "what changed?" from `docs/STATUS.md`. Answer "what next?" from
`docs/ROADMAP.md`.

## Before starting

- **List the open pull requests.** Several sessions can work here at once, and
  two have built the same thing minutes apart. Build on a PR that exists
  instead of duplicating it.
- **Finish what is open.** A PR of yours older than 7 days is merged or closed
  before new work starts. Say which, and why.
- **Slice large work.** Anything likely to pass about 1,000 changed lines is
  split before code is written. State the slices in your reply, and for each
  one how it will be known to work in production. Do not wait for approval
  unless a decision is needed.
- **One slice per pull request**, merged before the next starts. Each slice
  works end to end by itself.

## Shipping a change

Do all five steps in the same turn. Never end a turn "waiting for the Quality
Check": every gate CI runs is runnable locally.

1. **Verify.** Run `npm run verify`. It runs every gate the `Quality Check`
   workflow enforces and reads each one the way CI does. Push only on
   `RESULT: PASS`, and paste the summary into the PR. `PARTIAL` and
   `INCOMPLETE` are not passes. If a gate cannot run, say which and paste the
   error; do not commit unverified code and let CI catch it.
2. **Look at it.** If the change touches a screen, or a flow that crosses the
   browser and the server, open it once in a real browser before the PR
   (`npm run ui:inspect`, or Playwright against `npm run dev`). Whatever that
   finds gets a test before it is fixed. If the session cannot open it, for
   example because it has no sign-in, say so in the PR. Do not skip it
   silently.
3. **Commit, push, open the PR**, ready for review and not a draft. Review and
   the browser check happen before the merge. A follow-up "fixes from review"
   PR means the first one merged too early.
4. **Arm auto-merge (squash), and clear what blocks it.** A PR merges only when
   `quality-check` and `e2e-smoke` pass, the branch is up to date with `main`,
   and every review conversation is resolved. Read each Codex review comment,
   fix what is real, say why the rest is not, and resolve the conversation
   yourself. If the session cannot resolve one, say which PR needs "Resolve
   conversation" clicked, in the same turn.
5. **Report what is true, in these words.** Give the PR URL and one of:
   - **"Merged"**: only after you have seen it on `main`
     (`git fetch origin main` and find the commit, or the PR shows as merged);
   - **"Auto-merge armed, not merged yet"**: nothing known is blocking it;
   - **"Blocked"**: and name what blocks it.

   Never say "live", "landed", "deployed" or "done" for a change you have not
   seen on `main`. If the session can schedule a follow-up check, schedule one
   and report the result.

**Never hold a pull request for the owner.** Nothing may block a PR or ask for
extra content, and a PR merges as soon as the code is safe and ready. Always
arm auto-merge. Do not add a required approval, sign-off, checklist or section
to a PR, to the PR template or to these rules. Questions and recommendations go
in your reply; they never become a condition for merging. If a decision is
needed before the code is safe, do not open the PR yet: ask first.

## Deployment

Merging to `main` deploys. Nothing else does.

- **Edge Functions** (project `vpjmdsltwrnpefzcgdmz`): there are nine, and
  `.github/workflows/deploy-supabase-function.yml` deploys all of them on every
  push to `main` that touches `src/supabase/functions/**` or the shared code
  they import.
  - The main one is `make-server-91ed8379`. Its entrypoint,
    `supabase/functions/make-server-91ed8379/index.ts`, imports
    `src/supabase/functions/server/index.tsx`.
  - The eight small ones are `wills`, `notifications`, `funds`,
    `operating-manual`, `calculators`, `reports`, `agent-hub` and
    `advice-records`. Each has its
    entrypoint in `supabase/functions/<name>/` and its code in
    `src/supabase/functions/<name>/`.
- **Frontend**: Vercel deploys `main`.

When the owner says "deploy", finish the shipping steps so the PR merges, then
confirm the `Deploy Supabase Edge Function` run went green and report it.

Do not run `supabase functions deploy`, or any other deploy, by hand. Holding
credentials does not change this. `.claude/settings.json` denies the commands,
and the sandbox cannot reach `api.supabase.com` anyway.

## Credentials and production data

Try the Supabase MCP server before asking for anything. Sessions have read and
write access to project `vpjmdsltwrnpefzcgdmz` through it: `list_migrations`,
`list_tables`, `execute_sql`, `apply_migration`, `get_advisors`,
`list_edge_functions`.

- **SQL needs no prompt.** The owner has given standing permission for reads
  and writes through the MCP server. Still read first: look at exactly what a
  statement will touch, scope the write to the rows you have shown, and report
  what it changed. Schema changes go through `apply_migration` and a migration
  file.
- **Edge Function secrets are an operator action.** No tool reads or sets
  them. Anything gated on `NW_ESIGN_PLATFORM_P12_BASE64`,
  `NW_ESIGN_REQUIRE_ENV_CERT`, `ESIGN_DUAL_WRITE` or similar is done in the
  Supabase dashboard (Project → Edge Functions → Secrets).
- **You may ask for a credential** to establish or inspect the environment.
  Ask for the narrowest one that does the job, and say what you will do with
  it before asking.
- **Never commit a credential**: not to a file, a commit message, a PR body, a
  doc or an example. Never send one anywhere but the service it authenticates.
- **Sending email or a Teams message as the firm** from a session asks first.
  `.claude/settings.json` holds the list. Buffer is left open because the
  weekly social routine schedules posts unattended.

## The product

Navigate Wealth is a React SPA (Vite + TypeScript) for a South African
financial advisory platform. One `package.json`, not a monorepo.

The backend is remote Supabase Edge Functions on Deno and Hono; there is no
local backend. Supabase credentials have hardcoded fallbacks in
`src/utils/supabase/info.tsx`. The frontend calls the main function here, and
the small ones at `/functions/v1/<name>` on the same host:

```text
https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379
```

**Do not tighten the CORS fallback in passing.** If `NW_ALLOWED_ORIGINS` is
unset the Edge Functions reflect the browser's origin and log a warning. A
stricter fallback once locked production out. Auth middleware is the security
boundary. `docs/STATUS.md` lists this and the other deliberate fallbacks.

`package.json` is the list of commands. Three things it does not say:

- The Vite dev server opens on port 3000, not 5173.
- `npm test` runs the backend suites too.
- `tsconfig.typecheck.json` excludes the Edge Functions, so only
  `npm run typecheck:deno` type-checks them, all nine.

`@` maps to `./src`. Section numbers in `docs/GUIDELINES.md` are cited across
the source and are permanent; never renumber them. `docs/README.md` indexes
every document.

## Auth hydration (do not regress — 2026-05 incident)

Session handling in `src/components/auth/AuthContext.tsx` and
`src/utils/auth/profileService.ts` regressed twice: a cold-start `getSession()`
running beside `onAuthStateChange` bounced signed-in users to login, and
`loadUserProfile` calling `auth.getUser()` during hydration made logins slow.

- **Single pipeline.** Hydrate only from `onAuthStateChange`
  (`INITIAL_SESSION` / `SIGNED_IN`). Do not add another bootstrapping
  `getSession()` path without explicit review.
- **Session hint.** Pass `session.user` into `loadUserProfile(..., hint)` in
  that pipeline, so hydration does not stack a `getUser()` on the hot path.
  `refreshUser` may omit the hint.
- **Regression tests**, which must stay green:
  `src/utils/auth/__tests__/loadUserProfile.sessionHint.test.ts` and
  `src/components/auth/__tests__/authContext.invariants.test.ts`.

## Signing in to the admin

If authenticated admin verification is asked for, the owner keeps an encrypted
credential file outside the repository on their own machine. Its path is in
`AGENTS.local.md`, which is git-ignored. Never copy credentials into source,
commits, screenshots or logs.
