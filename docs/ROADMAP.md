# Navigate Wealth — Refactoring Roadmap

> **What this is.** The single, current answer to _"what would we do to reduce
> technical debt, improve readability and code organisation, and make this
> application top-quality production grade?"_ — verified against `main` at
> commit `255f708` on 2026-08-22, after the Stage A/B/C architecture work and
> the P1 auth keystone landed.
>
> **How it relates to the other docs.** This roadmap does not replace them; it
> consolidates what _remains_ after their partial execution:
>
> - [`STATUS.md`](STATUS.md) — what is true today (system shape, deliberate
>   fallbacks, open operator items).
> - [`archive/2026-08-architecture-remediation-plan.md`](archive/2026-08-architecture-remediation-plan.md) — archived: the security/correctness fix
>   list (P0–P4) with per-finding evidence. Finding IDs (S4, A5, …) used below
>   are defined there.
> - [`archive/2026-08-architecture-enhancement-plan.md`](archive/2026-08-architecture-enhancement-plan.md) — archived: the target-state blueprint
>   (module contract, layering, fitness functions F1–F10, Stages A–F).
> - **This doc** — the sequenced execution roadmap for everything still open,
>   re-verified against the working tree rather than carried forward from
>   memory. Work it top-down; tick items off here and in the ledger.
>
> **Rule inherited from both plans:** every item below must be re-verified
> against source before acting on it. Four remediation items were stale by the
> time they were picked up; treat this snapshot the same way.

---

## 1. Where we actually are (verified 2026-08-22, HEAD `255f708`)

### 1.1 What is already done — do not redo, do not regress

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

### 1.2 The measured debt that remains

> **The live count for every ratchet below is the file itself**, under
> `quality/baselines/`. This table deliberately does not copy those numbers: the
> copies in an earlier revision drifted badly (it claimed 210 boundary violations
> and 55 lint warnings when both had already been burned down to 0). Read the
> baseline file for "where are we"; read this table for "where are we going".

| Ratchet / measure                                                             | Target                        | Meaning                                                          |
| ----------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------- |
| `quality/baselines/anon-key-bearer-baseline`                                  | 0                             | SPA call sites still sending the public anon key as a bearer     |
| `quality/baselines/auth-implementations-baseline`                             | 2                             | Hand-rolled token verifiers (target: `auth-mw` + login itself)   |
| `quality/baselines/auth-without-authz-baseline`                               | ~2                            | Handlers that authenticate and discard the answer                |
| `quality/baselines/route-validation-baseline`                                 | 0                             | Body-reading mutating routes with no schema                      |
| `quality/baselines/route-auth-baseline`                                       | reviewed list                 | Routes with no visible guard (includes public-by-design)         |
| `quality/baselines/depcruise-baseline`                                        | **met** — 0, rules at `error` | Module-boundary violations                                       |
| `quality/baselines/kv-direct-access-baseline`                                 | 0                             | Call sites reaching `kv_store` instead of a repository           |
| `quality/baselines/kv-store-importers-baseline`                               | 0                             | Server modules importing `kv_store` outside repositories         |
| `quality/baselines/raw-fetch-baseline`                                        | ~10                           | Raw `fetch()` past the API client                                |
| `quality/baselines/eslint-warning-baseline`                                   | **met** — 0                   | Warning ratchet; next step is stepping the file-size budget down |
| `quality/baselines/contract-coverage-baseline`                                | grows                         | Validated response call sites (floors a gain, fails on falls)    |
| `quality/baselines/npm-audit-baseline`                                        | 0                             | High/critical advisories                                         |
| `quality/baselines/deno-check-baseline`                                       | **met** — hold at 0           | Edge type errors                                                 |
| Backend coverage (floored)                                                    | 40%+                          | `quality/vitest.config.server.ts`, ratchets up only              |
| SPA coverage (floored)                                                        | 50%+                          | Excludes backend; per-layer by design                            |
| [Source files over 600 counted lines](../quality/baselines/source-lines.json) | 0                             | Individual ESLint limits under §4.3                              |

### 1.3 Security remainder — still open at HEAD, re-verified today

