// @vitest-environment node
/**
 * What a workflow may do, and whose code it runs.
 *
 * WHY THIS EXISTS. A workflow runs code from outside this repository next to our
 * secrets: the deploy holds the key to every Edge Function. A tag such as `@v3`
 * can be moved to other code by whoever holds that repository, and a workflow
 * that names no rights gets whatever the repository's setting gives, which may
 * be the right to write. So each workflow names its rights, and each action is
 * named by the commit that was read and ran.
 *
 * IF THIS FAILS:
 * - "names its rights": add `permissions:` with `contents: read`, and only what
 *   the steps need beside it.
 * - "names actions by commit": write `uses: owner/name@<40 characters> # v1`.
 *   The log of a run names the commit under "Set up job". Dependabot raises it
 *   together with the version behind the `#`.
 * - "ends": add `timeout-minutes` to the job. Without it a job that hangs runs
 *   for six hours.
 *
 * Run: npx vitest run src/__tests__/workflow-rights.test.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FOLDER = '.github/workflows';
const workflows = readdirSync(FOLDER)
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => ({ file, text: readFileSync(`${FOLDER}/${file}`, 'utf8') }));

/** The lines under a key at the left margin: `permissions:` → what it holds. */
function block(text: string, key: string): string | null {
  const found = new RegExp(`^${key}:(.*(?:\\n(?:[ \\t].*|#.*)?)*)`, 'm').exec(text);
  return found ? found[1].replace(/#.*$/gm, '').trim() : null;
}

const jobsOf = (text: string) =>
  (block(text, 'jobs') ?? '').split(/^ {2}(?=[\w-]+:\s*$)/m).filter((job) => job.trim());

describe('every workflow', () => {
  it('is read (so a moved folder cannot pass)', () => {
    expect(workflows.length).toBeGreaterThan(9);
    expect(workflows.flatMap(({ text }) => jobsOf(text)).length).toBeGreaterThan(14);
  });

  it.each(workflows)('$file names its rights, and not all of them', ({ text }) => {
    const rights = block(text, 'permissions');
    expect(rights, 'no permissions at the left margin').not.toBeNull();
    expect(rights).not.toMatch(/write-all|read-all/);
    expect(rights).not.toMatch(/contents:\s*write/);
  });

  it.each(workflows)('$file names actions by commit', ({ text }) => {
    const used = [...text.matchAll(/^\s*(?:-\s*)?uses:\s*(.+)$/gm)].map(([, name]) => name.trim());
    const outside = used.filter((name) => !name.startsWith('./'));
    expect(outside.filter((name) => !/^[\w./-]+@[0-9a-f]{40} # v\d/.test(name))).toEqual([]);
  });

  it.each(workflows)('$file ends', ({ text }) => {
    const endless = jobsOf(text).filter((job) => !/^ {4}timeout-minutes: \d+/m.test(job));
    expect(endless.map((job) => job.split(':')[0].trim())).toEqual([]);
  });
});

describe('the deploy of the Edge Functions', () => {
  const { text } = workflows.find(({ file }) => file === 'deploy-supabase-function.yml')!;

  // Two merges in a row start two runs. When the older one has to try again, it
  // would finish last and leave the older server live.
  it('waits for the one before it, and is never stopped half way', () => {
    const queue = block(text, 'concurrency');
    expect(queue).toMatch(/group: deploy-supabase-function$/m);
    expect(queue).toMatch(/cancel-in-progress: false/);
  });

  it('uses one version of the Supabase CLI, not the newest of the day', () => {
    expect(text).toMatch(/setup-cli@.+\n\s+with:\n(?:\s+#.*\n)*\s+version: \d+\.\d+\.\d+$/m);
  });
});
