/**
 * One cache name, one content.
 *
 * Two queries with the same key share what either of them fetched. If one keeps
 * a list under it and the other an object around the list, each reads the
 * other's answer wrongly: the Fund library crashed after a client's policies had
 * been opened, and a policy said that its funds are not in the library after the
 * Fund library had been (2027-01-01). So every query of the app is read here, and
 * those with one name have to fetch the same thing. A screen that needs it in
 * another form uses `select`; one that fetches something else gets its own key.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { lineOf, parse, visit } from '@/test/screen-source';

const repoRoot = resolve(__dirname, '../../..');

/** Names that two functions fill with the same thing, each written in its own way. */
const THE_SAME_THING: Record<string, string> = {
  'esignKeys.clientEnvelopes(_)': 'both keep the list of envelopes out of the answer',
};

interface Query {
  name: string;
  fetches: string;
  at: string;
}

const flat = (node: ts.Node) => node.getText().replace(/\s+/g, ' ');

/** `a.b(x, y)` is one name whatever is asked for: `a.b(_, _)`. A name kept in a constant is looked up. */
function nameOf(key: ts.Expression, file: string): string {
  if (ts.isIdentifier(key)) {
    let value: ts.Expression | undefined;
    visit(key.getSourceFile(), (node) => {
      if (ts.isVariableDeclaration(node) && node.name.getText() === key.text && node.initializer) {
        value ??= node.initializer;
      }
    });
    return value && !ts.isIdentifier(value) ? nameOf(value, file) : `${file} ${key.text}`;
  }
  if (!ts.isCallExpression(key)) return flat(key);
  return `${flat(key.expression)}(${key.arguments.map(() => '_').join(', ')})`;
}

/** The call whose answer is kept as it is, or else the function as it is written. */
function fetchedBy(fetcher: ts.Expression): string {
  let body: ts.Node = fetcher;
  if (ts.isArrowFunction(fetcher) && !ts.isBlock(fetcher.body)) body = fetcher.body;
  while (ts.isParenthesizedExpression(body) || ts.isAwaitExpression(body)) body = body.expression;
  return body !== fetcher && ts.isCallExpression(body) ? flat(body.expression) : flat(fetcher);
}

function queriesOf(source: string, file: string): Query[] {
  const found: Query[] = [];
  visit(parse(source), (node) => {
    if (!ts.isObjectLiteralExpression(node)) return;
    const valueOf = (name: string): ts.Expression | undefined => {
      const part = node.properties.find((property) => property.name?.getText() === name);
      if (!part) return undefined;
      if (ts.isPropertyAssignment(part)) return part.initializer;
      return ts.isShorthandPropertyAssignment(part) ? part.name : undefined;
    };
    const key = valueOf('queryKey');
    const fetcher = valueOf('queryFn');
    if (!key || !fetcher) return;
    found.push({
      name: nameOf(key, file),
      fetches: fetchedBy(fetcher),
      at: `${file}:${lineOf(node)}`,
    });
  });
  return found;
}

/** The names under which two different things are kept, with the places that do. */
function mixed(queries: Query[]): string[] {
  const byName = new Map<string, Query[]>();
  for (const query of queries) {
    byName.set(query.name, [...(byName.get(query.name) ?? []), query]);
  }
  return [...byName]
    .filter(([name]) => !(name in THE_SAME_THING))
    .filter(([, those]) => new Set(those.map(({ fetches }) => fetches)).size > 1)
    .map(([name, those]) => `${name}: ${those.map(({ at }) => at).join(', ')}`);
}

const sources = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', 'src'],
  { cwd: repoRoot, encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => /\.tsx?$/.test(file) && !/\/__tests__\/|\.test\.tsx?$/.test(file))
  .filter((file) => !file.startsWith('src/supabase/'));

const queries = sources.flatMap((file) => {
  const source = readFileSync(resolve(repoRoot, file), 'utf8');
  return source.includes('queryFn') ? queriesOf(source, file) : [];
});

describe('a name in the cache', () => {
  it('is read rightly', () => {
    const read = (...bodies: string[]) =>
      mixed(bodies.flatMap((body, index) => queriesOf(body, `${index}.ts`)));
    const list = 'useQuery({ queryKey: keys.funds(), queryFn: () => api.list() });';
    // The same call, whatever it is asked for, and whatever a screen makes of the answer.
    expect(
      read(list, 'useQuery({ queryKey: keys.funds(), queryFn: async () => (await api.list(1)) });'),
    ).toEqual([]);
    expect(
      read(list, 'useQuery({ queryKey: keys.funds(), queryFn: () => api.list(), select: first });'),
    ).toEqual([]);
    expect(read(list, 'useQuery({ queryKey: keys.other(), queryFn: () => api.other() });')).toEqual(
      [],
    );
    // Another call, a part of the answer, and a name that is kept in a constant.
    expect(read(list, 'useQuery({ queryKey: keys.funds(), queryFn: wholeLibrary });')).toHaveLength(
      1,
    );
    expect(
      read(
        list,
        'useQuery({ queryKey: keys.funds(), queryFn: async () => (await api.list()).funds });',
      ),
    ).toHaveLength(1);
    expect(
      read(list, 'const key = keys.funds(); useQuery({ queryKey: key, queryFn: wholeLibrary });'),
    ).toHaveLength(1);
    // Two files may each call their own constant `key`.
    expect(
      read('f(key, { queryKey: key, queryFn: a })', 'f(key, { queryKey: key, queryFn: b })'),
    ).toEqual([]);
  });

  it('is filled with one thing, wherever that is done', () => {
    expect(queries.length).toBeGreaterThan(200);
    expect(mixed(queries)).toEqual([]);
  });

  it('is on the list of the same things only while two functions fill it', () => {
    for (const name of Object.keys(THE_SAME_THING)) {
      const those = queries.filter((query) => query.name === name);
      expect(new Set(those.map(({ fetches }) => fetches)).size, name).toBeGreaterThan(1);
    }
  });
});