These survived the P0/P1 push and are the only items below that outrank
"organisation" work:

- **S4 (partial).** `NW_ESIGN_PLATFORM_P12_BASE64` env path exists, but the
  plaintext KV fallback (`esign_config:platform_signing_cert`,
  `esign-pdf-protect.ts:47,171,200`) is still read **and written**, and the
  unbounded `GET /kv-store/:key` reader can still fetch it.
- **S8.** The signer token still rides `/sign?token=` with no analytics
  scrubber and no `history.replaceState` cleanup (no `beforeSend`/`replaceState`
  anywhere in the SPA).
- **S9 (half).** `AIWritingPanel` now sanitizes; `MarkdownPreview.tsx` still
  renders its own markdown with a working `javascript:` URI link rule.
- **S10.** `quote-request-routes.ts`, `contact-form-routes.ts`,
  `consultation.ts` still build staff-facing email HTML with **zero**
  `escapeHtml` calls on anonymous input.
- **S11 (partial).** The atomic Postgres limiter landed for auth
  (`20260821210412_atomic_auth_rate_limit.sql`); public lead-gen forms remain
  email-keyed (rotate address → unlimited) and KV limiters still fail open.
- **P1.1.** 78 anon-key bearer call sites (ratcheted, not banned).
- **P1.3.** `verify_jwt = false` — flipping it requires the `public` sibling
  function split (Stage E's first slice).
- **D2 — CLOSED 2026-08-24.** Reconciled against production with database
  access: every applied version now has a matching file (five carrying verbatim
  applied SQL), the five untracked tables are captured in an idempotent
  baseline, and two mis-stamped files were corrected. Two live defects were
  found and fixed in the process: the unapplied H-12 RLS tightening (a client
  could mutate a submitted FNA, or self-accept it) and 1,084 duplicate indexes
  on the KV table (1,573 MB of indexes on 8 MB of data; every write maintained
  1,085 B-trees). See `supabase/migrations/README.md` for what remains open.
- **A10.** Deprecated `SUPER_ADMIN_EMAIL` const: still present with production
  call sites, including the recovery-route lockout.
- **A17. Closed 2026-12-06.** The error-path recorder left the request path
  in WS0 (0.8); the signed-in and server issue rows are now one row per
  fingerprint, and every occurrence is also a row in
  `public.quality_issue_events`. (**A18 closed 2026-08-24** — see §5.4.)

---

## 2. The shape of the work

Six workstreams. **WS0 is sequenced first and is small**; WS1–WS5 are the
refactoring proper and can run as parallel tracks afterwards (or interleaved —
each item is an independent, reviewable slice). Effort: S = hours, M = 1–3
days, L = a week-plus of slices.

```
WS0  Close the security remainder      S4 S8 S9 S10 S11 · A10 · D2 · A17          (mostly S/M)
WS1  Frontend organisation             boundaries · wizards · god files · app/    (L, slices)
WS2  Backend organisation              layering · god services · validation      (L, slices)
WS3  Data layer                        repositories · bounded reads · Postgres   (L, long pole)
WS4  Platform & deployability          public split · verify_jwt · esign fn ·    (M/L)
                                       metrics · P1.1 burn-down
WS5  Delivery confidence               backend tests · smoke · e2e · CI cleanup  (M, ongoing)
     Assets & bundle hygiene           A7 images · Quill CSS · dead weight       (S/M, batch)
```

---

## 3. WS0 — Close the security remainder first (days)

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

---

## 4. WS1 — Frontend organisation & readability

The SPA's problem is not structure-in-the-large (the admin module convention is
good and 27/28 modules follow it); it is **enforcement gaps and a long tail of
god files**. Work the ratchets down; never mass-rename.

### 4.1 Boundary violations (F1) — DONE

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

### 4.2 De-duplicate the seven quote wizards (A4)

Verified today: 7 wizards, **8,384 lines**, sharing byte-identical
`loadDraft/saveDraft/clearDraft/formatCurrency/parseCurrencyToNumber/StepIndicator`,
all raw-fetching past the API client — and this is the untested public revenue
path.

