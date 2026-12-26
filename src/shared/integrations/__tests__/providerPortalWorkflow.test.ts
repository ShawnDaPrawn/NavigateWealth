/**
 * What the hosted portal job leaves behind on GitHub: nothing about a client.
 *
 * This repository is public, so anyone with a GitHub account can download what
 * a workflow stores and read what it prints. The job signs in to a provider's
 * portal and reads client policies, so it stores nothing there, and none of
 * the worker's own output reaches the log. Navigate Wealth has all of it.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const workflow = readFileSync(
  resolve(__dirname, '../../../../.github/workflows/provider-portal-worker.yml'),
  'utf8',
);

const work = mkdtempSync(join(tmpdir(), 'nw-portal-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

/** The script of the step that starts the worker, as GitHub would run it. */
function workerStep(): string {
  const at = workflow.indexOf('- name: Run provider portal worker\n');
  expect(at).toBeGreaterThan(-1);
  const next = workflow.indexOf('\n      - name: ', at);
  const step = workflow.slice(at, next === -1 ? undefined : next);
  const block = step.split('        run: |\n')[1];
  return (block ?? step.split('        run: ')[1]).replace(/^ {10}/gm, '');
}

/** Runs that step with a worker that prints a client's name and then exits. */
function runStep(exitCode: number) {
  writeFileSync(
    join(work, 'npm'),
    `#!/usr/bin/env bash\necho 'Thandi Canary / POL123'\necho 'Thandi Canary failed' >&2\nexit ${exitCode}\n`,
  );
  chmodSync(join(work, 'npm'), 0o755);
  const result = spawnSync('bash', ['--noprofile', '--norc', '-e', '-c', workerStep()], {
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      PATH: `${work}:${process.env.PATH}`,
      NW_PORTAL_JOB_ID: 'job-1',
      NW_PORTAL_MODE: 'discover',
    },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

describe('the hosted portal job', () => {
  it('stores nothing on GitHub and records nothing to store', () => {
    expect(workflow).not.toMatch(/upload-artifact|actions\/cache/);
    expect(workflow).not.toMatch(/NW_PLAYWRIGHT_RECORD_|NW_PORTAL_DEBUG_DIR|--debug-dir|--record-/);
  });

  it.each([0, 1])('prints nothing the worker said when it exits with %i', (exitCode) => {
    const { status, output } = runStep(exitCode);
    expect(status).toBe(exitCode);
    expect(output).not.toContain('Canary');
    expect(output).not.toContain('POL123');
  });

  it('says where to look when a job fails', () => {
    expect(runStep(1).output).toMatch(/::error::.*Navigate Wealth/);
  });
});
