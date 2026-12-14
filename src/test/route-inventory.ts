import ts from 'typescript';

function literal(expr?: ts.Node) {
  if (!expr || !ts.isStringLiteralLike(expr)) throw new Error('Expected literal route metadata');
  return expr.text;
}

// Read only literal group fields, even when inspecting an older revision.
export function classifications(code: string) {
  const source = ts.createSourceFile('route-auth-classification.ts', code, ts.ScriptTarget.Latest);
  const groups = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(
      (item) => ts.isIdentifier(item.name) && item.name.text === 'ROUTE_AUTH_GROUPS',
    )?.initializer;
  if (!groups || !ts.isArrayLiteralExpression(groups)) throw new Error('Missing route groups');
  const result: Record<string, string> = {};
  for (const group of groups.elements) {
    if (!ts.isObjectLiteralExpression(group)) throw new Error('Expected literal route group');
    const fields = new Map<string, ts.Expression>();
    for (const field of group.properties) {
      if (
        !ts.isPropertyAssignment(field) ||
        !ts.isIdentifier(field.name) ||
        fields.has(field.name.text)
      ) {
        throw new Error('Expected distinct route fields');
      }
      fields.set(field.name.text, field.initializer);
    }
    const routes = fields.get('routes');
    if (!routes || !ts.isArrayLiteralExpression(routes)) throw new Error('Missing route list');
    const label = literal(fields.get('classification')) + '/' + literal(fields.get('kind'));
    for (const element of routes.elements) {
      const route = literal(element);
      if (Object.hasOwn(result, route)) throw new Error('Repeated route ' + route);
      result[route] = label;
    }
  }
  return result;
}