- **How:** extract `useWizardDraft` + shared `<StepIndicator>` + one shared
  submit function on the API client into
  `src/components/pages/quote/shared/`; migrate one wizard per PR with a
  submit-path test added in the same PR (test-first: capture the exact request
  payload before refactoring, assert it unchanged after).
- **Payoff:** ~2,500–3,000 lines deleted, 7 files drop below the size budget,
  `quality/baselines/raw-fetch-baseline` and `quality/baselines/anon-key-bearer-baseline` both fall, and the
  revenue path gains its first tests.
- **Effort:** M/L. **Gate:** shared module + 7 slim wizards, each with a
  submit test; ratchets lowered.

### 4.3 Split the god components (F2 burn-down)

[Source limits](../quality/baselines/source-lines.json) lists each remaining
exception to the 600-line rule, including tests. To plan the next split,
sort the current limits by size.

```bash
node -e "console.table(Object.entries(require('./quality/baselines/source-lines.json')).sort((a, b) => b[1] - a[1]).slice(0, 20))"
```

ESLint excludes blank lines and comment-only lines. It rejects growth in
each file independently and gives new files 600 lines. Pull request tests
reject new exceptions and higher limits. Keep the warning allowance at zero.

Cover the behaviour first. Move one responsibility at a time, preserve public
exports and lower or remove the matching entry. Keep raw line counts separate
when reviewing the longest files.

- **Effort** L, across releases. **Finish** when the source limit map is empty.

### 4.4 Converge the two raw-fetch stragglers (A14, F10)

`publications/api.ts` (76 raw fetches, 1,441 lines) and `social-media/api.ts`
(27) hold 103 of the 185 raw-fetch sites. Migrate them onto the shared API
client endpoint-by-endpoint (each endpoint is a tiny, testable diff), which
also gives those modules retry, 401-refresh, and typed `APIError` for free.

- **Effort:** M each. **Gate:** `quality/baselines/raw-fetch-baseline` drops ~103; the
  remaining legitimate sites (signer-facing anon calls) are individually
  commented.

### 4.5 Consolidate the app shell into `src/app/` (Stage A leftover) — **DONE 2026-10-08**

`src/app/` now holds `App.tsx`, `AppRoutes.tsx`, `AppProviders.tsx` and
`router/createAppRouter.tsx`; `main.tsx` stays at `src/`. `AdminDataPrefetch`
stays in `components/providers/` because admin modules and the API client use
it, so it is not shell code. A pure move: imports rewritten, no behaviour
change, build and tests green.

### 4.6 Shared contracts adoption (Stage C continuation)

`src/shared/contracts` has its mechanism, its ratchet, and one adopter. Grow
it along the seams that already burned us: the client profile, envelope, and
publications/advice-engine responses — the last two because their hand-written
`types.ts` files (1,291 and 1,287 lines) are the drift risk F8 exists for.
43 scattered `types.ts` files under `src/components` re-export from contracts
as they are touched; duplicated shapes are deleted, not maintained.

- **Effort:** M (ongoing). **Gate:** `quality/baselines/contract-coverage-baseline` rises with
  each adoption; publications/advice-engine `types.ts` shrink to re-exports.

### 4.7 Dead weight and readability batch (A13, A15) — **DONE (verified 2026-10-08)**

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

---

## 5. WS2 — Backend organisation & readability

