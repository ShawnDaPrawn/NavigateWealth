// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const file = 'quality/baselines/source-lines.json';
type Limits = Record<string, number>;
const limits: Limits = JSON.parse(readFileSync(file, 'utf8'));

describe('source line limits', () => {
  it('keeps exceptions tied to tracked files', () => {
    const tracked = new Set(
      execFileSync('git', ['ls-files', '-z', '--', 'src'], { encoding: 'utf8' }).split('\0'),
    );
    expect(Object.keys(limits).filter((name) => !tracked.has(name))).toEqual([]);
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
