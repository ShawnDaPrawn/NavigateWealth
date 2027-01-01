/**
 * `npm run verify` must run every gate CI enforces, and read each one the way
 * CI does.
 *
 * The first half pins the parsers against the exact summary lines the tools
 * print, including the decoys that have misled a looser pattern before. The
 * second half reads the workflow itself: every `quality-*` result file its
 * "Enforce quality gates" step consumes has to belong to a gate in
 * `scripts/dev/verify-gates.mjs`. Add a gate to CI without adding it there and
 * this fails, which is the point — a local run that looks complete and is not
 * is the failure `AGENTS.md` exists to prevent.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  COULD_NOT_RUN,
  FAIL,
  GATES,
  PASS,
  blockedBy,
  comparisonBase,
  groupDenoErrorCodes,
  parseAuditHighCritical,
  parseDenoErrors,
  parseDepcruiseViolations,
  parseLintWarnings,
  summarise,
} from '../../scripts/dev/verify-gates.mjs';

/** The script module is plain JavaScript, so its shapes are declared here. */
interface GateRun {
  exitCode: number;
  output: string;
  stdout?: string;
  floor?: number;
}
interface Gate {
  id: string;
  command: string;
  needsPass?: string;
  needsBase?: boolean;
  baseline?: string;
  ciResults: string[];
  evaluate: (run: GateRun) => { status: string; detail: string };
}
const gates = GATES as Gate[];

const ROOT = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

