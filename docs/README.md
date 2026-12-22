# Documentation

Start here. Every document in this repository is listed below; if something is
not linked from this page, it should either be linked or be deleted.

## Start with one of these

| If you want to know                                   | Read                             |
| ----------------------------------------------------- | -------------------------------- |
| What the system is and what state it is in            | [`STATUS.md`](STATUS.md)         |
| What to build or fix next                             | [`ROADMAP.md`](ROADMAP.md)       |
| The rules: code, design, data, compliance, AI         | [`GUIDELINES.md`](GUIDELINES.md) |
| What has gone wrong before, and why                   | [`INCIDENTS.md`](INCIDENTS.md)   |
| How a subsystem works                                 | [`architecture/`](architecture/) |
| How to operate or fix something running in production | [`runbooks/`](runbooks/)         |
| Why a past choice was made                            | [`decisions/`](decisions/)       |
| What a regulator or compliance review needs           | [`compliance/`](compliance/)     |

## What each folder is for

**`architecture/`** — how a subsystem is built and why. Durable explanations
that change only when the design changes.

- [`overview.md`](architecture/overview.md) — how a request travels from browser to Edge Function to storage, and the invariants on each leg
- [`build-and-seo.md`](architecture/build-and-seo.md) — what `npm run build` does, the environment variable model, feature flags
- [`provider-portal-worker.md`](architecture/provider-portal-worker.md) — the Playwright worker, its secrets, and debugging
- [`provider-automation-golden-flows.md`](architecture/provider-automation-golden-flows.md) — protected regression flows for provider automation
- [`provider-integration-reassessment.md`](architecture/provider-integration-reassessment.md) — why portal automation works only for Allan Gray, and the proposed rebuild (a proposal, with its open questions listed; not a decision record)
- [`openclaw-gateway.md`](architecture/openclaw-gateway.md) — the OpenClaw gateway contract and capability model
- [`fna-wizards.md`](architecture/fna-wizards.md) — the shared shell, four-step flow and client-key rules every FNA and INA wizard follows
- [`mobile-app.md`](architecture/mobile-app.md) — the store app for Android and iOS: the Capacitor shell around the same web build, what the web app does differently inside it, and what a browser does that a WebView does not
- [`push-notifications.md`](architecture/push-notifications.md) — push to the PWA and the store app through Firebase: the `notifications` function, the device table, the rules on what a notification may say, and the operator steps that switch it on
- [`fund-library.md`](architecture/fund-library.md) — the fund library in Product management: the `funds` table and function, who may read and change it, and how policies will use it for their look-through asset mix and cost
- [`ask-vasco.md`](architecture/ask-vasco.md) — the one engine behind Ask Vasco on the website, in the client portal and for the team: what each place may read, how the model is chosen, the three knowledge libraries, and the book figures it shares with Reporting

**`runbooks/`** — how to operate, verify or repair something that is running.
Written for someone acting under time pressure.

- [`shipping.md`](runbooks/shipping.md) — what `npm run verify` runs, how each gate is read, the traps that have cost a CI cycle, and what blocks a merge after the checks are green
  - Claude skill that runs the shipping steps on request: [`ship`](../.claude/skills/ship/SKILL.md)
