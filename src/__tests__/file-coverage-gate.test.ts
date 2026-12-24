// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const script = resolve('scripts/ops/check-file-coverage.mjs');
const frontend = 'src/app/main.tsx';
const backend = 'src/supabase/functions/server/app.ts';
let project: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'nw-coverage-'));
  for (const name of [
    frontend,
    backend,
    'src/types.ts',
    'src/app/main.test.tsx',
    'src/supabase/functions/server/__tests__/fixture.ts',
  ]) {
    const path = join(project, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '');
  }
});
afterEach(() => rmSync(project, { recursive: true, force: true }));

function report(entries: Record<string, number>) {
  const summary = Object.fromEntries(
    Object.entries(entries).map(([file, covered]) => [
      join(project, file),
      { lines: { total: 2, covered } },
    ]),
  );
  writeFileSync(
    join(project, 'report.json'),
    JSON.stringify({
      total: { lines: { total: 30, covered: 30 } },
      [join(project, 'src/types.ts')]: { lines: { covered: 0, total: 0 } },
      ...summary,
    }),
  );
}

it('checks the frontend and backend inventories separately, omitting tests and erased types', () => {
  report({ [frontend]: 1, [backend]: 0 });
  expect(
    execFileSync(process.execPath, [script, 'frontend', 'report.json'], {
      cwd: project,
      encoding: 'utf8',
    }),
  ).toContain('1 executable files, 0 uncovered, 0 missing');
  const result = spawnSync(process.execPath, [script, 'backend', 'report.json'], {
    cwd: project,
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(backend);
});

it('fails when a source is silently dropped even if the aggregate looks perfect', () => {
  report({ [frontend]: 2 });
  writeFileSync(join(project, 'src/app/lost.ts'), 'export const lost = true;');
  const result = spawnSync(process.execPath, [script, 'frontend', 'report.json'], {
    cwd: project,
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Missing from coverage: src/app/lost.ts');
});

it('rejects malformed results', () => {
  report({ [backend]: 3 });
  const result = spawnSync(process.execPath, [script, 'backend', 'report.json'], {
    cwd: project,
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Invalid line coverage');
});
