/**
 * The Edge Function has to fit in one deploy.
 *
 * Supabase rejects a function whose source is over 5 MB as it measures it,
 * and the deploy refuses earlier, at the guard in
 * `scripts/build/strip-edge-function.mjs`. That guard used to run only in the
 * deploy workflow, after the merge. On 2026-12-07 a change passed every gate,
 * merged, and then could not deploy: the SPA went live against a server that
 * did not have its routes, and every later server change was stuck behind it.
 *
 * This runs the same measurement, on the same files, before the merge. It
 * writes nothing.
 *
 * IF THIS FAILS: the server's import graph is over the guard. Do not raise
 * the guard (the script says why). Take code out of what
 * `src/supabase/functions/server/index.tsx` imports: a shared module the
 * server uses one constant of ships whole, so move that constant to a module
 * of its own; delete server code nothing calls. Past that, the function has
 * to be split (docs/ROADMAP.md, Stage E).
 *
 * Run: npx vitest run src/__tests__/edge-function-payload.test.ts
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function measure(): { output: string; passed: boolean } {
  try {
    const output = execFileSync('node', ['scripts/build/strip-edge-function.mjs', '--check'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { output, passed: true };
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string };
    return { output: `${failed.stdout ?? ''}${failed.stderr ?? ''}`, passed: false };
  }
}

describe('Edge Function payload', () => {
  it('is under the deploy guard', () => {
    const { output, passed } = measure();

    // The import graph was walked: a fallback to "every file" would measure
    // something the deploy does not ship.
    expect(output).toMatch(/the function imports \d+ of them, \d+\.\d+ MB after stripping/);
    expect(output).not.toMatch(/import graph unavailable/);
    expect(passed, output).toBe(true);
  }, 120_000);
});

it('keeps import syntax and literal whitespace in the disposable deploy copy', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'edge-strip-'));
  const dir = join(cwd, 'src/supabase/functions/server');
  const entry = join(dir, 'index.tsx');
  const lazy = join(dir, 'lazy.ts');
  const script = resolve('scripts/build/strip-edge-function.mjs');
  try {
    mkdirSync(dir, { recursive: true });
    const source =
      'import "./side.ts";\nexport async function load() {\n  const num: number = 5;\n  return [num,await import("./lazy.ts")];\n}';
    writeFileSync(entry, source);
    writeFileSync(join(dir, 'side.ts'), 'export const side = true;');
    writeFileSync(lazy, 'export const value = `line one\n    indented line two`;');
    execFileSync(process.execPath, [script, '--check'], { cwd });
    expect(readFileSync(entry, 'utf8')).toBe(source);
    execFileSync(process.execPath, [script], {
      cwd,
      env: { ...process.env, STRIP_EDGE_ALLOW_DIRTY: '1' },
    });
    const output = readFileSync(entry, 'utf8');
    expect(output).toContain('import "./side.ts"');
    expect(output).toContain('import("./lazy.ts")');
    expect(output).toContain('\nconst num = 5;');
    expect(readFileSync(lazy, 'utf8')).toContain('line one\n    indented line two');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

/**
 * Supabase installs every npm package the function names, and answers a deploy
 * that is too heavy with only "Function deploy failed due to an internal error".
 * On 2026-12-24 a PDF library upgrade brought in a drawing library built for
 * eleven platforms (293 MB unpacked). Nothing here noticed, and 28 of the next 29
 * attempts to deploy were refused (docs/INCIDENTS.md).
 *
 * IF THIS FAILS: a package brings in compiled files for named platforms, which
 * the server never uses. Pin a version without them, or another package.
 */
describe('Edge Function packages', () => {
  const lock = JSON.parse(readFileSync('src/supabase/functions/server/deno.lock', 'utf8')) as {
    specifiers: Record<string, string>;
    npm: Record<string, { os?: string[]; cpu?: string[] }>;
  };

  it('brings in nothing compiled for a platform', () => {
    const compiled = Object.entries(lock.npm).filter(([, { os, cpu }]) => os || cpu);
    expect(compiled.map(([name]) => name)).toEqual([]);
  });

  it('locks the PDF library the server loads', () => {
    const server = 'src/supabase/functions/server/';
    const used = ['pdf-text.ts', 'pdf-password.ts', 'esign-pdf-analysis.ts'].map(
      (file) => readFileSync(server + file, 'utf8').match(/npm:pdfjs-dist@[\d.]+/)?.[0],
    );
    const locked = Object.keys(lock.specifiers).filter((name) => name.includes('pdfjs-dist'));
    expect(locked).toEqual([...new Set(used)]);
  });
});