- [`deployment.md`](runbooks/deployment.md) — how each part reaches production, and the manual paths that exist for recovery
- [`backup-and-restore.md`](runbooks/backup-and-restore.md) — what is backed up (database, Storage objects, the locked off-site copy), how to finish configuring each leg, and how to get the platform back
- [`troubleshooting.md`](runbooks/troubleshooting.md) — first things to check for symptoms that have come up before
- [`scheduled-jobs.md`](runbooks/scheduled-jobs.md) — every `pg_cron` job, the green-when-broken trap, and repair procedure
- [`edge-function-latency.md`](runbooks/edge-function-latency.md) — diagnosing slow Edge Function responses
- [`edge-function-metrics.md`](runbooks/edge-function-metrics.md) — reading the function's metrics
- [`email-provider-cutover.md`](runbooks/email-provider-cutover.md) — switching email providers
- [`goaml-morning-digest.md`](runbooks/goaml-morning-digest.md) — the 08:00 SAST GoAML digest automation
- [`shared-household-mailboxes.md`](runbooks/shared-household-mailboxes.md) — households sharing one contact inbox
- [`form-prefill.md`](runbooks/form-prefill.md) — form prefill operations
- [`fna-intake.md`](runbooks/fna-intake.md) — adviser and support operations for client-led FNA intake
- [`seo.md`](runbooks/seo.md) — the SEO build pipeline and its recurring operational steps
- [Staff two-factor sign-in](runbooks/staff-two-factor.md) — session checks, role rollout and verification
- [`vercel-deployment-storage.md`](runbooks/vercel-deployment-storage.md) — why the Vercel storage allowance fills, and how to reclaim it
- [`social-automation.md`](runbooks/social-automation.md) — the routine-driven weekly social pipeline: the database contract a Claude/ChatGPT routine works through, Buffer as the publishing rail, setup, monitoring and failure modes
- [`social-channel-assets.md`](runbooks/social-channel-assets.md) — the Assets tab's media per channel: the `/social-library` endpoint an outside agent (ChatGPT) fills it through, the token in Vault, what is accepted, and the SQL a publishing routine uses
- [`portfolio-table.md`](runbooks/portfolio-table.md) — the provider/product policy book in the Integrations Portfolio tab: the spreadsheet download/upload round trip, the `/integrations/portfolio-table` endpoint an external agent updates it through, the match rules (client name + policy number), the token in Vault, and failure modes
- [`client-totals-refresh.md`](runbooks/client-totals-refresh.md) — how a policy written straight into the database (an agent through the Supabase connector) still updates the client's profile totals: the trigger, the worker, checking it, and what it does not cover
- [`agent-tasks.md`](runbooks/agent-tasks.md) — a To-Do card worked by an agent: giving and taking it back, what the agent reads and may write, how it reaches Review, and the check for the database rules
- [`policy-document-intake.md`](runbooks/policy-document-intake.md) — how an agent with no login (the update bot, through the Supabase connector) attaches a policy PDF: the SQL hand-over, parts for large files, status, retries, the worker and failure modes
- [`newsletter-intake.md`](runbooks/newsletter-intake.md) — how the monthly routine hands over the newsletter PDF (HTTPS endpoint or the Supabase-connector SQL function), what the admin then sees, limits and failure modes
  - Claude skill for the monthly hand-over, for a session with the repository checked out: [`newsletter-monthly-intake`](../.claude/skills/newsletter-monthly-intake/SKILL.md)
  - Claude skill the monthly routine follows to research, write, render and hand over The Wealth Compass: [`newsletter-monthly-generate`](../.claude/skills/newsletter-monthly-generate/SKILL.md)
  - Claude skills for the two halves of that pipeline, for a session with the repository checked out: [`social-weekly-generate`](../.claude/skills/social-weekly-generate/SKILL.md) and [`social-weekly-schedule`](../.claude/skills/social-weekly-schedule/SKILL.md)

**`decisions/`** — one file per decision that closed an open question, named
`YYYY-MM-DD-<decision>.md`. A decision record states what was chosen, what was
rejected, and why. It is not updated afterwards; a later reversal is a new file.

- [`2026-08-30-keep-in-house-esign.md`](decisions/2026-08-30-keep-in-house-esign.md) — keep the in-house e-sign platform rather than adopting Documenso

**`compliance/`** — records a compliance review or regulator would ask for.

- [`form-prefill-esign-tokens.md`](compliance/form-prefill-esign-tokens.md)
- [`marketing-consent-backfill-2026-09-02.md`](compliance/marketing-consent-backfill-2026-09-02.md)

**`archive/`** — read-only history. Nothing here describes the present. Files
are kept because they explain how the present was arrived at, and because live
documents cite their finding IDs and section numbers.