The edge function's target layering is `transport → service → repository →
store` (enhancement plan §3). The layer exists; the migration doesn't. Three
moves matter:

### 5.1 Finish the auth consolidation (5 → 2 verifiers)

`fna-auth.authenticateUser` is the real merge candidate: both gateways now
apply the same suspension policy, so delegating `fna-auth` to `auth-mw` is a
maintenance refactor, not a security fix — but it touches every FNA route's
error contract, so do it as its own PR with the existing 9-test suspension
suite as the harness. The AI modules' adviser-book checks become
authorization adapters over `auth-mw` rather than parallel verifiers.

- **Effort:** M. **Gate:** `quality/baselines/auth-implementations-baseline` 5 → 2 (auth-mw +
  the login endpoint itself); all FNA/suspension tests green unchanged.

### 5.2 Split the god services along the layering (§3.2)

Current worst, re-measured: `resources-service.ts` (1,725),
`quote-request-routes.ts` (1,580) (`honeycomb-service.ts`, 1,613, was removed
with Honeycomb on 2026-11-24),
`ai-advisor.ts` (1,443), `communication-service.ts` (1,387),
`integrations-portal-worker-routes.ts` (1,142). Split by responsibility, not
line count — each becomes `*-routes` (transport) + `*-service` (logic) +
`*-repository` (data), following the proven `integrations.ts` playbook: one
route group per PR, pure move first, same response shapes, contract test
before and after. `quote-request-routes.ts` doubles as WS0's S10 fix — do the
escaping first, split second.

- **Effort:** L (slices). **Gate:** no server module above the current lint
  budget; each split lowers `quality/baselines/eslint-warning-baseline`.

### 5.3 Burn down the validation ratchet (A5/A22 continuation)

35 body-reading mutating routes remain unvalidated. Derive each schema from
the handler's own destructuring (the A19 lesson: never write the schema from
imagination), use `validateOptionalBody` where absent-body tolerance is
load-bearing, ~5 routes per PR.

- **Effort:** M. **Gate:** `quality/baselines/route-validation-baseline` → 0; malformed bodies
  get typed 400s on every mutating route.

### 5.4 Make the entry point testable (A18) — **DONE 2026-08-24**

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

### 5.5 Review the route-auth list (F3) — **DONE 2026-08-24**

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

## 7. WS4 — Platform, deployability & the last of the keystone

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

---

## 8. WS5 — Delivery confidence (tests, smoke, CI)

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

---

## 9. Assets & bundle hygiene (batch, high visual payoff)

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

---

## 9a. Policy data — the two update paths (feature track)

_Added 2026-09-30, after the portfolio table landed on `main`._

Policy details now change two ways. Both publish through `publishSyncRun`, so
locked fields, provenance and client totals behave identically; they differ in
who drives them and whether an adviser approves the change first.

| Path                       | Driven by                                                                                                                  | Before anything is written                   | Where it lives                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Native policy update agent | The portal worker, and the Review tab's template upload                                                                    | A staged run that an adviser publishes       | `integrations-portal-*`, `scripts/portal-worker/`                                                          |
| Portfolio table            | The Integrations **Portfolio** tab (download, amend, upload) and an external agent calling `/integrations/portfolio-table` | Its own preview or `dryRun`, then it applies | `integrations-portfolio-table-*`, contract in [`runbooks/portfolio-table.md`](runbooks/portfolio-table.md) |

A policy's PDF has its own two doors, both through
`replacePolicyDocumentForPolicy`: the app's upload, and, for an agent with no
login, a hand-over through SQL that a worker stores — **DONE 2026-10-01**
(migration `policy_document_intake`, contract in
[`runbooks/policy-document-intake.md`](runbooks/policy-document-intake.md)).

The owner is still building the native agent; nothing below changes it. What
remains for the external path, in order:

1. **Issue each agent its own token**, check that its first `dryRun` gets a
   200 back, then revoke `shared`. This is an operator step, listed in
   [`STATUS.md`](STATUS.md). Items 4 and 5 wait for a real agent's traffic, so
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
   ([`runbooks/client-totals-refresh.md`](runbooks/client-totals-refresh.md)).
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

---

## 9b. The store app — Android and iOS (feature track)

The Capacitor shell is in place: both native projects, the brand icon and
splash, the detection the web app needs, and a workflow that builds both. How
it works and what a WebView does differently is in
[`architecture/mobile-app.md`](architecture/mobile-app.md). The rules for
screens are Guidelines §8.7 and §8.8. Nothing below blocks the website.

In order:

1. **Accounts — operator, and the slow part.** Enrol the practice in the Apple
   Developer Program and Google Play Console as an organisation; both verify
   the company and can take weeks. Confirm the app ID `co.navigatewealth.app`
   first: it cannot change after the first store submission. The Firebase
   project exists (`navigate-wealth-app`), with both apps registered.
2. **Run it on phones.** Install the debug APK from the `Mobile Build`
   workflow on an Android phone. Build to an iPhone from a Mac once the Apple
   account exists. Check sign-in, the splash and the safe areas, and fix what
   the first real run shows. Nothing here has been seen on a device.
3. **Shared helpers for downloads, new tabs and sharing**, then move the
   portal's document flows onto them. Add a ratchet so inline `window.open`
   cannot grow.
4. **Notifications.** Built in slices, PWA first, in
   [`architecture/push-notifications.md`](architecture/push-notifications.md).
   All five slices are built: the device table, the delivery log and the
   `notifications` function that sends through Firebase (1); the PWA opt-in
   (2); the push outbox fed by delivered emails, starting with e-sign (3);
   more events and the admin's view on the client profile (4); and
   registration from the store app (5), not yet run on a phone. Push stays
   off until an operator sets the two Firebase secrets that page lists.
   iPhones in the store app also need item 1, for the Apple push key.
   Message text stays generic (§23.4).
5. **Biometric unlock and deep links.** Face ID or fingerprint to reopen a
   kept session. Universal links and app links so reset-password and
   verify-email open in the app.
6. **The client portal itself, built to §8.7.** The app is for clients first
   and is only as good as these screens.
7. **Release.** Signing keys held as repository secrets, a release workflow,
   the store listings, and the privacy answers both stores require. Decide
   there whether analytics runs in the app.
8. **Capacitor 9**, when `.nvmrc` moves to Node 24.

---

## 9c. Calculators (feature track)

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

## 9d. The will builder (feature track)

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

---

## 9e. The audit trail (feature track)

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

---

## 10. Suggested sequencing

Dependency-ordered, not calendar-ordered; each cell is a stream of small PRs
under the AGENTS.md finalization protocol (verify locally → PR → auto-merge).

| Order        | Do                                                                                                                  | Why now                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Now**      | WS0 punch list (0.1–0.9)                                                                                            | Open exposures; every item small and fully specified     |
| **Next**     | ~~§5.4 `createApp()`~~ · ~~§8.1 blocking smoke~~ · §8.4 CI tail · ~~§4.5 `src/app/`~~ · ~~§4.7~~ + §9 hygiene batch | Cheap, independent, unlock testing + Stage E             |
| **Then**     | §4.2 quote wizards · §4.4 raw-fetch convergence · §5.3 validation → 0 · §5.5 route-auth review · §5.1 auth 5→2      | Burns four ratchets hard; feeds P1.1                     |
| **Then**     | §7.1 P1.1 → 0 · §7.2–7.3 public split + `verify_jwt=true`                                                           | The keystone's final flip; needs §5.5's inventory        |
| **Parallel** | §4.1 boundaries → 0 · §4.3/§5.2 god-file splits · §4.6 contracts · §6 repositories → Postgres · §8.2 contract tests | Long-running strangler tracks; touch-it-you-fix-it       |
| **Later**    | §7.4 esign function split · ~~§7.5 metrics~~ · §8.3 e2e growth · budget steps 800→600                               | Need the earlier structure; do from data, not assumption |

**New feature work continues throughout** — WS0 is the only stop-the-line
block. Everything else rides touch-it-you-fix-it plus dedicated slices. The
policy-update paths in §9a are such a feature track: their first item is an
operator step, and the rest wait for the first external agent's real traffic.

---

## 10a. Running the Deno gate locally (do this — it is not optional)

`npm run typecheck:deno` is the one CI gate the SPA `tsc` run cannot stand in
for: `tsconfig.typecheck.json` **excludes the edge source**, so an edge-only
type error passes every other local gate and fails only in CI. WS0 shipped one
that way — replacing an `if (email && ...)` guard with a boolean helper dropped
the type narrowing the guard had been providing, and nothing local noticed.

The ledger says this check is "not verifiable in restricted sandboxes". That is
half right, and the useful half is the other one:

```bash
# deno.land is blocked, but the same binary ships on npm
npm i --no-save --prefix /tmp/denoenv deno@2.8.1     # match CI's pin exactly
NO_COLOR=1 /tmp/denoenv/node_modules/.bin/deno check \
  --config src/supabase/functions/server/deno.json \
  src/supabase/functions/server/index.tsx 2>&1 | tee /tmp/deno.log

