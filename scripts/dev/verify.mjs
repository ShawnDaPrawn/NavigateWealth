#!/usr/bin/env node
/**
 * `npm run verify` — every gate the CI `Quality Check` workflow enforces, in
 * one command, with one pass/fail line per gate.
 *
 * Why this exists: the gates used to be a list of eleven commands in
 * `AGENTS.md` that an agent retyped, and the ones easiest to leave out
 * (`typecheck:deno`, the separate backend coverage run, the ratchets that read
 * a count and not an exit code) were the ones that then failed after the push.
 * A list can be half-run. This cannot: it runs all of them, reads each result
 * the way CI does, and says so in a summary short enough to paste into a pull
 * request.
 *
 *   npm run verify                      every gate; the only run that counts
 *   npm run verify -- --only lint,test  a subset while iterating (says PARTIAL)
 *   npm run verify -- --bail            stop at the first failure
 *   npm run verify -- --list            print the gates and exit
 *
 * The engineering inventory in the test gate is compared with `main`, as CI
 * compares it: verify fetches `main` first and names the base in its summary
 * (see `comparisonBase` in `verify-gates.mjs`).
 *
 * Each gate's full output goes to `tmp/verify/<gate>.log` (git-ignored). Only
 * the tail of a failing gate is printed, so a clean run costs a dozen lines.
 *
 * Exit codes: 0 = every gate that ran passed, 1 = a gate failed, 2 = a gate
 * could not run (missing tool, no network). 2 is never a pass.
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import {
  COULD_NOT_RUN,
  FAIL,
  GATES,
  PASS,
  blockedBy,
  comparisonBase,
  summarise,
} from './verify-gates.mjs';

const ROOT = process.cwd();
const LOG_DIR = path.join(ROOT, 'tmp', 'verify');
const FAILURE_TAIL_LINES = 40;

/**
 * Tracked files `npm run build` rewrites from live article data. A verify run
 * must not leave them changed: `git add -A` afterwards would sweep fresh SEO
 * output into an unrelated commit. They are put back when they were clean
 * before the run. To commit new SEO output on purpose, run `npm run build`
 * by itself and add these by name.
 */
const BUILD_REGENERATES = [
  'public/llms.txt',
  'public/robots.txt',
  'public/sitemap.xml',
  'seo-route-manifest.json',
];

function parseArgs(argv) {
  const options = { only: null, bail: false, list: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--bail') options.bail = true;
    else if (arg === '--list') options.list = true;
    else if (arg === '--only') {
      options.only = (argv[index + 1] ?? '').split(',').filter(Boolean);
      index += 1;
    } else {
      console.error(`[verify] unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return options;
}

function readFloor(name) {
  const file = path.join(ROOT, 'quality', 'baselines', name);
  const digits = fs.readFileSync(file, 'utf8').replace(/\D/g, '');
  return Number(digits || 0);
}

function hasTool(tool) {
  return spawnSync(tool, ['--version'], { stdio: 'ignore' }).status === 0;
}

function formatDuration(ms) {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function logFileFor(gate) {
  return path.join(LOG_DIR, `${gate.id.replace(/[^a-z0-9]+/gi, '-')}.log`);
}

/** The gate command running now, so an interrupted run can stop it. */
let running = null;

function runCommand(gate) {
  return new Promise((resolve) => {
    // Both streams, interleaved, for the log and for the tools that print their
    // summary on either. stdout is also kept by itself: `npm audit --json`
    // writes its report there, and an npm warning on stderr in the middle of
    // it would make the JSON unreadable.
    const chunks = [];
    const stdoutChunks = [];
    const child = spawn(gate.command, {
      cwd: ROOT,
      shell: true,
      // Its own process group, so stopping the run stops npm and what npm
      // started, not only the shell in between.
      detached: true,
      // Plain output so the summary lines parse, as CI does with NO_COLOR.
      env: { ...process.env, NO_COLOR: '1', ...gate.env },
    });
    running = child;
    child.stdout.on('data', (chunk) => {
      chunks.push(chunk);
      stdoutChunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', (error) => {
      running = null;
      resolve({ exitCode: 127, output: String(error), stdout: '' });
    });
    child.on('close', (code) => {
      running = null;
      resolve({
        exitCode: code ?? 1,
        output: Buffer.concat(chunks).toString('utf8'),
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
      });
    });
  });
}

async function runGate(gate, resultsSoFar, base) {
  const started = Date.now();
  const blocked = blockedBy(gate, resultsSoFar, { base });
  if (blocked) return { id: gate.id, status: COULD_NOT_RUN, detail: blocked, ms: 0 };
  if (gate.requires && !hasTool(gate.requires)) {
    return {
      id: gate.id,
      status: COULD_NOT_RUN,
      detail: `${gate.requires} is not installed (see docs/runbooks/shipping.md)`,
      ms: 0,
    };
  }
  const run = await runCommand(gate);
  const logFile = logFileFor(gate);
  fs.writeFileSync(logFile, run.output);
  const floor = gate.baseline ? readFloor(gate.baseline) : undefined;
  const verdict = gate.evaluate({ ...run, floor });
  return { id: gate.id, ...verdict, ms: Date.now() - started, logFile, output: run.output };
}

function printFailureTail(result) {
  if (!result.output) return;
  const lines = result.output.trimEnd().split('\n');
  console.log(`  --- last ${Math.min(lines.length, FAILURE_TAIL_LINES)} lines of ${result.id} ---`);
  for (const line of lines.slice(-FAILURE_TAIL_LINES)) console.log(`  ${line}`);
  console.log(`  --- full log: ${path.relative(ROOT, result.logFile)} ---`);
}

function checkPreconditions() {
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) {
    console.error('[verify] node_modules is missing. Run `npm install` first.');
    process.exit(2);
  }
  // CI reads its Node version from .nvmrc. A different major has passed
  // locally and failed in CI before (PR #403), so it is reported, loudly.
  const wanted = fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim().replace(/^v/, '');
  const running = process.versions.node.split('.')[0];
  if (wanted.split('.')[0] !== running) {
    console.error(
      `[verify] Node ${running} is running, but .nvmrc (and CI) use ${wanted}. Switch versions: a result on the wrong Node is not CI's result.`,
    );
    process.exit(2);
  }
}

function changedFiles() {
  const result = spawnSync('git', ['diff', '--name-only'], { cwd: ROOT, encoding: 'utf8' });
  return new Set(result.stdout.split('\n').filter(Boolean));
}

/** Put back what the build regenerated, and name anything else a gate changed. */
function restoreGenerated(dirtyBefore) {
  const newlyDirty = [...changedFiles()].filter((file) => !dirtyBefore.has(file));
  const restore = newlyDirty.filter((file) => BUILD_REGENERATES.includes(file));
  const other = newlyDirty.filter((file) => !BUILD_REGENERATES.includes(file));
  if (restore.length > 0) {
    spawnSync('git', ['checkout', '--', ...restore], { cwd: ROOT });
    console.log(`[verify] put back what the build regenerated: ${restore.join(', ')}`);
  }
  if (other.length > 0) {
    console.log(`[verify] WARNING: changed during the run, not by you? ${other.join(', ')}`);
  }
}

/** Runs git in the checkout, for `comparisonBase`. A fetch gets a minute. */
function git(args) {
  const result = spawnSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 60_000,
  });
  return { status: result.status ?? 1, stdout: result.stdout ?? '' };
}

