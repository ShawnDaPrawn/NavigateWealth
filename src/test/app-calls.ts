/**
 * Every address of our own server that the app calls, read from its source.
 *
 * An address is put together from constants, template strings and small helper
 * functions, often in another file, so the source is read with the TypeScript
 * compiler, which knows what each name stands for. A part that is only known
 * while the app runs becomes `{}`: `/clients/{}/notes`.
 *
 * A function that is handed the address (or a part of it) by its caller is read
 * at each place that calls it, up to three functions out. Where the function
 * that answers, or the start of the address, still cannot be told, the call is
 * left out: this list only names what it is sure of.
 */
import { posix } from 'node:path';
import ts from 'typescript';

export interface AppCall {
  method: string;
  /** The Edge Function that is called. */
  server: string;
  /** The address inside that function, without what follows a `?`. */
  path: string;
  /** One of the places that call it: file and line. */
  where: string;
}

const MAIN_SERVER = 'make-server-91ed8379';
const UNKNOWN = '{}';
const CLIENT = 'src/utils/api/client.ts';
const VERBS = new Map(['get', 'post', 'put', 'patch', 'delete'].map((v) => [v, v.toUpperCase()]));
/** An expression that can be more texts than this is not worth following. */
const MOST = 24;

/** What a parameter stands for at one call: the expression, and what its own names stand for. */
type Names = Map<ts.Symbol, Given>;
interface Given {
  value: ts.Expression;
  names: Names;
}

const different = (texts: string[]) => [...new Set(texts)].slice(0, MOST);
const joined = (before: string[], after: string[]) =>
  different(before.flatMap((start) => after.map((end) => start + end)));

function plain(node: ts.Expression): ts.Expression {
  const wrapped =
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isSatisfiesExpression(node);
  return wrapped ? plain(node.expression) : node;
}

