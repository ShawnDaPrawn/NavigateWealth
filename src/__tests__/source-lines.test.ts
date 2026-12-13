// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const file = 'quality/baselines/source-lines.json';
type Limits = Record<string, number>;
const limits: Limits = JSON.parse(readFileSync(file, 'utf8'));

function increases(previous: Limits, current: Limits): string[] {
  return Object.keys(current).filter((name) => current[name] > (previous[name] ?? 600));
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

describe('source line limits', () => {
  it('allows a split, a lower ceiling or no change, never new or larger exceptions', () => {
    const before = { a: 731, b: 812, c: 902 };
    expect(increases(before, { a: 730, b: 812 })).toEqual([]);
    expect(increases(before, { a: 732, d: 601 })).toEqual(['a', 'd']);
  });

  it('keeps the exceptions tied to tracked files and compares them with the base', () => {
    const tracked = new Set(git('ls-files', 'src').split('\n'));
    expect(Object.keys(limits).filter((name) => !tracked.has(name))).toEqual([]);

    // In a PR, Actions checks out the test merge and both parents. Locally
    // compare the working copy to HEAD, including changes already staged.
    const base = process.env.GITHUB_EVENT_NAME === 'pull_request' ? 'HEAD^1' : 'HEAD';
    if (!git('ls-tree', '--name-only', base, '--', file)) return; // initial baseline
    const previous: Limits = JSON.parse(git('show', base + ':' + file));
    expect(increases(previous, limits), 'Split the file instead of raising its limit').toEqual([]);
  });

  it('uses the real ESLint configuration for new files, tests and existing exceptions', async () => {
    const eslint = new ESLint();
    async function check(filePath: string, count: number) {
      const code = '// header\n\n/* comment\n   only */\n' + 'void 0;\n'.repeat(count);
      const [result] = await eslint.lintText(code, { filePath });
      expect(result.fatalErrorCount).toBe(0);
      return result.messages.filter((msg) => msg.ruleId === 'max-lines').map((msg) => msg.severity);
    }
    for (const path of [
      'src/Example.tsx',
      'src/supabase/functions/server/__tests__/example.test.ts',
    ]) {
      expect(await check(path, 600)).toEqual([]);
      expect(await check(path, 601)).toEqual([2]);
    }
    const legacy = Object.keys(limits)[0];
    if (legacy) {
      expect(await check(legacy, limits[legacy])).toEqual([]);
      expect(await check(legacy, limits[legacy] + 1)).toEqual([2]);
    }
    expect(await check('scripts/example.mjs', 1001)).toEqual([]);
  }, 20000);
});