function describeTree() {
  const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  const sha = git(['rev-parse', '--short', 'HEAD']);
  const dirty = git(['status', '--porcelain']) ? 'with uncommitted changes' : 'clean tree';
  return `${sha}, ${dirty}`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));

  if (options.list) {
    for (const gate of GATES) console.log(`${gate.id.padEnd(22)}${gate.command}`);
    return 0;
  }

  let gates = GATES;
  if (options.only) {
    const unknown = options.only.filter((id) => !GATES.some((gate) => gate.id === id));
    if (unknown.length > 0) {
      console.error(`[verify] unknown gate: ${unknown.join(', ')}. Try --list.`);
      return 2;
    }
    gates = GATES.filter((gate) => options.only.includes(gate.id));
  }

  checkPreconditions();
  fs.mkdirSync(LOG_DIR, { recursive: true });

  const started = Date.now();
  const tree = describeTree();
  // What the engineering inventory compares with, as CI does: see
  // `comparisonBase`. Gates inherit it through the environment.
  const base = gates.some((gate) => gate.needsBase) ? comparisonBase(process.env, git) : null;
  if (base?.sha) process.env.QUALITY_BASE = base.sha;
  const dirtyBefore = changedFiles();
  // A run stopped half-way (Ctrl-C, a kill, a timeout) must not leave the
  // build's SEO output behind for the next `git add -A`, nor leave the gate it
  // was running alive to rewrite those files afterwards.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(signal, () => {
      if (running?.pid) {
        try {
          process.kill(-running.pid, 'SIGKILL');
        } catch {
          // Already gone.
        }
      }
      restoreGenerated(dirtyBefore);
      console.log(`[verify] stopped by ${signal}. RESULT: INCOMPLETE. Not a pass.`);
      process.exit(130);
    });
  }
  const results = [];
  for (const gate of gates) {
    process.stdout.write(`[verify] ${gate.id} ...\n`);
    const result = await runGate(gate, results, base);
    results.push(result);
    if (result.status !== PASS) printFailureTail(result);
    if (options.bail && result.status === FAIL) break;
  }

  restoreGenerated(dirtyBefore);

  const stopped = results.length < gates.length;
  const verdict = summarise(results, { partial: Boolean(options.only) || stopped });

  console.log('');
  const against = base?.sha ? `, compared with ${base.label}` : '';
  console.log(
    `verify: ${results.length} of ${GATES.length} gates on ${tree}${against} (${formatDuration(Date.now() - started)})`,
  );
  for (const result of results) {
    const detail = result.detail ? `  ${result.detail}` : '';
    console.log(
      `  ${result.status.padEnd(14)}${result.id.padEnd(22)}${formatDuration(result.ms).padEnd(8)}${detail}`.trimEnd(),
    );
  }
  console.log(verdict.line);
  return verdict.exitCode;
}

main().then(
  (code) => process.exit(code),
  (error) => {
    console.error(`[verify] crashed: ${error?.stack ?? error}`);
    process.exit(2);
  },
);
