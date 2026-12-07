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
