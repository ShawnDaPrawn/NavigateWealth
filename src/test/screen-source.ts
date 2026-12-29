/**
 * Reading the screens' own source: which elements are written there, and with
 * which attributes. For the tests that hold every screen to one rule.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

const repoRoot = resolve(__dirname, '../..');

/** Every screen and part of one. The kit's own parts are left to the screen that uses them. */
export const screens = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', 'src'],
  { cwd: repoRoot, encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => file.endsWith('.tsx') && !/\/__tests__\/|\.test\.tsx$/.test(file))
  .filter((file) => !file.startsWith('src/components/ui/'));

/** What `find` finds in every screen, as `file:line what`. */
export const everywhere = (find: (source: string) => string[]) =>
  screens.flatMap((file) =>
    find(readFileSync(join(repoRoot, file), 'utf8')).map((part) => `${file}:${part}`),
  );

export type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;
export type Attributes = Map<string, string>;

export function tagOf(node: ts.Node): Tag | undefined {
  if (ts.isJsxElement(node)) return node.openingElement;
  return ts.isJsxSelfClosingElement(node) ? node : undefined;
}

export const tagName = (node: ts.Node) => tagOf(node)?.tagName.getText() ?? '';

/** The attributes as they are written, quotes and braces included. `...` stands for a spread. */
export function attributesOf(tag: Tag): Attributes {
  return new Map(
    tag.attributes.properties.map((attribute) =>
      ts.isJsxSpreadAttribute(attribute)
        ? ['...', attribute.expression.getText()]
        : [attribute.name.getText(), attribute.initializer?.getText() ?? ''],
    ),
  );
}

export const says = (attributes: Attributes, name: string, pattern: RegExp) =>
  pattern.test(attributes.get(name) ?? '');

export function visit(node: ts.Node, look: (node: ts.Node) => void) {
  look(node);
  ts.forEachChild(node, (child) => visit(child, look));
}

export const parse = (source: string) =>
  ts.createSourceFile('screen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

export const lineOf = (node: ts.Node) =>
  node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;