- [`production-readiness-ledger-2026.md`](archive/production-readiness-ledger-2026.md) — the former status ledger, verbatim, covering 2026-04 to 2026-09. Superseded by `STATUS.md`, `ROADMAP.md` and `INCIDENTS.md`, but still the source for the numbered operator walkthroughs (§ 3.2 CORS, § 3.6 password policy, § 3.8 backup) that other files cite by section.
- [`2026-08-architecture-remediation-plan.md`](archive/2026-08-architecture-remediation-plan.md) — the sequenced security and correctness fix list. `ROADMAP.md` uses its finding IDs (S4, A5, …).
- [`2026-08-architecture-enhancement-plan.md`](archive/2026-08-architecture-enhancement-plan.md) — the target-state blueprint. `ROADMAP.md` uses its fitness-function IDs (F1–F10) and stage letters.
- [`2026-06-security-audit.md`](archive/2026-06-security-audit.md) — the June audit. **Its findings were remediated**; read it as history, not as an open incident.
- [`2026-05-fna-intake-launch/`](archive/2026-05-fna-intake-launch/) — launch checklist and UAT sign-off, completed 2026-05-23.
- [`2026-05-form-prefill-launch/`](archive/2026-05-form-prefill-launch/) — launch plan and UAT evidence, Tier A completed 2026-05-23.

## Documentation elsewhere in the repository

Short READMEs live next to the thing they describe, which is where they belong.

| Location                                                                                                                         | Covers                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [`../AGENTS.md`](../AGENTS.md)                                                                                                   | Working agreement for coding agents: before starting, shipping, deployment and credentials              |
| [`../README.md`](../README.md)                                                                                                   | Project front page: what the app is, quick start, commands                                              |
| [`../SECURITY.md`](../SECURITY.md)                                                                                               | Vulnerability reporting, scope, and the design choices that look like findings                          |
| [`../.github/pull_request_template.md`](../.github/pull_request_template.md)                                                     | What a PR loads: the `npm run verify` summary, ratchets, documentation and risk                         |
| [Admin module guide](architecture/admin-modules.md)                                                                              | Module folders, shared constraints and links to local guides                                            |
| [Signing sessions](../src/components/esign-signer/README.md)                                                                     | Session boundaries, document rendering and retry checks                                                 |
| [`../src/components/features/README.md`](../src/components/features/README.md)                                                   | What a client-facing feature module is, and why the directory is not called `modules/`                  |
| [`../design-system/README.md`](../design-system/README.md)                                                                       | The central design system: the Untitled UI kit, its theme, and the /design-system page                  |
| [`../design-system/untitled-ui-react/README.md`](../design-system/untitled-ui-react/README.md)                                   | Untitled UI's own README for the Vite starter kit                                                       |
| [`../design-system/untitled-ui-react/CLAUDE.md`](../design-system/untitled-ui-react/CLAUDE.md)                                   | Untitled UI's guide to its components, for Claude Code                                                  |
| [`../scripts/README.md`](../scripts/README.md)                                                                                   | What each scripts folder is for, which scripts are entry points, and the path rule                      |
| [`../quality/baselines/README.md`](../quality/baselines/README.md)                                                               | What each ratchet baseline counts and which gate enforces it                                            |
| [`../supabase/migrations/README.md`](../supabase/migrations/README.md)                                                           | Migration conventions                                                                                   |
| [`../supabase/cron/README.md`](../supabase/cron/README.md)                                                                       | Cron job SQL and the publications smoke test                                                            |
| [`../e2e/README.md`](../e2e/README.md)                                                                                           | Running the opt-in Playwright suite                                                                     |
| [`../ios/App/CapApp-SPM/README.md`](../ios/App/CapApp-SPM/README.md)                                                             | Capacitor's own note on the Swift package folder it manages for the iOS app. Do not edit that folder    |
| [`../brand-source/README.md`](../brand-source/README.md)                                                                         | Why brand source material is not under `public/`                                                        |
| [`../brand-source/true-north-2026-12/README.md`](../brand-source/true-north-2026-12/README.md)                                   | The True North brand pack as delivered: what each folder holds                                          |
| [`../brand-source/true-north-2026-12/platform-specifications.md`](../brand-source/true-north-2026-12/platform-specifications.md) | Sizes the brand pack was cut to for each social and web platform                                        |
| [`../brand-source/true-north-2026-12/source/BUILD.md`](../brand-source/true-north-2026-12/source/BUILD.md)                       | How the brand pack's files were rendered and checked                                                    |
| [`../public/brand-assets/README.md`](../public/brand-assets/README.md)                                                           | The web-ready brand assets the app actually uses                                                        |
| [`../src/assets/service-pages/README.md`](../src/assets/service-pages/README.md)                                                 | The service pages' photograph series: how it is served, its art direction and how to add one            |
| [`../src/assets/service-cards/README.md`](../src/assets/service-cards/README.md)                                                 | The home and /services cards' photograph series: how it is served, its art direction and how to add one |
| [`../src/assets/calculator-cards/README.md`](../src/assets/calculator-cards/README.md)                                           | The public calculators' photograph series: how it is served, the subjects and how to add one            |
| [`../templates/newsletter/README.md`](../templates/newsletter/README.md)                                                         | The Wealth Compass: the monthly newsletter template, its routine and how to steer an issue              |

