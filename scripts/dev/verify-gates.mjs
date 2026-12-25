/**
 * The gates `npm run verify` runs, and how each result is read.
 *
 * Kept apart from the runner (`verify.mjs`) so the reading can be tested
 * without running anything: `src/__tests__/verify-gates.test.ts` checks these
 * parsers, and that every result file the CI `Quality Check` workflow enforces
 * is covered by a gate here. A gate added to CI and not to this list fails
 * that test, so the two cannot drift apart unnoticed.
 *
 * The reading mirrors `.github/workflows/quality-check.yml` step for step.
 * Where CI compares a COUNT to a committed floor in `quality/baselines/`, so
 * does this — the exit code alone is not the verdict for those gates.
 */

/** Outcome of one gate. */
export const PASS = 'PASS';
export const FAIL = 'FAIL';
/** The gate did not produce a result. Never a pass. */
export const COULD_NOT_RUN = 'COULD NOT RUN';

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

export function stripAnsi(text) {
  return text.replace(ANSI, '');
}

/**
 * ESLint's warning count, from the summary tuple
 * `✖ 55 problems (0 errors, 55 warnings)`. Read from inside the parentheses on
 * purpose: ESLint also prints "0 errors and 1 warning potentially fixable",
 * and a looser pattern picks up that number instead. A clean run prints no
 * summary at all, which is 0.
 */
export function parseLintWarnings(output) {
  const matches = [...stripAnsi(output).matchAll(/\((\d+) errors?, (\d+) warnings?\)/g)];
  if (matches.length === 0) return 0;
  return Number(matches[matches.length - 1][2]);
}

/**
 * Deno's error count. Deno prints `Found N errors` only when N is greater than
 * one, so a failing run with no summary is exactly one error — or the check
 * died. Either way it is not zero, and `null` says "read the log".
 */
export function parseDenoErrors(output, exitCode) {
  if (exitCode === 0) return 0;
  const matches = [...stripAnsi(output).matchAll(/Found (\d+) errors?/g)];
  if (matches.length === 0) return null;
  return Number(matches[matches.length - 1][1]);
}

