/**
 * Count actual calls to the raw store, including aliased imports. Track modules
 * separately because passing the store to another function adds a dependency
 * without a single direct call.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { announceRatchetSlack } from '../../../../test/ratchet-notice';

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
// from the store. Never resolve Deno imports or load libraries in this test.
function measure(sources: Map<string, string>) {
  const options: ts.CompilerOptions = {
    noLib: true,
    noResolve: true,
    types: [],
    target: ts.ScriptTarget.Latest,
    jsx: ts.JsxEmit.Preserve,
  };
  const host = ts.createCompilerHost(options);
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
  return { imports, calls, indirect };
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
    ).toEqual({ imports: [], calls: [], indirect: [] });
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

describe('direct KV access outside repositories', () => {
  const files = readdirSync(server, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter(isProductionCaller);
  const sources = new Map<string, string>();
  for (const file of files) {
    const text = readFileSync(join(server, file), 'utf8');
    if (text.includes('kv_store')) sources.set(file, text);
  }
  const result = measure(sources);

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
