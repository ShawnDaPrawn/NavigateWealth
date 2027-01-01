# Shipping a change

**What this is.** The detail behind the shipping steps in
[`../../AGENTS.md`](../../AGENTS.md): what `npm run verify` runs, how each gate
is read, the traps that have cost a CI cycle before, and what blocks a merge
after the checks are green.

**Who reads it.** Anyone, person or coding agent, about to push. Read
`AGENTS.md` first; it has the rules. Come here when a gate fails, cannot run,
or says something you do not expect.

## One command

```bash
npm run verify
```

It runs every gate the `Quality Check` workflow enforces, reads each result the
way the workflow does, and prints one line per gate:

```text
verify: 13 of 13 gates on 1a2b3c4, clean tree, compared with main at 9f8e7d6 (14m 2s)
  PASS          format                12s
  PASS          lint                  48s     0 warnings (floor 0)
  PASS          typecheck:deno        1m 5s   0 errors (floor 0)
  ...
RESULT: PASS, all 13 CI gates passed locally.
```

Paste that summary into the pull request. Full output for each gate is in
`tmp/verify/<gate>.log`; only the tail of a failing gate is printed.

| Gate                   | Command                        | How the result is read                                                                                                        |
| ---------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `format`               | `npm run format:check`         | Exit code. Fix with `npm run format`, then re-stage.                                                                          |
| `lint`                 | `npm run lint`                 | Exit code, **and** the warning count against `eslint-warning-baseline`.                                                       |
| `typecheck`            | `npm run typecheck`            | Exit code. Does not cover the Edge Functions.                                                                                 |
| `typecheck:middleware` | `npm run typecheck:middleware` | Exit code.                                                                                                                    |
| `test:edge-auth`       | `npm run test:edge-auth`       | Run the Edge SDK with a frozen lock and local transport before type checking.                                                 |
| `test:database`        | `npm run test:database`        | Apply every migration to an empty in-memory PostgreSQL, and verify access for each role.                                      |
| `typecheck:deno`       | `npm run typecheck:deno`       | Error count against `deno-check-baseline`. The only type check of the eight Edge Functions.                                   |
| `depcruise`            | `npm run depcruise`            | Exit code, and the violation count against `depcruise-baseline`.                                                              |
| `audit`                | `npm audit --json`             | High plus critical count against `npm-audit-baseline`. The exit code is ignored.                                              |
| `build`                | `npm run build`                | Exit code, with `SEO_REQUIRE_ARTICLES=false` as in CI.                                                                        |
| `bundle`               | `npm run bundle:check`         | Exit code; measures the `dist/` the build just produced.                                                                      |
| `test`                 | `npm test -- --coverage`       | Exit code. The whole suite, with the coverage thresholds in `vitest.config.ts`, and `QUALITY_BASE` set to `main` (see Traps). |
| `test:server`          | `npm run test:coverage:server` | Exit code. A separate config with the backend's per-layer floors.                                                             |

Each coverage gate also compares the JSON summary with the source files on disk.
An executable file that disappears from the report or has no covered line
fails the gate. Run `npm run verify -- --only test` for the SPA inventory or
`npm run verify -- --only test:server` for the backend inventory.

The gate list lives in `scripts/dev/verify-gates.mjs`.
`src/__tests__/verify-gates.test.ts` fails if the workflow enforces a result
that no gate there covers, so adding a gate to CI means adding it to `verify`.

While iterating, run a subset:

```bash
npm run verify -- --only lint,typecheck
npm run verify -- --bail        # stop at the first failure
```

The build rewrites `public/sitemap.xml`, `public/llms.txt`, `public/robots.txt`
and `seo-route-manifest.json` from live article data. `verify` puts them back
when they were clean before the run, so a `git add -A` afterwards does not
sweep fresh SEO output into an unrelated commit. To commit new SEO output on
purpose, run `npm run build` by itself and add those files by name.

A run that is stopped half-way (Ctrl-C, a kill, a timeout) stops the gate it
was running and puts those files back too.

`bundle` measures the `dist/` that `build` wrote, so it runs only when `build`
passed in the same run: use `--only build,bundle`, not `--only bundle`. After a
failed build it reports `COULD NOT RUN`. It once measured the `dist/` of an
earlier run and printed `PASS` under a failed build.

A subset ends in `RESULT: PARTIAL` and is not a verdict. Only a run with no
arguments counts before a push.

`RESULT: INCOMPLETE` means a gate could not run. That is not a pass. Say which
gate and paste its error; do not push and let CI find out.

## Traps

