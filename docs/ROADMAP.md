# Roadmap

**What this is.** The work that is not done yet: what it is, why, and what done looks
like. What is true today is in [`STATUS.md`](STATUS.md). What only the owner or an
operator can do is under "Open operator items" there.

**Section and item numbers are cited** in source files, migrations and runbooks. Do
not renumber or reuse one. A finished section moves to the
[table at the end](#13-finished-sections); a finished item becomes one line.

**Check an item against the code before you start it.** Several were already done when
somebody picked them up.

Finding IDs such as S4 and A5 come from
[`archive/2026-08-architecture-remediation-plan.md`](archive/2026-08-architecture-remediation-plan.md).
F1 to F10 and "Stage E" come from
[`archive/2026-08-architecture-enhancement-plan.md`](archive/2026-08-architecture-enhancement-plan.md).

---

## 1. The debt that is measured

Each count is a file under [`quality/baselines/`](../quality/baselines/README.md), and CI
fails when it moves the wrong way. Read the file to see where we are. This table says
where we are going.

| File                            | Target          | What it counts                                                                              |
| ------------------------------- | --------------- | ------------------------------------------------------------------------------------------- |
| `anon-key-bearer-baseline`      | 0               | Browser calls that send the public anon key as a bearer                                     |
| `auth-implementations-baseline` | 0               | Files that verify a token themselves instead of through `auth-mw.ts`                        |
| `auth-without-authz-baseline`   | about 2         | Handlers that sign a caller in and then ignore who it is                                    |
| `route-validation-baseline`     | 0               | Routes that read a body with no schema                                                      |
| `route-auth-baseline`           | a reviewed list | Routes with no guard the scanner can see, each classified in `route-auth-classification.ts` |
| `kv-direct-access-baseline`     | 0               | Calls to the KV store outside a repository                                                  |
| `kv-store-importers-baseline`   | 0               | Server files that import the KV store outside `repositories/`                               |
| `raw-fetch-baseline`            | about 10        | `fetch()` calls that go round the API client                                                |
| `contract-coverage-baseline`    | grows           | Responses checked against a shared contract                                                 |
| `source-lines.json`             | empty           | Files allowed more than 600 counted lines (§4.3)                                            |
| `bundle-size-baseline.json`     | falls           | Entry, total and image bytes (§9)                                                           |

Held at 0: `depcruise-baseline`, `deno-check-baseline`, `eslint-warning-baseline` and
`npm-audit-baseline`. Coverage has floors that only go up. They are in
`vitest.config.ts` for the app and `quality/vitest.config.server.ts` for the Edge
Functions.

---

## 3. WS0: the security items left

- **S4, the signing key.** The operator step comes first: the certificate secrets, then
  `NW_ESIGN_REQUIRE_ENV_CERT=true` (`STATUS.md`). Then delete the fallback in
  `esign-pdf-protect.ts` and what it stored. Done when the environment is the only place
  the code can read the key from.
- **S11, WS0.2's remaining half.** The public forms' limiter (`public-form-rate-limit.ts`)
  reads a count and then writes it, so requests that arrive together can all pass. Use a
  counter in Postgres, as sign-in does (migration `20260821210412`). Done when a test
  that sends requests at once admits only the limit.

---

## 4. WS1: the app's code

### 4.2 The seven quote wizards share one submit path (A4)

Each wizard has its own copy of the draft helpers and posts with a raw `fetch`. Move both
into one shared module on the API client, one wizard per pull request. Pin the request a
wizard sends with a test first, and compare it after. Done when one module holds the
helpers and no wizard calls `fetch`.

### 4.3 Files over 600 lines (F2)

[Source limits](../quality/baselines/source-lines.json) lists each file that is still
over the 600-line rule, tests included. ESLint counts without blank and comment lines,
stops each file growing and gives a new file 600. To see the largest:

```bash
node -e "console.table(Object.entries(require('./quality/baselines/source-lines.json')).sort((a, b) => b[1] - a[1]).slice(0, 20))"
```

Cover the behaviour first. Move one responsibility at a time, keep the public exports,
and lower or remove the file's entry in the same pull request. Done when the map is empty.

### 4.4 Publications and social media on the API client (A14, F10)

The `api/` folders of these two modules hold more than half of the raw `fetch` calls, so
they miss the retry, the token refresh and the typed error. Move one endpoint at a time.
Done when both folders call only the API client.

### 4.6 More responses on shared contracts (F8)

`src/shared/contracts` checks a response against a schema at run time, and only a few
responses use it. Add the client profile, publications and AI Intelligence
(`advice-engine`) when you touch them, and delete the hand-written type each one
replaces. Done when those three are checked and `contract-coverage-baseline` has risen
with each.

---

## 5. WS2: the server's code

### 5.1 One token check

`fna-auth.ts`, `ai-advisor.ts`, `ai-intelligence.ts` and `tasks-digest-routes.ts` still
verify a token themselves. Move them onto `auth-mw.ts`. The needs analyses' error answers
must not change; their suspension tests are the harness. Done when
`auth-implementations-baseline` is 0.

### 5.3 A schema on every route that reads a body (A5, A22)

Write each schema from what the handler reads, not from memory, and use
`validateOptionalBody` where an absent body is allowed. About five routes a pull request.
Done when `route-validation-baseline` is 0.

---

## 6. WS3 — Data layer (the scaling ceiling, long pole)

Sequenced after WS0; runs in parallel with WS1/WS2. The order inside matters:

1. **Repositories first (S5 enabler).** Migrate the hot read paths —
   `reporting-service` dashboard, tasks, publications-admin — onto the seeded
   repository layer with bounded, paginated reads and explicit truncation
   handling. Migrate one namespace per PR. Lower the direct call and
   importer baselines as each set of callers moves behind its repository.
   _Gate:_ no unbounded `getByPrefix` on any request path (make this the F9
   test). Reads past 1,000 rows have been complete since 2026-12-27
   (`kv-store-paging.test.ts`), so what is left here is their cost.
2. **Promote entities to Postgres (Stage D).** `clients` → `applications` →
   `tasks` → `policies` → `communications`, each via the proven FNA-intake
   pattern: migration + RLS → dual-write → backfill → read-flag → cutover.
   Because reads go through repositories by then, each cutover is a repository
   swap. One entity per epic; `clients` first (highest
   query pressure, most cross-feature reads). The `policies` step also retires
   the two whole-namespace reads of `policies:client:*`, behind the Review
   tab's policy index and the portfolio table's book (§9a item 6).
   _Gate per entity:_ migration + RLS committed, backfill script, flag
   cutover, KV path retired.
3. **KV stays** for genuinely schemaless/ephemeral state (drafts, rate-limit
   counters, job markers) — that is the design, not a compromise.

- **Effort:** L/L. This is the largest engineering item in the roadmap;
  everything else gets cheaper once it exists (dashboards stop loading entire
  namespaces into one isolate).

---

## 7. WS4: the platform

1. **P1.1, the anon key sent as a bearer.** For each call, decide. A public endpoint needs
   no bearer. Any other call moves to the API client, and some of those may not work today.
   §4.2 and §4.4 remove many. Done at 0, and then lint refuses the pattern.
2. **Stage E, a function for the public routes.** Needed only for item 3.
3. **P1.3, `verify_jwt = true`: re-assessed in August 2026, not worth doing first.** The
   gateway accepts the public anon key, which every visitor's browser has, so the change
   stops only a request with no token at all. A mistake breaks sign-up, the forms and
   every signing link while the health checks stay green. **Do this instead:** deny by
   default inside `createApp()`, from `PUBLIC_BY_DESIGN_ROUTES`, so that a route not on
   the list refuses a caller with no session. Done when a new route without a guard fails
   closed and a test proves it. If the change is ever made, make it attended and from that
   list, never from one written by hand (`public-surface-inventory.test.ts`).
4. **Split the main function (Stage E).** It is close to its deploy guard, which cannot
   move again (`STATUS.md`, "Standing constraints"), and its size adds about
   1.2 s to every call ([measured in October 2026](runbooks/edge-function-latency.md)). Two
   candidates: e-sign, the heaviest imports and the most sensitive code, and the busiest
   admin reads. Load the PDF and crypto libraries inside their routes. Compare
   `npm run metrics` before and after. Done when the main function is well under its guard
   and its routes start faster.
5. Metrics: done. `npm run metrics`
   ([`runbooks/edge-function-metrics.md`](runbooks/edge-function-metrics.md)).

---

## 8. WS5: tests and CI

1. A smoke check that blocks a bad deploy (A8): done.
   `scripts/ops/post-deploy-smoke.mjs` runs after each function is deployed.
2. **A contract test for every route family.** Mount the real router, mock only what
   leaves the process, and check status, access and validation. A new route comes with one;
   an old route gets one when you touch it.
3. Browser journeys in CI (A9): done. `e2e-smoke` runs sign-in, quote and signing on
   every pull request ([`e2e/README.md`](../e2e/README.md)).
4. **Two CI steps that nothing reads (A11).** The FNA intake and form prefill steps in
   `quality-check.yml` write an `.exit` file that no job checks, and their suites also run
   in the main test step. Delete the steps, or make the job fail on them.

---

## 9. The bundle budget

Lower `entryGzipBytes` in `quality/baselines/bundle-size-baseline.json` on purpose as the
entry shrinks, instead of only stopping growth. After a build, `npm run bundle:check`
shows the slack.

---

## 9a. Policy data: outside agents (feature track)

An outside agent changes policy details through the portfolio table
([`runbooks/portfolio-table.md`](runbooks/portfolio-table.md)). Why there are two write
paths, and why agent updates need no approval, is in `STATUS.md`. Item 4 waits for a real
agent's traffic, so that the limit fits how an agent behaves.

1. **Issue each agent its own token**, then revoke `shared`. An operator step.
2. One token per agent: done, 2026-10-01.
3. **Retire the shared Vault secret.** Nothing reads
   `public.verify_portfolio_table_token` any more. Once `shared` is revoked, a migration
   drops the function and deletes the secret. Done when neither exists in production and
   no code names them.
4. **Limit how often a token may call.** Use the Postgres limiter sign-in uses, keyed on
   the agent's name. Every call reads the whole policy namespace until item 6 lands.
5. Whether agent updates wait for approval: decided by the owner on 2026-10-01. They do
   not. Do not add a review step without a new decision. A worker recalculates the client's
   totals after a write ([how](runbooks/client-totals-refresh.md)).
6. **Indexed reads.** `listPoliciesForProviderCategory` reads every `policies:client:*` row
   to build one book. This comes with §6's move of `policies`;
   `repositories/integration-book-repository.ts` is the seam. Done when no portfolio route
   reads the whole namespace.
7. **A hand-over for an agent that has only the Supabase connector.** It writes policy
   values straight into `policies:client:*`, so locked fields are not honoured, nothing is
   recorded in `integrationSyncHistory`, and a write can race the document worker. Give it
   a table of rows that a worker applies with `applyPortfolioRows`. Done when no agent
   writes `kv_store_91ed8379` directly.

---

## 9b. The store app: Android and iOS (feature track)

The Capacitor shell is in place. How it works is in
[`architecture/mobile-app.md`](architecture/mobile-app.md), and the rules for screens are
Guidelines §8.7 and §8.8. Nothing below blocks the website.

1. **Accounts.** An operator step, and the slow part. Enrol the practice as an organisation
   with Apple and Google; both verify the company, which can take weeks. Confirm the app ID
   `co.navigatewealth.app` first: it cannot change after the first submission.
2. **Run it on phones.** Install the debug APK from the `Mobile Build` workflow on an
   Android phone, and build to an iPhone from a Mac once the Apple account exists. Check
   sign-in, the splash and the safe areas. Nothing here has been seen on a device.
3. **Shared helpers for downloads, new tabs and sharing**, then move the portal's document
   flows onto them. Add a ratchet so inline `window.open` cannot grow.
4. **Notifications.** Built, and off until the two Firebase secrets are set
   ([`architecture/push-notifications.md`](architecture/push-notifications.md)). iPhones in
   the store app also need item 1, for Apple's push key. Registration from the store app has
   not run on a phone.
5. **Biometric unlock and deep links.** Face ID or fingerprint to reopen a kept session, and
   links that open reset password and verify email in the app.
6. **The client portal, built to §8.7.** The app is for clients first and is only as good as
   these screens.
7. **Release.** Signing keys as repository secrets, a release workflow, the store listings
   and the privacy answers both stores ask for. Decide there whether analytics runs in the
   app.
8. **Capacitor 9**, when `.nvmrc` moves to Node 24.

---

## 9d. The will builder (feature track)

A signed-in client drafts and updates their own will in the portal. A questionnaire gathers
the details, Claude drafts the will inside a frame the code controls, and the issued
document carries a verification code. It is built, and one setting in AI Management
decides whether clients and visitors are offered it. The code is
`src/supabase/functions/wills/`, `src/shared/wills/` and
`src/components/portal/will-builder/`.

**How a will is written.** The rules in `src/shared/wills/` read the answers and decide what
the will must contain. Code inserts the fixed clauses; a model never writes them. Claude
drafts the clauses that vary from tokens that stand for people and assets, so no name,
identity number or address reaches it (GUIDELINES §24.2). Code checks the draft, a second
request reviews it, and only then is the PDF made, stored and fingerprinted.

**Decided by the owner (11 December 2026).**

- The first executor is Wealthfront (Pty) Ltd, trading as Navigate Wealth. The client may
  add one co-executor, who must be a natural person.
- The will fixes the executor's fee at 3.5% of the gross value of the assets and 6% of the
  income collected after death, plus VAT where applicable, paid to Wealthfront. The figures
  are in `src/shared/wills/willLaw.ts`.
- A will the rules class as complex is drafted but held for an adviser before the client
  receives it. Simple and family wills are issued at once.
- The builder ships dark: hidden from clients until an attorney has read the fixed clauses,
  and switched on by the owner.

**Two limits in law that shape it.** A will cannot be signed electronically (Electronic
Communications and Transactions Act 25 of 2002 s4(4)), so the client prints it and signs in
ink before two witnesses; the e-sign module is not used. An updated will has no effect until
it is signed, so the earlier signed will stays in force and the portal says so.

**Before the setting is switched on.** `ANTHROPIC_API_KEY` is saved; an attorney has read
the fixed clauses; it is confirmed that Wealthfront may administer estates for a fee
(Regulation R910 of 1968 limits who may); and an admin has drafted, issued and downloaded a
will with a real sign-in, and its code checks out on `/verify`. None of the screens has been
opened with a real sign-in yet.

Slices 1 to 13 are done: the rules (1), the fixed clauses (2), the drafting tasks (3), the
function (4), the Claude client (5), drafting (6), the review pass (7), stored wills drafted
in the background (8), the PDF (9), issue (10), the public check (11), the portal
questionnaire and its setting (12) and the Get a Quote entry (13). Left:

14. **Updates and review.** The adviser's list and the email to the adviser are done. Left:
    - **The signed copy.** The client uploads the will once signed and witnessed, kept
      privately beside the issued one.
    - **Updates.** Reopen a will with what has changed on the profile since.
15. **The admin drafts on the same engine**, and the OpenAI will chat is retired
    (`will-chat-service.ts`). That chat decides a will is finished by finding the words "LAST
    WILL AND TESTAMENT" in a reply.

---

## 9e. The audit trail (feature track)

What is in place is in `STATUS.md` ("The admin audit trail is append-only"). Slices 1 (the
record) and 2 (every staff write) are done.

3. **Sign-ins and refusals.** Staff sign-in and sign-out, and requests the server refused
   (403), so the trail also shows who tried what. Done when a sign-in and a refused request
   each appear within a minute. It adds to the main function, so check the room first
   (`node scripts/build/strip-edge-function.mjs --check`).

---

## 10. The order

1. **§3**, which closes the last open security findings.
2. **§7.4**, because the main function's size limits every server feature and slows every
   call.
3. **§5.1, §5.3 and §7.3's deny by default**, which together make a forgotten guard fail
   closed.
4. **§6**, the long one, one entity at a time.
5. **§4** and §8.2, a little with each change in the files they name.

Feature tracks (§9a to §9e) run beside these.

---

## 12. When this roadmap is finished

- No open finding in the remediation plan's critical and high sections.
- Every file in §1 is at its target.
- A route with no guard refuses a caller with no session.
- `clients` and `applications` are served from Postgres tables with RLS, and no request reads
  a whole namespace.
- Every route family has a contract test.

---

## 13. Finished sections

The numbers stay because code and documents cite them. How each was done is in
[`archive/2026-12-status-history.md`](archive/2026-12-status-history.md).

| Section                            | What it was                                                                                                                                                                                     | Where it is now                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| §3, WS0.1, 0.3, 0.4 and 0.6 to 0.9 | Escaped emails (S10), the Markdown preview (S9), tokens out of analytics (S8), migrations that match production (D2), the error recorder off the request path (A17), schemas nothing used (A19) | In the code. A10 was closed by decision (`STATUS.md`, "Deliberate fallbacks")                      |
| §4.1                               | Module boundaries                                                                                                                                                                               | `quality/dependency-cruiser.cjs`, held at 0                                                        |
| §4.5                               | The app shell in one folder                                                                                                                                                                     | `src/app/`                                                                                         |
| §4.7, §9 (A7)                      | Dead weight, and picture originals nobody serves                                                                                                                                                | `scripts/build/generate-figma-webp.mjs`, `figma-asset-weight.test.ts`                              |
| §5.2                               | The largest server files split                                                                                                                                                                  | §4.3 tracks the rest                                                                               |
| §5.4                               | `createApp()` (A18)                                                                                                                                                                             | `src/supabase/functions/server/create-app.ts`                                                      |
| §5.5                               | Every unguarded-looking route classified                                                                                                                                                        | `route-auth-classification.ts`                                                                     |
| §9c                                | The calculators, with item 16.4, the public set                                                                                                                                                 | `src/shared/calculators/`, [Resources README](../src/components/admin/modules/resources/README.md) |