## Conventions

Three rules keep this from growing back into an unreadable pile.

1. **Status is rewritten, never appended.** `STATUS.md` describes today. When
   something changes, edit the sentence that is now wrong. An "Addendum as of
   &lt;date&gt;" heading is the failure mode that produced a 1,791-line ledger with
   three sections all claiming to be current.
2. **A dated record moves to `archive/` or `decisions/` when its work ships.**
   Launch checklists, UAT sign-offs, audits and superseded plans are evidence,
   not guidance. Leaving them beside live documents makes every document
   suspect. Nothing is deleted — the archive keeps it.
3. **Every document opens with what it is and who reads it**, and is linked
   from this page. A document nobody can find is a document nobody maintains;
   three runbooks here had no inbound link at all before this index existed.

These are enforced, not merely asked for. `src/__tests__/docs-links.test.ts`
fails the build when a relative link in any Markdown file does not resolve, and
when a Markdown file is not reachable from this page. It runs in `npm test`, so
a move that misses a reference is caught before the push rather than months
later by whoever was following the link.

Rule 1 is the one no test can enforce — it is a habit. The other two now have
teeth.

## The sweep

Ten minutes, quarterly. Each of these produced real findings the last time it
was run; each is the query behind a gate that now exists, so a clean result is
the expected one rather than a surprise.

```bash
# Markdown nobody links to — the gate above catches this, so this should be empty
npx vitest run src/__tests__/docs-links.test.ts

# Scripts nothing references. scripts/README.md is excluded on purpose:
# it documents every no-caller script, so counting it makes them all look
# referenced and the query silently returns nothing
for f in $(git ls-files 'scripts/**/*.mjs' 'scripts/*.mjs'); do
  [ "$(git grep -l "$(basename "$f")" -- ':!'"$f" ':!scripts/README.md' | wc -l)" -eq 0 ] \
    && echo "$f"
done

# Tracked files over 2 MB outside the grandfather list — also gated
npx vitest run src/__tests__/tracked-file-size.test.ts

# Documents whose newest claim is old enough to be worth re-reading
git ls-files 'docs/**/*.md' | xargs -I{} sh -c 'echo "$(git log -1 --format=%as -- {}) {}"' | sort | head -15
```

Anything the last query surfaces gets one of three outcomes: it is still true and
left alone, it is wrong and corrected, or its work has shipped and it moves to
`archive/`.

## Settled questions

Recorded here because they were re-litigated repeatedly across the documents
this index replaced.

- **`ROADMAP.md` is the live plan.** The two archived architecture plans are
  reference material for their finding IDs. Where they and the roadmap disagree
  about what is still open, the roadmap wins — and where the roadmap and the
  repository disagree, **the repository wins**. Re-verify before acting.
- **`STATUS.md` is the live status.** Nothing else claims to describe the
  present.
- **The git history rewrite to shrink the repository is not done.** Tracked
  asset weight has been reduced, but the history still carries it. That change
  requires every collaborator to re-clone and is a separate, announced decision.
