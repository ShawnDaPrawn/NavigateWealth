# Quality ratchet baselines

Each file records a limit or a set of limits. A gate reads it, recounts the real thing, and fails when the count
moves the wrong way. That is the whole mechanism — no new debt gets in, and
the existing debt is burned down by lowering the number.

These are project-invented counters, not tool config, which is why they live
here rather than in the repo root.

## The files

| Baseline                        | Counts                                           | Enforced by                                                                  | Direction         |
| ------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------- | ----------------- |
| `anon-key-bearer-baseline`      | anon-key bearer headers                          | `src/utils/api/__tests__/anon-key-bearer-ratchet.test.ts`                    | must not rise     |
| `auth-implementations-baseline` | distinct auth implementations on the edge server | `src/supabase/functions/server/__tests__/auth-consolidation.test.ts`         | must not rise     |
| `auth-without-authz-baseline`   | authenticated routes with no ownership check     | `src/supabase/functions/server/__tests__/auth-without-authz-ratchet.test.ts` | must not rise     |
| `bundle-size-baseline.json`     | per-chunk size floors                            | `scripts/build/check-bundle-size.mjs` (`npm run bundle:check`)               | must not rise     |
| `contract-coverage-baseline`    | `parseContract` call sites                       | `src/shared/contracts/__tests__/contract-coverage.test.ts`                   | **must not fall** |
| `deno-check-baseline`           | Deno edge-code type errors                       | `.github/workflows/quality-check.yml`                                        | must not rise     |
| `depcruise-baseline`            | module-boundary violations                       | `.github/workflows/quality-check.yml`                                        | must not rise     |
| `eslint-warning-baseline`       | ESLint warnings                                  | `.github/workflows/quality-check.yml`                                        | must not rise     |
| `kv-direct-access-baseline`     | direct KV calls bypassing the repository         | `src/supabase/functions/server/__tests__/kv-access.test.ts`                  | must not rise     |
| `kv-store-importers-baseline`   | server modules that import the raw KV store      | `src/supabase/functions/server/__tests__/kv-access.test.ts`                  | must not rise     |
| `kv-table-access.json`          | direct table calls by file, operation and family | `src/supabase/functions/server/__tests__/kv-access.test.ts`                  | exact counts      |
| `npm-audit-baseline`            | high + critical advisories                       | `.github/workflows/quality-check.yml`                                        | must not rise     |
| `raw-fetch-baseline`            | raw `fetch()` calls                              | `src/utils/api/__tests__/raw-fetch-ratchet.test.ts`                          | must not rise     |
| `source-lines.json`             | counted lines per oversized TypeScript file      | `eslint.config.mjs` and `src/__tests__/source-lines.test.ts`                 | must not rise     |
| `route-auth-baseline`           | routes with no granular auth guard               | `src/supabase/functions/server/__tests__/route-auth-granular.test.ts`        | must not rise     |
| `route-validation-baseline`     | routes with an unvalidated body                  | `src/supabase/functions/server/__tests__/validate.test.ts`                   | must not rise     |

`contract-coverage-baseline` is the one inversion: `parseContract` call sites
are coverage, not debt, so the failure case is the count _dropping_.

## Direct table access

Run the focused check to see the source lines and the counts for each owner.

```sh
KV_ACCESS_REPORT=1 npx vitest run src/supabase/functions/server/__tests__/kv-access.test.ts
```

The JSON inventory counts literal calls to the KV table outside repositories.
Line numbers are diagnostic. Moving a line within a file is harmless, but a new
query in a different file or family cannot use up another query's allowance.
Remove or reduce the matching entry when moving a query into a repository.
`<dynamic>` means the key prefix comes from a parameter. Computed table names
and indirect access require review even if the file never imports the store.

Both wrapper totals still include `locked/` and `esign-recovery-bin.ts`.
The table inventory reports these owners separately. Tests, declarations,
the raw store and repository implementations are outside both measurements.

## Changing a number

**Lowering it** (you fixed some debt) needs no ceremony — the gate prints the
new count when you come in under the floor. Lock the gain in by writing that
number to the file in the same PR, or the next regression slips in free.

**Raising it** is a deliberate act and needs a reason in the PR description.
A gate that gets re-baselined upward without justification is not a gate.

`bundle-size-baseline.json` is regenerated rather than hand-edited:

```
npm run bundle:check -- --write-baseline
```

For [source-lines.json](source-lines.json), lower a file's limit when it
shrinks and remove it when the file reaches 600 counted lines or disappears.
The pull request test rejects additions and increases. To find the counted
length, temporarily remove just that entry and run ESLint on the file.
A file over 600 will report its count.

The remaining baselines are plain integers.

```
node -e "require('fs').writeFileSync('quality/baselines/route-auth-baseline', 123 + '\n')"
```
