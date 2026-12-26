// @vitest-environment node
import { mkdirSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { classifications } from '../test/route-inventory';
import { compare, scanAccessPair, scanPair, summary } from '../test/engineering-inventory';
import { comparisonBase, parseChanges, snapshots, type Snapshot } from '../test/inventory-source';

const server = 'src/supabase/functions/server/';
const registry = server + '__tests__/route-auth-classification.ts';
const group = (access: string) =>
  'const ROUTE_AUTH_GROUPS = [{kind: "example", classification: "' +
  access +
  '", routes: ["api.ts GET /profile"]}]';
const store = 'import * as kv from "./kv_store.tsx";\n';
const query = 'db.from("kv_store_91ed8379").select("*").like("key","user_profile:%");\n';

function fixture(files: Record<string, string>, limits: Record<string, number> = {}): Snapshot {
  const entries: Record<string, string> = {
    [server + 'index.tsx']: '',
    [registry]: group('guarded'),
    ...files,
  };
  return {
    files: Object.keys(entries),
    read: (file) => {
      if (file === 'quality/baselines/source-lines.json') return JSON.stringify(limits);
      if (!Object.hasOwn(entries, file)) throw new Error('Missing fixture ' + file);
      return entries[file];
    },
  };
}

function check(a: Snapshot, b: Snapshot, changes: string[] = []) {
  const pair = scanPair(a, b);
  return compare(pair.previous, pair.current, parseChanges(changes).renamed);
}

describe('engineering inventory', () => {
  it('uses the first parent in Actions and refuses ambiguous local base arguments', () => {
    for (const event of ['pull_request', 'push', 'workflow_dispatch']) {
      expect(comparisonBase(event, 'ignore')).toBe('HEAD^1');
    }
    expect(comparisonBase('local', '')).toBe('HEAD');
    expect(() => comparisonBase('local', '--help')).toThrow('commit SHA');
  });

  it('reports new callers, raw imports and prefix reads despite an offset elsewhere', () => {
    const a = fixture({ [server + 'a.ts']: store + 'kv.getByPrefix("a"); kv.get("b");' });
    const b = fixture({
      [server + 'b.ts']: store + 'kv.getByPrefix("a");',
      [server + 'alias.ts']: store,
    });
    expect(check(a, b).regressions.sort()).toEqual([
      'calls b.ts (0 -> 1)',
      'imports alias.ts (0 -> 1)',
      'imports b.ts (0 -> 1)',
      'prefixReads b.ts (0 -> 1)',
    ]);
  });

  it('recognises a rename, but a copy, a changed operation and growth get no free allowance', () => {
    const old = server + 'old file.ts';
    const next = server + 'new file.ts';
    const code = store + 'kv.get("k");\n' + query;
    const a = fixture({ [old]: code });
    const b = fixture({ [next]: code });
    expect(check(a, b, ['R100', old, next]).regressions).toEqual([]);
    const copy = fixture({ [old]: code, [next]: code });
    expect(check(a, copy, ['C100', old, next]).regressions).toHaveLength(3);
    const changed = fixture({
      [next]: code.replace('select("*")', 'delete()') + 'kv.get("second");',
    });
    expect(check(a, changed, ['R080', old, next]).regressions).toEqual([
      'calls new file.ts (1 -> 2)',
      'tables new file.ts delete user_profile (0 -> 1)',
    ]);
    expect(check(a, fixture({})).regressions).toEqual([]);
  });

  it('measures counted lines separately from the ceiling, even if both ceilings shrink', () => {
    const source = (n: number) => '// header\n\n' + 'void 0;\n'.repeat(n);
    const a = fixture({ 'src/a.ts': source(608) }, { 'src/a.ts': 620 });
    const b = fixture({ 'src/b.ts': source(609) }, { 'src/b.ts': 610 });
    expect(check(a, b).regressions).toHaveLength(2);
    const uncapped = fixture({ 'src/b.ts': source(601) });
    expect(check(a, uncapped).regressions).toEqual(['oversized src/b.ts (0 -> 601)']);
    const move = ['R099', 'src/a.ts', 'src/b.ts'];
    expect(check(a, b, move).regressions).toEqual(['oversized src/b.ts (608 -> 609)']);
    const lower = fixture({ 'src/b.ts': source(607) }, { 'src/b.ts': 607 });
    expect(check(a, lower, move).regressions).toEqual([]);
    const raised = fixture({ 'src/a.ts': source(608) }, { 'src/a.ts': 621 });
    expect(check(a, raised).regressions).toEqual(['limits src/a.ts (620 -> 621)']);
    expect(check(a, fixture({ 'src/a.ts': source(600) })).regressions).toEqual([]);
  });

  it('keeps independent owners separate when a file moves into the application', () => {
    const code = store + 'kv.get("k");';
    const old = server + 'locked/old.ts';
    const next = server + 'next.ts';
    const a = fixture({ [old]: code });
    const b = fixture({ [next]: code });
    expect(check(a, b, ['R100', old, next]).regressions).toEqual([
      'imports next.ts (0 -> 1)',
      'calls next.ts (0 -> 1)',
    ]);
  });

  it('shows policy changes and test replacements even with equal totals', () => {
    const a = fixture({ 'src/one.test.tsx': '' });
    const b = fixture({ [registry]: group('public'), [server + 'two.spec.ts']: '' });
    const { changes } = check(a, b);
    expect(changes.routes).toEqual([
      { key: 'api.ts GET /profile', before: 'guarded/example', after: 'public/example' },
    ]);
    expect(changes.tests).toHaveLength(2);
    expect(summary(scanPair(a, b).current).testFiles).toEqual({ total: 1, backend: 1, web: 0 });
    expect(() => classifications(group('public').replace('"public"', 'calculate()'))).toThrow();
  });

  describe('checkout inventory', () => {
    let trees: ReturnType<typeof snapshots>;
    let stores: ReturnType<typeof scanAccessPair>;

    // Binding two TypeScript programs and linting the entire repository are
    // independent scans. Give each its own time budget under V8 coverage.
    beforeAll(() => {
      trees = snapshots();
      stores = scanAccessPair(trees.previous, trees.current);
    }, 90000);

    it('compares the checkout with the base and publishes the measured inventory', () => {
      const files = new Set(trees.current.files);
      expect(files.has('src/__tests__/engineering-inventory.test.ts')).toBe(true);
      const { previous, current } = scanPair(trees.previous, trees.current, stores);
      const result = compare(previous, current, trees.renamed);
      if (process.env.GITHUB_ACTIONS === 'true' || process.env.QUALITY_INVENTORY === '1') {
        const report = {
          version: 1,
          base: trees.base,
          head: trees.head,
          renamed: Object.fromEntries(trees.renamed),
          before: summary(previous),
          after: summary(current),
          current,
          ...result,
        };
        const dir = process.env.GITHUB_ACTIONS === 'true' ? '.' : 'tmp';
        mkdirSync(dir, { recursive: true });
        writeFileSync(dir + '/quality-inventory.json', JSON.stringify(report, null, 2) + '\n');
      }
      expect(result.regressions, 'Remove direct access or split oversized files').toEqual([]);
    }, 90000);
  });
});