Each of these passed locally and failed after the push at least once.
`npm run verify` closes most of them by construction. They are recorded so a
hand-run subset does not reopen them.

### The isolated browser tests are not part of `verify`

Two jobs run them, and `npm run verify` covers neither:

- **`e2e-smoke`, a required check, runs four of them on every pull request**:
  isolation, sign-in, quote and signing.
- `isolated-browser` runs all of them, but only when a pull request touches one
  of the paths in `.github/workflows/isolated-browser.yml` (e-sign, the Agent
  Hub, sign-in). It is not required, so a pull request can merge while it is red.

A new field in the Agent Hub's form passed `verify` and failed there (#944,
2026-12-26), and a changed sign-in message held a pull request back at the
required check (#988, 2026-12-28). Run them before the push whenever a screen
changed; it takes about two minutes:

```bash
npm run test:e2e:isolated -- --trace off
```

### The engineering inventory compares with HEAD when run by hand

`src/__tests__/engineering-inventory.test.ts` refuses a file over 600 counted
lines that grows, and new direct KV access. In Actions it compares with
`main`, the first parent of the tested merge. Run by itself it compares with
`HEAD`, so it sees only uncommitted changes, and a growth already committed
passes. That passed `npm run verify` and failed CI twice (#793, 2026-12-16: two
files grew by 7 and 12 lines; #915, 2026-12-24: one grew by 6).

`npm run verify` now closes it: before the gates run it fetches `main` and sets
`QUALITY_BASE` to its tip, and its summary line names the base
(`compared with main at <sha>`). If the fetch fails it uses the last fetched
`origin/main` and says so; with no `origin/main` at all the `test` gate does
not run, rather than pass against `HEAD`. A `QUALITY_BASE` you set yourself is
kept. Running the inventory test by hand still needs it:

```bash
git fetch origin main
QUALITY_BASE=$(git rev-parse origin/main) npx vitest run src/__tests__/engineering-inventory.test.ts
```

See `quality/baselines/README.md` for what it measures.

### Running only the suites you touched

`npm test` runs the backend tests too: `vitest.config.ts` deliberately does not
exclude `src/supabase/functions/**`. Two of those suites are **global
ratchets**, `kv-direct-access` and `auth-without-authz`. They count call sites
across the whole server tree, so one added line anywhere can trip them. On
2026-08-26 (PR #247) a single `kv.mget` raised the direct-KV count by one and
failed CI while every suite the commit touched passed.

One backend failure shows in the CI summary twice, as `test exit code: 1` and
as `backend coverage floor: exit 1`. That is one cause. Do not go looking for a
second, unrelated failure.

`npm run test:coverage:server` is a separate gate on
`quality/vitest.config.server.ts`. `npm test -- --coverage` does not enforce
the backend's per-layer floors, and the reverse is true as well.

### Reading an exit code where CI reads a count

`npm run lint` exits 0 on a warning. CI fails when the warning count is above
`quality/baselines/eslint-warning-baseline`. `npm audit` exits non-zero for any
advisory; CI looks only at high plus critical. `verify` reads the counts.

A newly published advisory turns `audit` red on every branch at once, `main`
included, with nothing changed in the repository. `npm audit --json` names the
package and the first fixed version. Take that version in the pull request that is
open (for a package of a package under `overrides`), and leave the baseline where it
is.

When a ratchet has to rise, its failure message names the way: set the baseline
to the new number and say why in the pull request. When a count has dropped
below its floor, `verify` says so. Lower the baseline in the same pull request.

### The wrong Node version

Every workflow reads its Node version from `.nvmrc`. The deploy workflow pins
the same major explicitly, so a rollback to an older revision still gets the
right runtime; keep the two in step. `verify` refuses to run on a different
major. On 2026-10-01 (PR #403), while CI was still on Node 20, a standard
library call needed Node 21, and 11 upload tests that passed locally on 22
answered 500 in CI.

### An action in a workflow

Each is named by its commit, with the version behind it:
`uses: actions/checkout@<40 characters> # v7`. Dependabot raises both once a month.
To add one, run it by its tag on a branch first, read the commit under "Set up job"
in the log of that run, and write that. `workflow-rights.test.ts` holds this, and
that each workflow names its rights.

### `typecheck:deno`

`tsconfig.typecheck.json` excludes the Edge Functions, so `npm run typecheck`
returning 0 says nothing about them. `deno check` is the only thing that
type-checks that code. On 2026-08-26 (PR #237) it was the one gate skipped, and
CI found four errors. The script runs `deno check` once for each of the eight
functions, each with its own `deno.json`.

It needs two things:

- **Deno, at the version CI pins** (`deno-version` in
  `.github/workflows/quality-check.yml`). The session-start hook installs it.
  If `verify` reports `deno is not installed`:

  ```bash
  v="$(grep -oE 'deno-version: v[0-9.]+' .github/workflows/quality-check.yml | grep -oE 'v[0-9.]+')"
  curl -fsSL "https://github.com/denoland/deno/releases/download/$v/deno-x86_64-unknown-linux-gnu.zip" -o /tmp/deno.zip
  unzip -qo /tmp/deno.zip -d /usr/local/bin
  ```

- **`jsr.io` reachable**, so the Supabase types resolve. With it reachable the
  gate is exact: on 2026-12-06 a clean tree read `0 errors` locally, as in CI.

**When the detail line shows dozens of `TS7006` and nothing else**, the types
did not resolve: the network is blocking `jsr.io`. The result is then wrong in
both directions. The `TS7006 Parameter implicitly has an 'any' type` errors are
noise CI never sees. Worse, every query row has collapsed to `any`, so code
that depends on a row's real type checks vacuously and can still fail in CI.
On 2026-09-05 (PR #300) the local reading was "only the usual `TS7006`" and CI
found two real errors.

Fix the network first: allow `jsr.io` in the environment's network settings. If
that is not possible in the session:

1. Diff the error set against `origin/main`, by line and not by file, to see
   what the branch adds:

   ```bash
   git worktree add /tmp/main-wt origin/main
   sig() { NO_COLOR=1 deno check --config src/supabase/functions/server/deno.json \
     src/supabase/functions/server/index.tsx 2>&1 \
     | grep -oE 'server/[a-zA-Z0-9._/-]+\.tsx?:[0-9]+:[0-9]+' | sed 's|.*/||' | sort; }
   (cd /tmp/main-wt && sig) > /tmp/main.txt
   sig > /tmp/head.txt
   comm -13 /tmp/main.txt /tmp/head.txt   # errors the branch adds
   git worktree remove /tmp/main-wt --force
   ```

   An unchanged error moves line when an import is added above it, and will
   otherwise look new.

2. If the change touches the shape of a query result, write a scratch `.ts`
   file that calls the changed function with the repository's own row types
   (`CalendarEvent`, `Reminder` and so on), run `deno check` on that file, and
   delete it. It needs no network, so it sees what CI sees.

3. Say in the pull request that the gate ran without resolved types.

One more reading trap: Deno prints `Found N errors` only when N is greater than
one. A single error has no summary line, so CI reports the count as `999999`
and `verify` reports "one error, or the check died". Read the log, not the
number.

### `bundle:check`

It is ratcheted and trips when a dependency lands in an eagerly loaded chunk.
Lazy-load the dependency. Re-baseline only on purpose, with
`npm run bundle:check -- --write-baseline`, and say why in the pull request.

## After the push

Green checks are not the only requirement. `main` is protected, and a pull
request merges only when all of these hold:

- both required checks pass: `quality-check` and `e2e-smoke`;
- the branch is up to date with `main`. If `main` has moved, update the branch,
  or auto-merge waits for ever;
- every review conversation is resolved. The automated Codex reviewer often
  comments. One unresolved comment blocks the merge however green the checks
  are, and auto-merge gives no warning. Read each comment, fix what is real,
  say why the rest is not, and resolve the conversation.

`quality-check` is a short job that reads the results of the others. Once it was
cancelled after hanging for minutes, with every other job green (#1008): re-run
the failed jobs of that run once.

On 2026-11-14 three redesign pull requests sat unmerged behind unresolved
review comments while the owner was told the redesign was live. See
[`../INCIDENTS.md`](../INCIDENTS.md).

A CI job that ran into its time limit because GitHub's own checkout step hung may be
re-run once. So may the newest failed deploy, never an older one: that would put the
older server back.

After the merge, confirm the `Deploy Supabase Edge Function` run went green if
the change touched `src/supabase/functions/**` or the shared code the functions
import (`src/shared/**`). A red deploy after a green
Quality Check is not flakiness to rerun once and forget:
[`deployment.md`](deployment.md) and the 2026-11-17 incident say what to do.

## A session with no tools

The gates need `node_modules` and Deno. In a Claude Code cloud session the
environment's setup script and `.claude/hooks/session-start.sh` install both.
If `verify` says `node_modules is missing`, run `npm install`. If the install
answers 403 on `npm.jsr.io`, the environment's network policy is blocking the
JSR registry, which hosts the `@jsr/*` dependencies; allow that host.
