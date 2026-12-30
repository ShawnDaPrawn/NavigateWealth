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

**`architecture/`** — how a subsystem is built and why. Open one before you
change that subsystem.

- [`overview.md`](architecture/overview.md) — Start here: how a request travels from browser to Edge Function to storage, and what each of the eight functions is for
- [`admin-modules.md`](architecture/admin-modules.md) — Every admin module, with the one constraint to know before changing it
- [`build-and-seo.md`](architecture/build-and-seo.md) — Before changing the build, an environment variable, a switch or SEO output
- [`fna-wizards.md`](architecture/fna-wizards.md) — Before changing an FNA or INA wizard: the shared shell, the four steps and the client-key rules
- [`mobile-app.md`](architecture/mobile-app.md) — Before touching `android/`, `ios/` or a device feature: the store app, and what a WebView does differently
- [`push-notifications.md`](architecture/push-notifications.md) — Before sending a notification from a new place, and the operator steps that switch push on
- [`fund-library.md`](architecture/fund-library.md) — Before changing the fund library, its monthly refresh or the public Our Funds page
- [`ask-vasco.md`](architecture/ask-vasco.md) — Before changing what Ask Vasco reads, says or runs on, in any of its three places
- [`provider-portal-worker.md`](architecture/provider-portal-worker.md) — Before changing the browser worker for provider portals, or when a provider run fails
- [`provider-automation-golden-flows.md`](architecture/provider-automation-golden-flows.md) — The provider flows that must keep working, each with the test that protects it
- [`provider-integration-reassessment.md`](architecture/provider-integration-reassessment.md) — Why portal automation works only for Allan Gray, and the proposed rebuild. A proposal with open questions, not a decision
- [`openclaw-gateway.md`](architecture/openclaw-gateway.md) — Before changing what the OpenClaw gateway may do

**`runbooks/`** — how to operate, verify or repair something that is running.
Written for someone acting under time pressure.

Shipping and running the platform:

- [`shipping.md`](runbooks/shipping.md) — Before a push, or when a gate fails or cannot run, or a merge is stuck
  - Claude skill that runs the shipping steps on request: [`ship`](../.claude/skills/ship/SKILL.md)
- [`deployment.md`](runbooks/deployment.md) — When a deploy fails or must be rolled back, or a domain or redirect is wrong
- [`troubleshooting.md`](runbooks/troubleshooting.md) — First things to check for a symptom that has come up before
- [`backup-and-restore.md`](runbooks/backup-and-restore.md) — What is backed up, how to finish switching each leg on, and how to get the platform back
- [`scheduled-jobs.md`](runbooks/scheduled-jobs.md) — When a timed job did not run, or before adding one: every `pg_cron` job, and why "succeeded" can still mean broken
- [`edge-function-latency.md`](runbooks/edge-function-latency.md) — When the app is slow: where the time goes, and what makes it shorter
- [`edge-function-metrics.md`](runbooks/edge-function-metrics.md) — To measure error rate and latency per route family
- [`email-provider-cutover.md`](runbooks/email-provider-cutover.md) — To move platform email from SendGrid to Amazon SES, or back
- [`seo.md`](runbooks/seo.md) — The SEO build in production: one-time setup and recurring checks
- [`vercel-deployment-storage.md`](runbooks/vercel-deployment-storage.md) — When the Vercel storage allowance fills

Staff access and outside agents:

- [`staff-two-factor.md`](runbooks/staff-two-factor.md) — Staff two-factor sign-in: session checks, switching it on for a role, and verification
- [`password-manager.md`](runbooks/password-manager.md) — The Agent Hub: connecting Claude, ChatGPT or another agent, what each may do, and the logins and skills it reads
- [`agent-tasks.md`](runbooks/agent-tasks.md) — A To-Do card worked by an agent: giving it, what the agent reads and may write, and how it reaches Review

Clients, policies and forms:

