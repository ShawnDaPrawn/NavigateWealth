import { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import type { Snapshot } from './inventory-source';
import { isProductionCaller, measure } from './kv-access-inventory';
import { inventory, owner } from './kv-table-access';
import { classifications } from './route-inventory';

const server = 'src/supabase/functions/server/';
const registry = server + '__tests__/route-auth-classification.ts';
type Counts = Record<string, number>;

function counts(files: string[]) {
  const result: Counts = {};
  for (const file of files) result[file] = (result[file] ?? 0) + 1;
  return result;
}

function access(sources: Map<string, string>) {
  const { imports, calls, prefixReads, tables } = measure(sources);
  return {
    imports: counts(imports),
    calls: counts(calls),
    prefixReads: counts(prefixReads),
    tables: inventory(tables.sites),
    excludedTables: inventory(tables.excluded.filter((entry) => 'operation' in entry)),
    tableReviews: counts(
      [...tables.review, ...tables.excluded.filter((entry) => 'reason' in entry)].map(
        (entry) => entry.file + ' ' + entry.reason,
      ),
    ),
  };
}

function storeSources(snapshot: Snapshot) {
  const sources = new Map<string, string>();
  for (const file of snapshot.files) {
    if (!file.startsWith(server)) continue;
    const name = file.slice(server.length);
    if (isProductionCaller(name)) sources.set(name, snapshot.read(file));
  }
  return sources;
}

// Apply the same scope as eslint.config.mjs to both snapshots.
function independentRoots(snapshot: Snapshot) {
  const roots: string[] = [];
  for (const file of snapshot.files) {
    const name = file.match(/^src\/components\/admin\/modules\/([\w-]+)\/README\.md$/)?.[1];
    if (!name || !/^# .+ — standalone unit\r?\n/.test(snapshot.read(file))) continue;
    roots.push('src/components/admin/modules/' + name + '/', server + name + '/');
  }
  return roots;
}

// Recount the actual lines independently of any changes to the ceilings.
function lineCounts() {
  const linter = new Linter();
  const cache = new Map<string, { source: string; lines: number }>();
  return (snapshot: Snapshot) => {
    const excluded = independentRoots(snapshot);
    const oversized: Counts = {};
    for (const file of snapshot.files) {
      if (
        !/\.tsx?$/.test(file) ||
        file.endsWith('.d.ts') ||
        excluded.some((root) => file.startsWith(root))
      )
        continue;
      const source = snapshot.read(file);
      if (source.split(/\r\n|[\n\r\u2028\u2029]/).filter((line) => line.trim()).length <= 600)
        continue;
      let entry = cache.get(file);
      if (entry?.source !== source) {
        const messages = linter.verify(
          source,
          [
            {
              files: ['**/*.{ts,tsx}'],
              languageOptions: { parser },
              rules: {
                'max-lines': ['error', { max: 600, skipBlankLines: true, skipComments: true }],
              },
            },
          ],
          { filename: file, allowInlineConfig: false },
        );
        const issue = messages[0];
        const lines = issue?.ruleId === 'max-lines' && issue.message.match(/\((\d+)\)/);
        if (issue && !lines) throw new Error(file + ' line count failed: ' + issue.message);
        entry = { source, lines: lines ? Number(lines[1]) : 0 };
        cache.set(file, entry);
      }
      if (entry.lines) oversized[file] = entry.lines;
    }
    return oversized;
  };
}

export function scanAccessPair(previous: Snapshot, current: Snapshot) {
  const sources = storeSources(current);
  if (!sources.has('index.tsx')) throw new Error('Missing server sources');
  const now = access(sources);
  const before = storeSources(previous);
  const unchanged =
    before.size === sources.size && [...before].every(([file, text]) => sources.get(file) === text);

  return { previous: unchanged ? now : access(before), current: now };
}

export function scanPair(
  previous: Snapshot,
  current: Snapshot,
  stores = scanAccessPair(previous, current),
) {
  const recount = lineCounts();
  function scan(snapshot: Snapshot, store: ReturnType<typeof access>) {
    const limits: Counts = JSON.parse(snapshot.read('quality/baselines/source-lines.json'));
    const testFiles = snapshot.files.filter((path) => /\.(?:test|spec)\.tsx?$/.test(path));
    return {
      ...store,
      limits,
      oversized: recount(snapshot),
      routes: classifications(snapshot.read(registry)),
      tests: counts(testFiles),
    };
  }
  return {
    previous: scan(previous, stores.previous),
    current: scan(current, stores.current),
  };
}

type Inventory = ReturnType<typeof scanPair>['current'];

export function summary(data: Inventory) {
  function total(items: Counts) {
    return Object.values(items).reduce((sum, n) => sum + n, 0);
  }
  function byOwner(items: Counts) {
    const totals = { inScope: 0, standalone: 0, recovery: 0 };
    for (const [file, count] of Object.entries(items)) totals[owner(file)] += count;
    return totals;
  }
  const large = Object.keys(data.oversized);
  const largeTests = large.filter((p) => /\/__tests__\/|\.(?:test|spec)\./.test(p)).length;
  const tests = Object.keys(data.tests);
  const backend = tests.filter((p) => p.startsWith('src/supabase/functions/')).length;
  const routes = Object.values(data.routes);
  return {
    imports: byOwner(data.imports),
    calls: byOwner(data.calls),
    callers: byOwner(counts(Object.keys(data.calls))),
    prefixReads: byOwner(data.prefixReads),
    prefixCallers: byOwner(counts(Object.keys(data.prefixReads))),
    tables: total(data.tables),
    excludedTables: total(data.excludedTables),
    tableReviews: total(data.tableReviews),
    oversized: {
      production: large.length - largeTests,
      tests: largeTests,
      over800: large.filter((path) => data.oversized[path] > 800).length,
    },
    routes: {
      classified: routes.length,
      public: routes.filter((label) => label.startsWith('public/')).length,
    },
    testFiles: { total: tests.length, backend, web: tests.length - backend },
  };
}

type Values = Record<string, string | number>;
type Change = { key: string; before: number | string | null; after: number | string | null };

function differences(
  before: Values,
  after: Values,
  renamed: Map<string, string>,
  serverKeys = false,
) {
  const changes: Change[] = [];
  const consumed = new Set<string>();
  for (const [key, value] of Object.entries(after)) {
    // Server entries can have an operation and family, or a verb and path.
    const file = serverKeys ? (key.match(/^(.+?\.tsx?)(?: |$)/)?.[1] ?? key) : key;
    const oldPath = renamed.get(serverKeys ? server + file : file);
    const oldKey =
      serverKeys &&
      oldPath?.startsWith(server) &&
      owner(oldPath.slice(server.length)) === owner(file)
        ? oldPath.slice(server.length) + key.slice(file.length)
        : !serverKeys && oldPath
          ? oldPath
          : key;
    const original = !consumed.has(oldKey) && Object.hasOwn(before, oldKey) ? before[oldKey] : null;
    if (original !== null) consumed.add(oldKey);
    if (original !== value) changes.push({ key, before: original, after: value });
  }
  for (const key of Object.keys(before)) {
    if (!consumed.has(key)) changes.push({ key, before: before[key], after: null });
  }
  return changes;
}

export function compare(previous: Inventory, current: Inventory, renamed: Map<string, string>) {
  const changes: Record<string, Change[]> = {};
  const regressions: string[] = [];
  for (const metric of Object.keys(current) as Array<keyof Inventory>) {
    const serverKeys = !['limits', 'oversized', 'tests'].includes(metric);
    const delta = differences(previous[metric], current[metric], renamed, serverKeys);
    changes[metric] = delta;
    if (['routes', 'tests', 'excludedTables', 'tableReviews'].includes(metric)) continue;
    for (const { key, before, after } of delta) {
      if (serverKeys && owner(key) !== 'inScope') continue;
      if (typeof after === 'number' && after > Number(before)) {
        regressions.push(metric + ' ' + key + ' (' + (before ?? 0) + ' -> ' + after + ')');
      }
    }
  }
  return { changes, regressions };
}
