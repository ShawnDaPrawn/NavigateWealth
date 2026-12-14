import { posix, relative } from 'node:path';
import ts from 'typescript';
import { createTableDetector } from './kv-table-access';

export function isProductionCaller(file: string) {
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
export function measure(inputs: Map<string, string>) {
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
  const prefixReads: string[] = [];

  type Binding = 'namespace' | 'method' | 'getByPrefix';
  for (const file of program.getSourceFiles()) {
    const bindings = new Map<ts.Symbol, Binding>();
    let importsStore = false;
    function bind(name: ts.Identifier, kind: Binding) {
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
        for (const element of values) {
          const method = (element.propertyName ?? element.name).text;
          bind(element.name, method === 'getByPrefix' ? 'getByPrefix' : 'method');
        }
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
            const method = ts.isPropertyAccessExpression(target)
              ? target.name.text
              : ts.isElementAccessExpression(target) &&
                  ts.isStringLiteralLike(target.argumentExpression)
                ? target.argumentExpression.text
                : kind;
            if (method === 'getByPrefix') prefixReads.push(file.fileName);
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
  return { imports, calls, prefixReads, indirect, tables: tables.result };
}