function gate(id: string) {
  const found = gates.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no gate ${id}`);
  return found;
}

describe('verify: reading each tool the way CI reads it', () => {
  it('reads the ESLint warning count from the summary tuple, not the --fix decoy', () => {
    const output = [
      '✖ 3 problems (0 errors, 3 warnings)',
      '  0 errors and 1 warning potentially fixable with the `--fix` option.',
    ].join('\n');
    expect(parseLintWarnings(output)).toBe(3);
  });

  it('treats a clean ESLint run, which prints no summary, as zero warnings', () => {
    expect(parseLintWarnings('\n> eslint .\n\n')).toBe(0);
  });

  it('fails lint on a warning above the floor even though ESLint exits 0', () => {
    const run = { exitCode: 0, output: '✖ 1 problem (0 errors, 1 warning)', floor: 0 };
    expect(gate('lint').evaluate(run).status).toBe(FAIL);
    expect(gate('lint').evaluate({ ...run, floor: 1 }).status).toBe(PASS);
  });

  it('reads the Deno error count, and refuses to call a summary-less failure zero', () => {
    expect(parseDenoErrors('Check index.tsx', 0)).toBe(0);
    expect(parseDenoErrors('error: TS2559 ...\nFound 4 errors.', 1)).toBe(4);
    // Deno prints no "Found N errors" line for exactly one error.
    expect(parseDenoErrors('error: TS2559 [ERROR]: ...', 1)).toBeNull();
    expect(
      gate('typecheck:deno').evaluate({ exitCode: 1, output: 'TS2559', floor: 0 }).status,
    ).toBe(FAIL);
  });

  it('groups Deno errors by code so unresolved-types noise is recognisable', () => {
    const output = 'TS7006 a\nTS7006 b\nTS2559 c\nFound 3 errors.';
    expect(groupDenoErrorCodes(output)).toEqual([
      ['TS7006', 2],
      ['TS2559', 1],
    ]);
    expect(gate('typecheck:deno').evaluate({ exitCode: 1, output, floor: 0 }).detail).toContain(
      '2 TS7006, 1 TS2559',
    );
  });

  it('reads the dependency-cruiser count, with a clean run as zero', () => {
    expect(parseDepcruiseViolations('x 210 dependency violations (0 errors, 210 warnings).')).toBe(
      210,
    );
    expect(parseDepcruiseViolations('✔ no dependency violations found (1 modules)')).toBe(0);
  });

  it('counts only high and critical advisories, and ignores the audit exit code', () => {
    const report = JSON.stringify({
      metadata: { vulnerabilities: { low: 4, moderate: 9, high: 12, critical: 1 } },
    });
    expect(parseAuditHighCritical(report)).toBe(13);
    const audit = gate('audit');
    expect(audit.evaluate({ exitCode: 1, output: report, floor: 13 }).status).toBe(PASS);
    expect(audit.evaluate({ exitCode: 1, output: report, floor: 12 }).status).toBe(FAIL);
  });

  it('reads the audit report from stdout, so an npm warning on stderr cannot spoil it', () => {
    const report = JSON.stringify({ metadata: { vulnerabilities: { high: 0, critical: 0 } } });
    const mixed = `npm warn Unknown env config "http-proxy".\n${report}`;
    expect(parseAuditHighCritical(mixed)).toBeNull();
    for (const vulnerabilities of [{}, { high: '0', critical: 0 }, { high: -1, critical: 1 }]) {
      expect(parseAuditHighCritical(JSON.stringify({ metadata: { vulnerabilities } }))).toBeNull();
    }
    expect(
      gate('audit').evaluate({ exitCode: 0, output: mixed, stdout: report, floor: 0 }),
    ).toEqual({
      status: PASS,
      detail: '0 high+critical (floor 0)',
    });
  });

  it('never reports an unreadable audit or a missing dist/ as a pass', () => {
    expect(
      gate('audit').evaluate({ exitCode: 1, output: 'npm ERR! network', floor: 0 }).status,
    ).toBe(COULD_NOT_RUN);
    expect(gate('bundle').evaluate({ exitCode: 2, output: '' }).status).toBe(COULD_NOT_RUN);
    expect(gate('bundle').evaluate({ exitCode: 1, output: '' }).status).toBe(FAIL);
  });
});

describe('verify: the closing verdict', () => {
  const passed = gates.map((candidate) => ({ id: candidate.id, status: PASS }));

  it('passes only when every gate ran and passed', () => {
    expect(summarise(passed, { partial: false })).toMatchObject({ exitCode: 0 });
    expect(summarise(passed, { partial: false }).line).toContain('RESULT: PASS');
  });

  it('labels a subset as partial, never as a pass', () => {
    const verdict = summarise(passed.slice(0, 2), { partial: true });
    expect(verdict.line).toContain('PARTIAL');
    expect(verdict.line).not.toContain('RESULT: PASS');
  });

  it('exits non-zero when a gate failed or could not run', () => {
    const failed = [...passed.slice(1), { id: 'format', status: FAIL }];
    expect(summarise(failed, { partial: false }).exitCode).toBe(1);
    const unrun = [...passed.slice(1), { id: 'format', status: COULD_NOT_RUN }];
    expect(summarise(unrun, { partial: false }).exitCode).toBe(2);
    expect(summarise(unrun, { partial: false }).line).toContain('Not a pass');
  });
});

describe('verify: a gate that reads what another gate produced', () => {
  // The bundle check measures dist/. On 2026-12-06 a build failed on a merge
  // fault, the bundle gate measured the dist/ of an earlier run, and printed
  // PASS under the failed build.
  it('does not measure the bundle unless the build passed in the same run', () => {
    const bundle = gate('bundle');
    expect(bundle.needsPass).toBe('build');
    expect(blockedBy(bundle, [{ id: 'build', status: PASS }])).toBeNull();
    expect(blockedBy(bundle, [{ id: 'build', status: FAIL }])).toContain('did not pass');
    expect(blockedBy(bundle, [{ id: 'build', status: COULD_NOT_RUN }])).toContain('did not pass');
    // `--only bundle`: no build in this run, so dist/ is whatever was left.
    expect(blockedBy(bundle, [])).toContain('same run');
  });

  it('names only gates that exist and that run earlier', () => {
    gates.forEach((candidate, index) => {
      if (!candidate.needsPass) return;
      const needed = gates.findIndex((other) => other.id === candidate.needsPass);
      expect(needed).toBeGreaterThanOrEqual(0);
      expect(needed).toBeLessThan(index);
    });
  });

  it('leaves every other gate free to run by itself', () => {
    expect(blockedBy(gate('lint'), [])).toBeNull();
  });
});

describe('verify: compares the engineering inventory with main, as CI does', () => {
  // Locally the inventory compares with HEAD unless QUALITY_BASE is set, so a
  // growth already committed passed `verify` and failed CI (#793, #915).
  const MAIN = 'a'.repeat(40);
  /** A git that answers the fetch and the origin/main lookup, and records the calls. */
  function fakeGit({ fetch = 0, ref = MAIN as string | null } = {}) {
    const calls: string[][] = [];
    const run = (args: string[]) => {
      calls.push(args);
      if (args[0] === 'fetch') return { status: fetch, stdout: '' };
      if (args[0] === 'rev-parse') {
        return ref ? { status: 0, stdout: `${ref}\n` } : { status: 1, stdout: '' };
      }
      throw new Error(`unexpected git ${args.join(' ')}`);
    };
    return { run, calls };
  }

  it('fetches main and hands its tip to the test gate', () => {
    const git = fakeGit();
    const base = comparisonBase({}, git.run);
    expect(git.calls[0]).toEqual(['fetch', '--quiet', 'origin', 'main']);
    expect(base).toEqual({ sha: MAIN, label: 'main at aaaaaaa' });
    expect(blockedBy(gate('test'), [], { base })).toBeNull();
  });

  it('uses the last fetched main when the fetch fails, and says so', () => {
    const base = comparisonBase({}, fakeGit({ fetch: 128 }).run);
    expect(base.sha).toBe(MAIN);
    expect(base.label).toContain('could not fetch');
  });

  it('keeps a QUALITY_BASE that is already set, without fetching', () => {
    const git = fakeGit();
    const base = comparisonBase({ QUALITY_BASE: 'b'.repeat(40) }, git.run);
    expect(base.sha).toBe('b'.repeat(40));
    expect(git.calls).toEqual([]);
  });

  it('does not run the test gate against HEAD when there is no main to compare with', () => {
    const base = comparisonBase({}, fakeGit({ fetch: 128, ref: null }).run);
    expect(base.sha).toBeNull();
    expect(blockedBy(gate('test'), [], { base })).toContain('git fetch origin main');
    expect(blockedBy(gate('test'), [])).not.toBeNull();
  });

  it('asks for a base only on the gate that runs the inventory', () => {
    expect(gates.filter((candidate) => candidate.needsBase).map((g) => g.id)).toEqual(['test']);
    expect(read('src/__tests__/engineering-inventory.test.ts')).toContain('snapshots');
    expect(read('src/test/inventory-source.ts')).toContain('process.env.QUALITY_BASE');
  });
});

describe('verify: covers every gate CI enforces', () => {
  const workflow = read('.github/workflows/quality-check.yml');
  const enforce = workflow.slice(workflow.indexOf('- name: Enforce quality gates'));

  it('has a gate for every result file the workflow enforces', () => {
    const enforced = new Set(
      [...enforce.matchAll(/cat (quality-[a-z-]+\.(?:exit|count))/g)].map((match) => match[1]),
    );
    expect(enforced.size).toBeGreaterThan(10);
    const covered = new Set(gates.flatMap((candidate) => candidate.ciResults));
    expect([...enforced].filter((file) => !covered.has(file))).toEqual([]);
  });

  it('runs both isolated checks before Deno can update the lock, and checks each inventory', () => {
    for (const id of ['test:edge-auth', 'test:database']) {
      expect(workflow).toContain('run: ' + gate(id).command);
      expect(gates.indexOf(gate(id))).toBeLessThan(gates.indexOf(gate('typecheck:deno')));
    }
    for (const [id, layer] of [
      ['test', 'frontend'],
      ['test:server', 'backend'],
    ]) {
      const check = 'node scripts/ops/check-file-coverage.mjs ' + layer;
      expect(workflow).toContain(check);
      expect(gate(id).command).toContain('&& ' + check);
    }
  });

  it('runs every part of the suite, and puts every part together', () => {
    const listed = /^ {8}part: \[(.+)\]$/m.exec(workflow)![1];
    const parts = listed.split(', ');
    expect(parts).toEqual(parts.map((_, index) => String(index + 1)));
    for (const [written, times] of [
      [`--shard=\${{ matrix.part }}/${parts.length} `, 1],
      [`for part in ${parts.join(' ')}; do`, 1],
      [`blob-{${parts.join(',')}}-${parts.length}.json &&`, 1],
      ['--shard', 1],
      ['--merge-reports', 1],
    ] as const) {
      expect(workflow.split(written).length - 1, written).toBe(times);
    }
  });

  it('decides only after every job, and on how each one ended', () => {
    const jobs = [...workflow.matchAll(/^ {2}([\w-]+):$/gm)].map((match) => match[1]);
    const others = jobs
      .slice(jobs.indexOf('static-checks'))
      .filter((job) => job !== 'quality-check');
    expect(others.length).toBeGreaterThan(3);
    const decides = workflow.slice(workflow.indexOf('\n  quality-check:\n'));
    expect(decides).toContain(`\n    needs: [${others.join(', ')}]\n`);
    for (const job of others) expect(decides).toContain(`\${{ needs.${job}.result }}`);
  });

  it('reads its floors from baseline files that exist', () => {
    for (const candidate of GATES) {
      if (!candidate.baseline) continue;
      expect(fs.existsSync(path.join(ROOT, 'quality/baselines', candidate.baseline))).toBe(true);
    }
  });

  it('is wired to `npm run verify`', () => {
    const scripts = JSON.parse(read('package.json')).scripts;
    expect(scripts.verify).toBe('node ./scripts/dev/verify.mjs');
  });
});