# The sandbox blocks jsr.io, so supabase-js types do not resolve and ~34
# SPURIOUS TS7006 implicit-any errors appear on its callback parameters.
# Filter them out and the remainder is real:
grep -E '^TS' /tmp/deno.log | grep -v TS7006     # must print NOTHING
```

**The usable signal is "zero non-TS7006 errors", not "exit 0".** That
distinction is what makes the gate runnable here at all — it caught the WS0
regression on the first try once the filter was applied, and it reproduced the
CI failure exactly (34 artifacts + 1 real error). Treat a non-TS7006 error as a
CI failure you have already been told about.

---

## 11. Working rules (how this stays landed)

1. **One reviewable slice per PR**, verified locally per `AGENTS.md` (format,
   lint, typechecks, depcruise, tests with coverage, build) before commit;
   auto-merge armed, never "waiting on CI".
2. **Every slice moves a ratchet or holds one.** If a PR fixes debt, lower the
   corresponding baseline **in the same PR** — the notice now prints when
   there's slack; act on it. A refactor that doesn't move a number should say
   which number it protects.
3. **Pure move first, behaviour later.** Splits and migrations change no
   response shapes; characterization tests pin behaviour before the move.
4. **Schemas from code, not imagination** (A19). Derive validation from the
   handler's actual reads; derive contracts from the actual wire shape.
5. **Re-verify before acting.** Four remediation items were stale when picked
   up; check the finding against source, and check `git log` for the file,
   before starting.
6. **Capabilities get wired the day they're written.** The five instances of
   written-but-unconnected safety code are the house failure mode. A mechanism
   PR is not done until something calls it and a test fails when it's removed.
7. **Update [`STATUS.md`](STATUS.md)** when state changes; append incidents to
   [`INCIDENTS.md`](INCIDENTS.md). Mark items done **here** with date + commit,
   the way the remediation plan does.

---

## 12. Definition of "top-quality production grade" — exit criteria

The enhancement plan §11 checklist remains the target state. In ratchet terms,
this roadmap is complete when:

- [ ] WS0 punch list empty; no open finding in the remediation plan's CRITICAL/HIGH sections.
- [ ] `verify_jwt = true` in production; public surface served by its own function.
- [ ] `quality/baselines/anon-key-bearer-baseline`, `quality/baselines/route-validation-baseline`,
      `quality/baselines/depcruise-baseline`, `quality/baselines/kv-direct-access-baseline`
      and `quality/baselines/kv-store-importers-baseline` all **0**, with
      depcruise rules and `max-lines` promoted to `error`.
- [ ] `quality/baselines/auth-implementations-baseline` = 2; `quality/baselines/raw-fetch-baseline` ≤ ~10, each
      survivor individually justified in code.
- [ ] File-size budget at 600 with zero warnings; no file in `src/` over
      1,000 raw lines.
- [ ] `clients` and `applications` served from Postgres tables with RLS and
      migrations; no unbounded `getByPrefix` on any request path.
- [ ] Backend coverage ≥ 40% statements and floored there; every route family
      has a contract test; a blocking post-deploy smoke guards every edge deploy.
- [ ] Three seeded e2e journeys required in CI. _(1 of 3 landed 2026-08-25 — credential-free, reporting but not yet required.)_
- [ ] `imageBytes` < 50 MB; entry gzip budget stepped down and held.
- [x] Metrics answer error-rate and latency per route family; request IDs
      already thread through logs. (`npm run metrics`, 2026-08-25.)
- [ ] The ledger's Section 2 rubric has no unchecked boxes left that map to
      engineering work (operational items — backups, DR drills, POPIA/FAIS
      process — tracked separately by the operator).

---

_Prepared 2026-08-22 against `main` @ `255f708`. Every number in §1 was
measured from the working tree on that date, not carried forward. This
document plans work; it changes no application code._