- [`portfolio-table.md`](runbooks/portfolio-table.md) — The policy book as a spreadsheet: the download and upload round trip, and the endpoint an outside agent updates it through
- [`policy-document-intake.md`](runbooks/policy-document-intake.md) — How an agent with no login attaches a policy PDF through the Supabase connector
- [`client-totals-refresh.md`](runbooks/client-totals-refresh.md) — How a policy written straight into the database still updates the client's totals
- [`shared-household-mailboxes.md`](runbooks/shared-household-mailboxes.md) — Before changing a client's email when a household shares one inbox
- [`fna-intake.md`](runbooks/fna-intake.md) — Supporting client-led FNA intake
- [`form-prefill.md`](runbooks/form-prefill.md) — Operating form prefill
- [`goaml-morning-digest.md`](runbooks/goaml-morning-digest.md) — The 08:00 GoAML digest: how it runs and what to do when it does not arrive

Newsletter and social media:

- [`newsletter-intake.md`](runbooks/newsletter-intake.md) — How the monthly routine hands over the newsletter PDF, what the admin then sees, and failure modes
  - Claude skills: hand a finished PDF over ([`newsletter-monthly-intake`](../.claude/skills/newsletter-monthly-intake/SKILL.md)), or research, write and hand over an issue of The Wealth Compass ([`newsletter-monthly-generate`](../.claude/skills/newsletter-monthly-generate/SKILL.md))
- [`social-automation.md`](runbooks/social-automation.md) — The weekly social pipeline a Claude or ChatGPT routine runs, with Buffer publishing: setup, monitoring and failure modes
  - Claude skills for its two halves: [`social-weekly-generate`](../.claude/skills/social-weekly-generate/SKILL.md) and [`social-weekly-schedule`](../.claude/skills/social-weekly-schedule/SKILL.md)
- [`social-channel-assets.md`](runbooks/social-channel-assets.md) — The Assets tab's media library: how an outside agent fills it, and what is accepted

**`decisions/`** — one file per decision that closed an open question, named
`YYYY-MM-DD-<decision>.md`. A decision record states what was chosen, what was
rejected, and why. It is not rewritten afterwards: a fact that changes gets a dated
note beside it, and a later reversal is a new file.

- [`2026-08-30-keep-in-house-esign.md`](decisions/2026-08-30-keep-in-house-esign.md) — keep the in-house e-sign platform rather than adopting Documenso

**`compliance/`** — records a compliance review or regulator would ask for.

- [`form-prefill-esign-tokens.md`](compliance/form-prefill-esign-tokens.md)
- [`marketing-consent-backfill-2026-09-02.md`](compliance/marketing-consent-backfill-2026-09-02.md)

**`archive/`** — read-only history. Nothing here describes the present. Files
are kept because they explain how the present was arrived at, and because live
documents cite their finding IDs and section numbers.

- [`production-readiness-ledger-2026.md`](archive/production-readiness-ledger-2026.md) — the former status ledger, verbatim, covering 2026-04 to 2026-09. Superseded by `STATUS.md`, `ROADMAP.md` and `INCIDENTS.md`, but still the source for the numbered operator walkthroughs (§ 3.2 CORS, § 3.6 password policy, § 3.8 backup) that other files cite by section.
- [`2026-12-status-history.md`](archive/2026-12-status-history.md) — what `STATUS.md` and `ROADMAP.md` said about finished work until December 2026: how things came to be the way they are.
- [`2026-12-merged-branches.md`](archive/2026-12-merged-branches.md) — the merged branches on GitHub that can be removed, and where the last commit of each stays.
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

Three rules keep this from growing back into an unreadable pile. A test holds the
third; the first two are habits.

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

`src/__tests__/docs-links.test.ts` fails when a relative link in any Markdown file
does not resolve, and when a Markdown file is not reachable from this page. It runs
in `npm test`, so a move that misses a reference is caught before the push.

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