/** The program made of these files alone; packages and the standard library are not read. */
function readProgram(sources: ReadonlyMap<string, string>) {
  const options: ts.CompilerOptions = {
    noLib: true,
    types: [],
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    noEmit: true,
  };
  const fileOf = (name: string, from: string) => {
    if (!name.startsWith('@/') && !name.startsWith('.')) return undefined;
    const path = name.startsWith('@/')
      ? posix.join('src', name.slice(2))
      : posix.join(posix.dirname(from), name);
    const names = [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`];
    return names.find((file) => sources.has(file));
  };
  const host: ts.CompilerHost = {
    getSourceFile: (name, target) => {
      const text = sources.get(name);
      return text === undefined ? undefined : ts.createSourceFile(name, text, target, true);
    },
    fileExists: (name) => sources.has(name),
    readFile: (name) => sources.get(name),
    getDefaultLibFileName: () => 'lib.d.ts',
    getCurrentDirectory: () => '',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    writeFile: () => undefined,
    resolveModuleNameLiterals: (literals, from) =>
      literals.map(({ text }) => {
        const file = fileOf(text, from);
        const extension = file?.endsWith('x') ? ts.Extension.Tsx : ts.Extension.Ts;
        return { resolvedModule: file ? { resolvedFileName: file, extension } : undefined };
      }),
  };
  return ts.createProgram([...sources.keys()], options, host);
}

export function appCalls(sources: ReadonlyMap<string, string>): AppCall[] {
  const program = readProgram(sources);
  const checker = program.getTypeChecker();

  const symbolOf = (node: ts.Node) => {
    // `{ method }` names two things: the field, and the value that goes into it.
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node);
    return symbol && symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  };
  const declarationOf = (node: ts.Node) => {
    const symbol = symbolOf(node);
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  };

  /** The function that a call runs, when it stands in these files. */
  function calledFunction(call: ts.CallExpression): ts.FunctionLikeDeclaration | undefined {
    const { expression } = call;
    let found: ts.Node | undefined = declarationOf(
      ts.isPropertyAccessExpression(expression) ? expression.name : expression,
    );
    if (found && (ts.isVariableDeclaration(found) || ts.isPropertyAssignment(found))) {
      found = found.initializer && plain(found.initializer);
    }
    // useCallback((path) => …, [])
    if (found && ts.isCallExpression(found)) found = found.arguments[0];
    return found && ts.isFunctionLike(found) && 'body' in found
      ? (found as ts.FunctionLikeDeclaration)
      : undefined;
  }

  /** What the parameters of `target` stand for in this call. */
  function given(target: ts.FunctionLikeDeclaration, call: ts.CallExpression, names: Names): Names {
    const result: Names = new Map();
    const set = (name: ts.Node, value: ts.Expression | undefined, from: Names) => {
      const symbol = checker.getSymbolAtLocation(name);
      if (symbol && value) result.set(symbol, { value, names: from });
    };
    target.parameters.forEach((parameter, index) => {
      const value = call.arguments[index];
      if (!ts.isObjectBindingPattern(parameter.name)) {
        set(parameter.name, value ?? parameter.initializer, value ? names : result);
        return;
      }
      const handed = value && plain(value);
      if (!handed || !ts.isObjectLiteralExpression(handed)) return;
      for (const element of parameter.name.elements) {
        const field = property(handed, (element.propertyName ?? element.name).getText());
        set(element.name, field ?? element.initializer, field ? names : result);
      }
    });
    return result;
  }

  function property(object: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
    const found = object.properties.find((entry) => entry.name?.getText() === name);
    if (found && ts.isPropertyAssignment(found)) return found.initializer;
    return found && ts.isShorthandPropertyAssignment(found) ? found.name : undefined;
  }

  /** Every text that this expression can be; `{}` for what only the running app knows. */
  function texts(node: ts.Expression, names: Names, depth = 0): string[] {
    const next = (part: ts.Expression) => texts(part, names, depth + 1);
    if (depth > 16) return [UNKNOWN];
    const value = plain(node);
    if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) return [value.text];
    if (ts.isTemplateExpression(value)) {
      return value.templateSpans.reduce(
        (start, span) => joined(joined(start, next(span.expression)), [span.literal.text]),
        [value.head.text],
      );
    }
    if (ts.isConditionalExpression(value)) {
      return different([...next(value.whenTrue), ...next(value.whenFalse)]);
    }
    if (ts.isBinaryExpression(value)) return textsOfPair(value, next);
    if (ts.isCallExpression(value)) return textsOfCall(value, names, depth);
    if (ts.isElementAccessExpression(value)) {
      const table = declarationOf(value.expression);
      const object =
        table && ts.isVariableDeclaration(table) && table.initializer && plain(table.initializer);
      if (!object || !ts.isObjectLiteralExpression(object)) return [UNKNOWN];
      return different(
        object.properties.flatMap((entry) =>
          ts.isPropertyAssignment(entry) ? next(entry.initializer) : [UNKNOWN],
        ),
      );
    }
    if (ts.isIdentifier(value) || ts.isPropertyAccessExpression(value)) {
      return textsOfName(value, names, depth);
    }
    return [UNKNOWN];
  }

  function textsOfPair(pair: ts.BinaryExpression, next: (part: ts.Expression) => string[]) {
    switch (pair.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken:
        // A sum of two numbers, such as `page + 1`, is one number.
        return checker.getTypeAtLocation(pair).flags & ts.TypeFlags.NumberLike
          ? [UNKNOWN]
          : joined(next(pair.left), next(pair.right));
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken:
        // `id ?? ''` is an id that is always there when the call is made.
        return different([...next(pair.left), ...next(pair.right).filter(Boolean)]);
      case ts.SyntaxKind.AmpersandAmpersandToken:
        return different(['', ...next(pair.right)]);
      default:
        return [UNKNOWN];
    }
  }

  function textsOfCall(call: ts.CallExpression, names: Names, depth: number): string[] {
    const name = call.expression.getText();
    if (/^(encodeURIComponent|encodeURI|String)$/.test(name) && call.arguments[0]) {
      const inside = texts(call.arguments[0], names, depth + 1);
      return inside.every((text) => /^[\w-]+$/.test(text)) ? inside : [UNKNOWN];
    }
    const target = calledFunction(call);
    if (!target?.body) return [UNKNOWN];
    const inner = given(target, call, names);
    if (!ts.isBlock(target.body)) return texts(target.body, inner, depth + 1);
    const returned: ts.Expression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isReturnStatement(node) && node.expression) returned.push(node.expression);
      else if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    visit(target.body);
    if (returned.length === 0 || returned.length > 6) return [UNKNOWN];
    return different(returned.flatMap((node) => texts(node, inner, depth + 1)));
  }

  function textsOfName(
    name: ts.Identifier | ts.PropertyAccessExpression,
    names: Names,
    depth: number,
  ): string[] {
    const symbol = symbolOf(name);
    const known = symbol && names.get(symbol);
    if (known) return texts(known.value, known.names, depth + 1);
    const declared = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
    if (declared && ts.isVariableDeclaration(declared) && declared.initializer) {
      const first = texts(declared.initializer, names, depth + 1);
      const fixed = ts.getCombinedNodeFlags(declared) & ts.NodeFlags.Const;
      return fixed ? first : different([...first, ...laterTexts(symbol, declared, names, depth)]);
    }
    if (
      declared &&
      (ts.isPropertyAssignment(declared) || ts.isEnumMember(declared)) &&
      declared.initializer
    ) {
      return texts(declared.initializer, names, depth + 1);
    }
    // A parameter that may only be one of a few words: 'risk' | 'medical'.
    const type = checker.getTypeAtLocation(name);
    const parts = type.isUnion() ? type.types : [type];
    const words = parts.flatMap((part) => (part.isStringLiteral() ? [part.value] : []));
    return words.length === parts.length && words.length <= MOST ? words : [UNKNOWN];
  }

  /** What a variable made with `let` is given after its first value. */
  function laterTexts(
    symbol: ts.Symbol | undefined,
    declared: ts.VariableDeclaration,
    names: Names,
    depth: number,
  ): string[] {
    const found: string[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isBinaryExpression(node) &&
        ts.isIdentifier(node.left) &&
        checker.getSymbolAtLocation(node.left) === symbol
      ) {
        if (node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          found.push(...texts(node.right, names, depth + 4));
        } else if (node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) {
          const added = texts(node.right, names, depth + 4);
          found.push(...joined(texts(declared.initializer!, names, depth + 4), added));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(declared.getSourceFile());
    return found;
  }

  /** `fetch` asks for GET unless the object beside the address says something else. */
  function methods(options: ts.Expression | undefined, names: Names, depth = 0): string[] {
    if (!options || depth > 8) return ['GET'];
    const value = plain(options);
    if (ts.isObjectLiteralExpression(value)) {
      const named = property(value, 'method');
      if (named) return texts(named, names);
      const spread = value.properties.filter(ts.isSpreadAssignment);
      return spread.length > 0
        ? different(spread.flatMap((entry) => methods(entry.expression, names, depth + 1)))
        : ['GET'];
    }
    const symbol = ts.isIdentifier(value) ? symbolOf(value) : undefined;
    const known = symbol && names.get(symbol);
    if (known) return methods(known.value, known.names, depth + 1);
    const declared = symbol?.valueDeclaration;
    return declared && ts.isVariableDeclaration(declared)
      ? methods(declared.initializer, names, depth + 1)
      : ['GET'];
  }

  const functionAround = (node: ts.Node): ts.FunctionLikeDeclaration | undefined => {
    for (let outer = node.parent; outer; outer = outer.parent) {
      if (ts.isFunctionLike(outer) && 'body' in outer) return outer as ts.FunctionLikeDeclaration;
    }
    return undefined;
  };

  /** Is a part of this expression handed in by whoever calls `around`? */
  function handedIn(node: ts.Node, around: ts.FunctionLikeDeclaration, seen = new Set<ts.Node>()) {
    let found = false;
    const visit = (part: ts.Node) => {
      if (found || seen.has(part)) return;
      seen.add(part);
      if (ts.isIdentifier(part)) {
        const declared = declarationOf(part);
        const parameter =
          declared && ts.isBindingElement(declared) ? declared.parent.parent : declared;
        if (parameter && ts.isParameter(parameter) && parameter.parent === around) found = true;
        else if (
          declared &&
          ts.isVariableDeclaration(declared) &&
          declared.initializer &&
          functionAround(declared) === around
        ) {
          visit(declared.initializer);
        }
      }
      ts.forEachChild(part, visit);
    };
    visit(node);
    return found;
  }

  // One walk over all files: the calls to the server, and who calls each function.
  const toServer: ts.CallExpression[] = [];
  const callers = new Map<ts.Node, ts.CallExpression[]>();
  const viaClient = (call: ts.CallExpression) => {
    const { expression } = call;
    if (!ts.isPropertyAccessExpression(expression) || !VERBS.has(expression.name.text))
      return false;
    const client = declarationOf(expression.expression);
    return client?.getSourceFile().fileName === CLIENT;
  };
  const visitCalls = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const direct = /^(window\.|globalThis\.)?fetch(Impl)?$/.test(node.expression.getText());
      if (node.arguments[0] && (direct || viaClient(node))) toServer.push(node);
      const target = calledFunction(node);
      if (target) callers.set(target, [...(callers.get(target) ?? []), node]);
    }
    ts.forEachChild(node, visitCalls);
  };
  for (const file of program.getSourceFiles()) {
    if (file.fileName !== CLIENT) visitCalls(file);
  }

  /** Each way that the function around `node` is called, when that decides about `parts`. */
  function ways(node: ts.Node, parts: ts.Node[], depth = 0): { names: Names; at: ts.Node }[] {
    const here = [{ names: new Map() as Names, at: node }];
    const around = functionAround(node);
    if (!around || depth > 2 || !parts.some((part) => handedIn(part, around))) return here;
    const found = (callers.get(around) ?? []).flatMap((call) =>
      ways(call, [...call.arguments], depth + 1).map(({ names, at }) => ({
        names: given(around, call, names),
        at,
      })),
    );
    return found.length > 0 ? found : here;
  }

  const result = new Map<string, AppCall>();
  for (const call of toServer) {
    const [address, options] = call.arguments;
    const client = viaClient(call);
    const parts = client || !options ? [address] : [address, options];
    for (const { names, at } of ways(call, parts)) {
      const asked = client
        ? [VERBS.get((call.expression as ts.PropertyAccessExpression).name.text)!]
        : methods(options, names);
      const file = at.getSourceFile();
      const line = file.getLineAndCharacterOfPosition(at.getStart()).line + 1;
      for (const text of texts(address, names)) {
        const target = client ? throughClient(text) : direct(text);
        if (!target || target.path === '/' || target.path.startsWith(`/${UNKNOWN}`)) continue;
        for (const method of asked) {
          if (method === UNKNOWN) continue;
          const key = `${method} ${target.server}${target.path}`;
          const where = `${file.fileName}:${line}`;
          if (!result.has(key)) result.set(key, { method, ...target, where });
        }
      }
    }
  }
  return [...result.values()];
}

const withoutQuery = (address: string) => address.split(/[?#]/)[0].replace(/(.)\/+$/, '$1');

/** The client sends one part of the addresses to a function of its own (see its `request`). */
function throughClient(text: string) {
  const path = withoutQuery(text.startsWith('/') ? text : `/${text}`);
  const manual = path.match(/^\/(operating-manual)(\/.*)$/);
  return manual ? { server: manual[1], path: manual[2] } : { server: MAIN_SERVER, path };
}

function direct(text: string) {
  const found = withoutQuery(text).match(/\/functions\/v1\/([\w-]+)(\/.*)?$/);
  return found ? { server: found[1], path: found[2] ?? '/' } : undefined;
}
