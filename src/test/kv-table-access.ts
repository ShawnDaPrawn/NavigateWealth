/** Static evidence only. Never evaluate application code or log key values. */
import ts from 'typescript';

const tableName = 'kv_store_91ed8379';
type Location = { file: string; line: number };
type Site = Location & { operation: string; family: string };
type Review = Location & { reason: string };

export function owner(file: string) {
  if (file.startsWith('locked/')) return 'standalone';
  if (file === 'esign-recovery-bin.ts') return 'recovery';
  return 'inScope';
}

export function inventory(sites: Site[]) {
  const counts: Record<string, number> = {};
  for (const { file, operation, family } of sites) {
    const key = [file, operation, family].join(' ');
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function location(node: ts.Node): Location {
  const file = node.getSourceFile();
  return {
    file: file.fileName,
    line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1,
  };
}

// Only follow immutable, statically bound names. A type assertion about a
// runtime string is not proof of its value.
function initializer(expr: ts.Expression | undefined, checker: ts.TypeChecker) {
  const seen = new Set<ts.Symbol>();
  while (expr) {
    if (
      ts.isAsExpression(expr) ||
      ts.isParenthesizedExpression(expr) ||
      ts.isSatisfiesExpression(expr) ||
      ts.isNonNullExpression(expr)
    ) {
      expr = expr.expression;
      continue;
    }
    if (!ts.isIdentifier(expr)) return expr;
    let symbol = ts.isShorthandPropertyAssignment(expr.parent)
      ? checker.getShorthandAssignmentValueSymbol(expr.parent)
      : checker.getSymbolAtLocation(expr);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    if (!symbol || seen.has(symbol)) return;
    seen.add(symbol);
    const decl = symbol.valueDeclaration;
    if (
      !decl ||
      !ts.isVariableDeclaration(decl) ||
      !(ts.getCombinedNodeFlags(decl) & ts.NodeFlags.Const)
    ) {
      return;
    }
    expr = decl.initializer;
  }
}

function keyFamily(expr: ts.Expression | undefined, checker: ts.TypeChecker) {
  const value = initializer(expr, checker);
  if (!value) return;
  const prefix = ts.isTemplateExpression(value)
    ? value.head.text
    : ts.isStringLiteralLike(value)
      ? value.text
      : '';
  return /^([\w-]+):/.exec(prefix)?.[1];
}

function describeQuery(call: ts.CallExpression, checker: ts.TypeChecker) {
  let operation: string | undefined;
  let family: string | undefined;
  // A returning insert/update can also end in select(). Keep the first verb.
  while (
    ts.isPropertyAccessExpression(call.parent) &&
    ts.isCallExpression(call.parent.parent) &&
    call.parent.parent.expression === call.parent
  ) {
    const method = call.parent.name.text;
    call = call.parent.parent;
    const [first, second] = call.arguments;
    if (['select', 'insert', 'upsert', 'update', 'delete'].includes(method)) operation ??= method;
    if (first && ts.isStringLiteralLike(first) && first.text === 'key') {
      family ??= keyFamily(second, checker);
    }
    if (
      first &&
      ts.isObjectLiteralExpression(first) &&
      (method === 'insert' || method === 'upsert')
    ) {
      for (const prop of first.properties) {
        if (ts.isShorthandPropertyAssignment(prop) && prop.name.text === 'key') {
          family ??= keyFamily(prop.name, checker);
        }
        if (
          ts.isPropertyAssignment(prop) &&
          (ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name)) &&
          prop.name.text === 'key'
        ) {
          family ??= keyFamily(prop.initializer, checker);
        }
      }
    }
  }
  return { operation: operation ?? '<unknown>', family: family ?? '<dynamic>' };
}

function isFrom(
  member: ts.Node,
): member is ts.PropertyAccessExpression | ts.ElementAccessExpression {
  return (
    (ts.isPropertyAccessExpression(member) && member.name.text === 'from') ||
    (ts.isElementAccessExpression(member) &&
      ts.isStringLiteralLike(member.argumentExpression) &&
      member.argumentExpression.text === 'from')
  );
}

function unrelated(receiver: ts.Expression) {
  return (
    (ts.isIdentifier(receiver) &&
      /^(?:Array|Buffer|(?:Int|Uint|Float)\d+Array)$/.test(receiver.text)) ||
    (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'storage')
  );
}

export function createTableDetector(checker: ts.TypeChecker) {
  const sites: Site[] = [];
  const review: Review[] = [];
  const excluded: (Site | Review)[] = [];
  function record(item: Site | Review) {
    if (owner(item.file) !== 'inScope') excluded.push(item);
    else if ('reason' in item) review.push(item);
    else sites.push(item);
  }

  function visit(node: ts.Node) {
    if (ts.isCallExpression(node)) {
      const [table] = node.arguments;
      if (isFrom(node.expression)) {
        const member = node.expression;
        if (unrelated(member.expression)) return;
        const pos = location(
          ts.isPropertyAccessExpression(member) ? member.name : member.argumentExpression,
        );
        if (table && ts.isStringLiteralLike(table)) {
          if (table.text === tableName) record({ ...pos, ...describeQuery(node, checker) });
          return;
        }
        const value = initializer(table, checker);
        if (!value || !ts.isStringLiteralLike(value) || value.text === tableName) {
          record({ ...pos, reason: 'computed or aliased table' });
        }
      } else if (table && ts.isStringLiteralLike(table) && table.text === tableName) {
        record({ ...location(node), reason: 'indirect table access' });
      }
    }

    // An extracted method can be called in another file. Do not treat that
    // dependency as zero just because we cannot see the eventual table here.
    if (
      isFrom(node) &&
      !unrelated(node.expression) &&
      (ts.isVariableDeclaration(node.parent) ||
        (ts.isPropertyAccessExpression(node.parent) &&
          ['bind', 'call', 'apply'].includes(node.parent.name.text)))
    ) {
      record({ ...location(node), reason: 'aliased from method' });
    }
    if (
      ts.isBindingElement(node) &&
      ts.isObjectBindingPattern(node.parent) &&
      (node.propertyName ?? node.name).getText() === 'from'
    ) {
      record({ ...location(node), reason: 'destructured from method' });
    }
  }
  return { visit, result: { sites, review, excluded } };
}
