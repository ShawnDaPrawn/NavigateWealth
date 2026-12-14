// @vitest-environment node
/**
 * Count actual calls to the raw store, including aliased imports. Track modules
 * separately because passing the store to another function adds a dependency
 * without a single direct call. Direct table queries bypass the wrapper
 * entirely. Check them independently, including files with no store import.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { announceRatchetSlack } from '../../../../test/ratchet-notice';
import { createTableDetector, inventory, owner } from './kv-table-access';

const server = resolve(__dirname, '..');
const baselines = resolve(server, '../../../../quality/baselines');

function isProductionCaller(file: string) {
  return (
    /\.tsx?$/.test(file) &&
    !/\.(?:test|spec|d)\.tsx?$/.test(file) &&
    !file.split('/').includes('__tests__') &&
    !file.startsWith('repositories/') &&
    file !== 'kv_store.tsx'
  );
}

function isStore(node: ts.Node | undefined) {
  return node && ts.isStringLiteralLike(node) && /(?:^|\/)kv_store(?:\.tsx)?$/.test(node.text);
}

// The compiler binds local imports and distinguishes a shadowed parameter
// from the store. Never follow imports outside the source map.
function measure(inputs: Map<string, string>) {
  const sources = new Map([...inputs].filter(([file]) => isProductionCaller(file)));
  const options: ts.CompilerOptions = {
    noLib: true,
    module: ts.ModuleKind.ESNext,
    allowImportingTsExtensions: true,
    types: [],
    target: ts.ScriptTarget.Latest,
    jsx: ts.JsxEmit.Preserve,
  };
  const host = ts.createCompilerHost(options);
  // Only resolve relative constants between files already in the inventory.
  host.resolveModuleNames = (names, importer) =>
    names.map((name) => {
      if (!name.startsWith('.')) return;
      const file = relative(host.getCurrentDirectory(), importer).replaceAll('\\', '/');
      const resolvedFileName = posix.join(posix.dirname(file), name);
      return sources.has(resolvedFileName) ? { resolvedFileName } : undefined;
    });
  host.getSourceFile = (name) => {
    const source = sources.get(name);
    return source === undefined
      ? undefined
      : ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  };
  const program = ts.createProgram([...sources.keys()], options, host);
  if (program.getSourceFiles().length !== sources.size) {
    throw new Error('KV check could not load all candidate files');
  }
  const checker = program.getTypeChecker();
  const tables = createTableDetector(checker);
  const imports: string[] = [];
  const calls: string[] = [];
  const indirect: string[] = [];

  for (const file of program.getSourceFiles()) {
    const bindings = new Map<ts.Symbol, 'namespace' | 'method'>();
    let importsStore = false;
    function bind(name: ts.Identifier, kind: 'namespace' | 'method') {
      const symbol = checker.getSymbolAtLocation(name);
      if (!symbol) throw new Error('Missing import binding in ' + file.fileName);
      bindings.set(symbol, kind);
    }

    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) || !isStore(statement.moduleSpecifier)) continue;
      const clause = statement.importClause;
      if (clause?.isTypeOnly) continue;
      const named = clause?.namedBindings;
      if (named && ts.isNamedImports(named)) {
        const values = named.elements.filter((element) => !element.isTypeOnly);
        if (named.elements.length && !values.length && !clause?.name) continue;
        for (const element of values) bind(element.name, 'method');
      } else if (named) {
        bind(named.name, 'namespace');
      }
      if (clause?.name) bind(clause.name, 'namespace');
      importsStore = true;
    }

    function visit(node: ts.Node) {
      if (ts.isImportDeclaration(node)) return;
      tables.visit(node);
      if (
        (ts.isExportDeclaration(node) && !node.isTypeOnly && isStore(node.moduleSpecifier)) ||
        (ts.isCallExpression(node) &&
          (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
            (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
          isStore(node.arguments[0]))
      ) {
        importsStore = true;
        indirect.push(file.fileName + ' ' + node.getText(file));
      }
      if (ts.isIdentifier(node) && bindings.size) {
        const symbol = ts.isShorthandPropertyAssignment(node.parent)
          ? checker.getShorthandAssignmentValueSymbol(node.parent)
          : checker.getSymbolAtLocation(node);
        const kind = symbol && bindings.get(symbol);
        if (kind) {
          const parent = node.parent;
          const target =
            kind === 'namespace' &&
            (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
            parent.expression === node
              ? parent
              : node;
          if (ts.isCallExpression(target.parent) && target.parent.expression === target) {
            calls.push(file.fileName);
          } else {
            // Do not let a new alias or destructuring silently reduce the count.
            indirect.push(file.fileName + ' ' + parent.getText(file));
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    if (importsStore) imports.push(file.fileName);
  }
  return { imports, calls, indirect, tables: tables.result };
}

describe('direct KV access detector', () => {
  function probe(text: string) {
    return measure(new Map([['sample.ts', text]]));
  }

  it('counts actual calls, including renamed imports, optional access and multiple calls per line', () => {
    const result = probe(`
      import * as store from "../../kv_store.tsx";
      import { get as read } from './kv_store.tsx';
      await store.get(
        'one'
      );
      store['set']('two', 2); store.del?.('two'); read('one');
      function local(store) { store.get('unrelated'); }
      // store.get('old example')
      const label = "store.get('old example')";
    `);
    expect(result.imports).toEqual(['sample.ts']);
    expect(result.calls).toHaveLength(4);
    expect(result.indirect).toEqual([]);
  });

  it('allows zero dependencies and ignores unrelated calls, comments and type-only imports', () => {
    expect(
      probe(`
      import type * as Raw from './kv_store.tsx';
      import * as kv from './repositories/tasks-repository.ts';
      // import * as store from './kv_store.tsx';
      kv.get('id');
    `),
    ).toMatchObject({ imports: [], calls: [], indirect: [] });
  });

  it.each([
    "import * as kv from './kv_store.tsx'; const other = kv;",
    "import * as kv from './kv_store.tsx'; const { get } = kv;",
    "import * as kv from './kv_store.tsx'; const options = { kv };",
    "export * from './kv_store.tsx';",
    "const module = await import('./kv_store.tsx');",
    "import * as kv from './kv_store.tsx'; function usage({ store = kv }) {}",
  ])('flags indirect access in %s', (text) => {
    const result = probe(text);
    expect(result.imports).toEqual(['sample.ts']);
    expect(result.indirect).toHaveLength(1);
  });

  it('scans nested production code while excluding tests, the store and repositories', () => {
    expect(
      [
        'service.tsx',
        'nested/service.ts',
        'repositories/tasks.ts',
        'kv_store.tsx',
        'nested/__tests__/helper.ts',
        'nested/service.test.ts',
        'service.spec.tsx',
        'index.d.ts',
      ].filter(isProductionCaller),
    ).toEqual(['service.tsx', 'nested/service.ts']);
  });
});

describe('direct table detector', () => {
  const table = 'kv_store_91ed8379';

  it('reports line, operation and key family, including two calls on one line', () => {
    const source = [
      `// client.from('${table}').delete()`,
      `const example = "client.from('${table}')";`,
      `client.from('${table}').select('*').like('key', 'user_profile:%'); client['from']('${table}').delete().eq('key', 'entry:1');`,
      'const key = `chat:${id}:${time}`;',
      'client',
      `  .from('${table}')`,
      '  .insert({key: key, value: item}).select();',
      `client?.from?.('${table}').select().like('key', prefix + '%');`,
    ].join('\n');
    const result = measure(new Map([['nested/service.ts', source]]));
    expect(result.tables.sites).toEqual([
      { file: 'nested/service.ts', line: 3, operation: 'select', family: 'user_profile' },
      { file: 'nested/service.ts', line: 3, operation: 'delete', family: 'entry' },
      { file: 'nested/service.ts', line: 6, operation: 'insert', family: 'chat' },
      { file: 'nested/service.ts', line: 8, operation: 'select', family: '<dynamic>' },
    ]);
    expect(result.tables.review).toEqual([]);
    expect(result.calls).toEqual([]);
  });

  it('distinguishes the table from other literal tables, storage and collection helpers', () => {
    const result = measure(
      new Map([
        ['names.ts', "export const USERS = 'users';"],
        [
          'nested/service.ts',
          [
            "import {USERS as name} from '../names.ts';",
            "const other = 'contacts' as const;",
            "db.from(other); db.from(name); db.from('items');",
            'Array.from(items); Buffer.from(bytes); Uint8Array.from(bytes);',
            `db.storage.from(bucket); db.storage.from('${table}');`,
          ].join('\n'),
        ],
      ]),
    );
    expect(result.tables.sites).toEqual([]);
    expect(result.tables.review).toEqual([]);
  });

  it('allows line movement but cannot trade one query for a different file, operation or key family', () => {
    const input = `const key = 'chat:1'; db.from('${table}').upsert({key});`;
    const scan = (file: string, text: string) =>
      inventory(measure(new Map([[file, text]])).tables.sites);
    const original = scan('a.ts', input);
    expect(original).toEqual({ 'a.ts upsert chat': 1 });
    expect(scan('a.ts', '\n' + input)).toEqual(original);
    expect(scan('b.ts', input)).not.toEqual(original);
    expect(scan('a.ts', input.replace('chat:', 'other:'))).not.toEqual(original);
    expect(scan('a.ts', input.replace('upsert', 'insert'))).not.toEqual(original);
    expect(scan('a.ts', input + ` db.from('${table}').upsert({key});`)).toEqual({
      'a.ts upsert chat': 2,
    });
  });

  it.each([
    'db.from(getTable());',
    "db.from('kv_' + suffix);",
    "const t = 'kv_store_91ed8379'; db.from(t);",
    'const query = db.from;',
    "const query = db['from'].bind(db);",
    'const {from: query} = db;',
    'function query(t) { db.from(t); }',
    "db[method]('kv_store_91ed8379');",
    "const t = 'users'; function read(t) { db.from(t); }",
    "let target = 'users'; db.from(target);",
    'const a = b; const b = a; db.from(a);',
  ])('requires review of computed names and indirect calls in %s', (code) => {
    const { tables } = measure(new Map([['service.ts', code]]));
    expect(tables.sites).toEqual([]);
    expect(tables.review).toEqual([expect.objectContaining({ file: 'service.ts', line: 1 })]);
  });

  it('excludes tests, repositories and the store, and reports separate owners without changing wrapper totals', () => {
    const code = `import * as kv from './kv_store.tsx';kv.get('k');db.from('${table}').select();`;
    const files = [
      'repositories/r.ts',
      'kv_store.tsx',
      'helper.test.ts',
      'nested/__tests__/a.ts',
      'locked/service.ts',
      'esign-recovery-bin.ts',
      'nested/main.ts',
    ];
    const result = measure(new Map(files.map((file) => [file, code])));
    expect(result.tables.sites.map((s) => s.file)).toEqual(['nested/main.ts']);
    expect(result.tables.excluded.map((s) => s.file).sort()).toEqual([
      'esign-recovery-bin.ts',
      'locked/service.ts',
    ]);
    expect(result.calls.sort()).toEqual([
      'esign-recovery-bin.ts',
      'locked/service.ts',
      'nested/main.ts',
    ]);
  });
});

describe('direct KV access outside repositories', () => {
  const files = readdirSync(server, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter(isProductionCaller)
    .sort();
  const sources = new Map(files.map((file) => [file, readFileSync(join(server, file), 'utf8')]));
  const result = measure(sources);

  it('leaves no computed or indirect table access unreviewed', () => {
    expect(result.tables.review).toEqual([]);
  });

  it('tracks each direct table operation by file and key family', () => {
    const { sites } = result.tables;
    const counts = inventory(sites);
    if (process.env.KV_ACCESS_REPORT === '1') {
      const totals = (names: string[]) => {
        const counts = { total: names.length, inScope: 0, recovery: 0, standalone: 0 };
        for (const name of names) counts[owner(name)]++;
        return counts;
      };
      process.stdout.write(
        JSON.stringify({
          imports: totals(result.imports),
          calls: totals(result.calls),
          tables: result.tables,
          counts,
        }) + '\n',
      );
    }
    const expected = JSON.parse(readFileSync(join(baselines, 'kv-table-access.json'), 'utf8'));
    expect(counts, JSON.stringify(sites, null, 2)).toEqual(expected);
  });

  it('visits the actual server tree even once the last direct access is gone', () => {
    expect(files).toContain('index.tsx');
    expect(files).toContain('mount-modules.ts');
  });

  it('does not introduce new ways of passing the raw store around', () => {
    expect(result.indirect).toEqual([]);
  });

  it.each([
    ['kv-direct-access-baseline', 'direct calls', result.calls],
    ['kv-store-importers-baseline', 'importing modules', result.imports],
  ] as const)('holds %s', (name, unit, sites) => {
    const raw = readFileSync(join(baselines, name), 'utf8').trim();
    expect(raw).toMatch(/^\d+$/);
    const limit = Number(raw);
    if (sites.length > limit) {
      const byFile = new Map<string, number>();
      for (const site of sites) byFile.set(site, (byFile.get(site) ?? 0) + 1);
      const counts = [...byFile].sort((a, b) => b[1] - a[1]).map(([file, n]) => n + ' ' + file);
      expect.fail(
        `Found ${sites.length} ${unit} (limit ${limit}). Move access into repositories/.\n` +
          counts.join('\n'),
      );
    }
    if (sites.length < limit) {
      announceRatchetSlack('kv-access', sites.length, limit, 'quality/baselines/' + name, unit);
    }
  });
});