/** Deno errors grouped by TypeScript code, most frequent first. */
export function groupDenoErrorCodes(output) {
  const counts = new Map();
  for (const [code] of stripAnsi(output).matchAll(/TS\d+/g)) {
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/**
 * dependency-cruiser's violation count, from its own summary line
 * `x 210 dependency violations (0 errors, 210 warnings).` A clean run prints
 * "no dependency violations found", with no number, which is 0.
 */
export function parseDepcruiseViolations(output) {
  const matches = [...stripAnsi(output).matchAll(/(\d+) dependency violations/g)];
  if (matches.length === 0) return 0;
  return Number(matches[matches.length - 1][1]);
}

/**
 * High plus critical advisories from `npm audit --json`. `npm audit` exits
 * non-zero for ANY advisory, moderate and low included, so the count is the
 * verdict and the exit code is ignored. `null` means the report could not be
 * read (usually no network).
 */
export function parseAuditHighCritical(output) {
  try {
    const report = JSON.parse(output);
    const found = report?.metadata?.vulnerabilities;
    if (!found || ![found.high, found.critical].every((n) => Number.isInteger(n) && n >= 0))
      return null;
    return found.high + found.critical;
  } catch {
    return null;
  }
}

/**
 * `N things (floor F)`, plus CI's own nudge when the count has dropped below
 * the floor: a floor with headroom lets that many new problems in unnoticed.
 */
function againstFloor(count, noun, floor, baseline) {
  const tighten =
    count < floor ? `; below the floor: lower quality/baselines/${baseline} to ${count}` : '';
  return `${count} ${noun} (floor ${floor})${tighten}`;
}

function exitOnly({ exitCode }) {
  return exitCode === 0
    ? { status: PASS, detail: '' }
    : { status: FAIL, detail: `exit ${exitCode}` };
}

/**
 * Every gate, in the order `verify` runs them: cheapest first, so a formatting
 * slip is reported in seconds and not after the test suite. `build` comes
 * before `bundle` (which measures `dist/`) and before `test` (one suite reads
 * what the build generates).
 *
 * `ciResults` names the `quality-*` files the workflow's "Enforce quality
 * gates" step reads for this gate. The test uses it to prove coverage.
 */
export const GATES = [
  {
    id: 'format',
    command: 'npm run format:check',
    ciResults: ['quality-format.exit'],
    evaluate: (run) =>
      run.exitCode === 0
        ? { status: PASS, detail: '' }
        : { status: FAIL, detail: 'unformatted files: run `npm run format`, then re-stage' },
  },
  {
    id: 'lint',
    command: 'npm run lint',
    baseline: 'eslint-warning-baseline',
    ciResults: ['quality-lint.exit', 'quality-lint-warnings.count'],
    evaluate: ({ exitCode, output, floor }) => {
      const warnings = parseLintWarnings(output);
      const detail = againstFloor(warnings, 'warnings', floor, 'eslint-warning-baseline');
      if (exitCode !== 0) return { status: FAIL, detail: `lint errors; ${detail}` };
      return { status: warnings > floor ? FAIL : PASS, detail };
    },
  },
  {
    id: 'typecheck',
    command: 'npm run typecheck',
    ciResults: ['quality-typecheck.exit'],
    evaluate: exitOnly,
  },
  {
    id: 'typecheck:middleware',
    command: 'npm run typecheck:middleware',
    ciResults: ['quality-typecheck-middleware.exit'],
    evaluate: exitOnly,
  },
  {
    id: 'test:edge-auth',
    command: 'npm run test:edge-auth',
    requires: 'deno',
    ciResults: [],
    evaluate: exitOnly,
  },
  {
    id: 'test:database',
    command: 'npm run test:database',
    ciResults: [],
    evaluate: exitOnly,
  },
  {
    id: 'typecheck:deno',
    command: 'npm run typecheck:deno',
    requires: 'deno',
    baseline: 'deno-check-baseline',
    ciResults: ['quality-typecheck-deno.exit', 'quality-typecheck-deno.count'],
    evaluate: ({ exitCode, output, floor }) => {
      const errors = parseDenoErrors(output, exitCode);
      const codes = groupDenoErrorCodes(output)
        .map(([code, count]) => `${count} ${code}`)
        .join(', ');
      if (errors === null) {
        const seen = codes ? ` (${codes})` : '';
        return { status: FAIL, detail: `one error${seen}, or the check died: read the log` };
      }
      const counted = againstFloor(errors, 'errors', floor, 'deno-check-baseline');
      const detail = `${counted}${errors > 0 && codes ? `: ${codes}` : ''}`;
      return { status: errors > floor ? FAIL : PASS, detail };
    },
  },
  {
    id: 'depcruise',
    command: 'npm run depcruise',
    baseline: 'depcruise-baseline',
    ciResults: ['quality-depcruise.exit', 'quality-depcruise.count'],
    evaluate: ({ exitCode, output, floor }) => {
      const violations = parseDepcruiseViolations(output);
      const detail = againstFloor(violations, 'violations', floor, 'depcruise-baseline');
      if (exitCode !== 0) return { status: FAIL, detail: `exit ${exitCode}; ${detail}` };
      return { status: violations > floor ? FAIL : PASS, detail };
    },
  },
  {
    id: 'audit',
    command: 'npm audit --json',
    baseline: 'npm-audit-baseline',
    ciResults: ['quality-npm-audit.count'],
    // The report is read from stdout alone, as CI does (`> report.json`): an
    // npm warning on stderr must not make a clean report unreadable.
    evaluate: ({ stdout, output, floor }) => {
      const found = parseAuditHighCritical(stdout ?? output);
      if (found === null) {
        return { status: COULD_NOT_RUN, detail: 'no readable audit report (network?)' };
      }
      return {
        status: found > floor ? FAIL : PASS,
        detail: againstFloor(found, 'high+critical', floor, 'npm-audit-baseline'),
      };
    },
  },
  {
    id: 'build',
    command: 'npm run build',
    // As in CI: the articles endpoint allow-lists hosts, so the build verifies
    // compilation without depending on it.
    env: { SEO_REQUIRE_ARTICLES: 'false' },
    ciResults: ['quality-build.exit'],
    evaluate: exitOnly,
  },
  {
    id: 'bundle',
    command: 'npm run bundle:check',
    // Measures the `dist/` the build gate wrote. After a failed build that
    // directory is the previous run's, and measuring it would report a pass
    // for code that was never built.
    needsPass: 'build',
    ciResults: ['quality-bundle-size.exit'],
    evaluate: ({ exitCode }) => {
      if (exitCode === 0) return { status: PASS, detail: '' };
      if (exitCode === 2) {
        return { status: COULD_NOT_RUN, detail: 'no dist/ to measure: fix the build first' };
      }
      return { status: FAIL, detail: 'a metric grew past its floor + 5%' };
    },
  },
  {
    id: 'test',
    command:
      'npm test -- --coverage && node scripts/ops/check-file-coverage.mjs frontend coverage/coverage-summary.json',
    ciResults: ['quality-test.exit'],
    // The engineering inventory in this suite compares the checkout with a
    // base commit. See `comparisonBase` below.
    needsBase: true,
    evaluate: exitOnly,
  },
  {
    id: 'test:server',
    command:
      'npm run test:coverage:server && node scripts/ops/check-file-coverage.mjs backend coverage-server/coverage-summary.json',
    ciResults: ['quality-test-server.exit'],
    evaluate: exitOnly,
  },
];

/**
 * The commit the engineering inventory compares the checkout with
 * (`src/test/inventory-source.ts`), as `QUALITY_BASE`.
 *
 * In Actions the inventory compares with `main`, the first parent of the
 * tested merge. Left to itself it compares with `HEAD` locally, so a growth
 * already committed passed `verify` and failed CI: #793 on 2026-12-16, #915
 * on 2026-12-24. So verify fetches `main` and hands its tip over; the
 * inventory then compares with its merge base with `HEAD`, the branch point.
 *
 * `git(args)` runs git and returns `{ status, stdout }`. A `QUALITY_BASE`
 * already set is kept. When the fetch fails (offline), the last fetched
 * `origin/main` is used and the summary says so. With no `origin/main` at all
 * there is nothing to compare with, and the test gate does not run rather than
 * pass against `HEAD`.
 */
export function comparisonBase(env, git) {
  if (env.QUALITY_BASE) {
    return { sha: env.QUALITY_BASE, label: `QUALITY_BASE ${env.QUALITY_BASE.slice(0, 7)}` };
  }
  const fetched = git(['fetch', '--quiet', 'origin', 'main']).status === 0;
  const ref = git(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}']);
  const sha = ref.status === 0 ? ref.stdout.trim() : '';
  if (!sha) {
    return {
      sha: null,
      reason:
        'no origin/main to compare the engineering inventory with: run `git fetch origin main`',
    };
  }
  return {
    sha,
    label: fetched
      ? `main at ${sha.slice(0, 7)}`
      : `origin/main at ${sha.slice(0, 7)} (could not fetch: as last fetched)`,
  };
}

/**
 * Why a gate cannot run given the results so far, or `null` when it can.
 * A gate that names `needsPass` reads what that gate produced, so it runs only
 * when that gate ran in this same run and passed. This covers `--only bundle`
 * as well: without the build, `dist/` is whatever an earlier run left. A gate
 * that names `needsBase` runs only with a comparison base (`comparisonBase`).
 */
export function blockedBy(gate, results, { base } = {}) {
  if (gate.needsBase && !base?.sha) return base?.reason ?? 'no comparison base';
  if (!gate.needsPass) return null;
  const needed = results.find((result) => result.id === gate.needsPass);
  if (!needed) return `needs the ${gate.needsPass} gate in the same run`;
  if (needed.status !== PASS) return `the ${gate.needsPass} gate did not pass`;
  return null;
}

/** One line of the closing verdict, given every gate's result. */
export function summarise(results, { partial }) {
  const failed = results.filter((result) => result.status === FAIL);
  const unrun = results.filter((result) => result.status === COULD_NOT_RUN);
  if (failed.length > 0) {
    return {
      exitCode: 1,
      line: `RESULT: FAIL (${failed.map((result) => result.id).join(', ')})`,
    };
  }
  if (unrun.length > 0) {
    return {
      exitCode: 2,
      line: `RESULT: INCOMPLETE, could not run ${unrun.map((result) => result.id).join(', ')}. Not a pass: say which gate and why.`,
    };
  }
  if (partial) {
    return {
      exitCode: 0,
      line: `RESULT: PARTIAL, ${results.length} of ${GATES.length} gates passed. Not a ship verdict: run \`npm run verify\` with no arguments before pushing.`,
    };
  }
  return { exitCode: 0, line: `RESULT: PASS, all ${GATES.length} CI gates passed locally.` };
}
