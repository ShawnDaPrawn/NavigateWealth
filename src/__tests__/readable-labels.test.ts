// @vitest-environment node
/**
 * A label on a solid colour must name the colour of its words.
 *
 * WHY THIS EXISTS. `Badge` writes in the brand's purple on a pale purple ground.
 * Five labels gave it a solid green ground and no text colour of their own, so
 * "Published" on a client's needs analysis was purple on green: hardly there.
 *
 * And "Save" on a client's bank account was an outlined button painted violet
 * by hand. Under the pointer an outlined button takes its own dark text, so the
 * word was gone just where one is about to press.
 *
 * WHEN THIS FAILS, it names the file and the classes. Add `text-white` (or a
 * dark text on a light ground), or use a pale ground such as `bg-green-50`. For
 * a button, leave `variant` and the colours out: the plain one is filled.
 */
import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import {
  attributesOf,
  everywhere,
  lineOf,
  parse,
  says,
  tagName,
  tagOf,
  visit,
} from '../test/screen-source';

const repoRoot = resolve(__dirname, '../..');
const SOLID = /(?:^|\s)bg-(?!white|black)[a-z]+-(?:500|600|700|800|900|950)(?=\s|$)/;
const TEXT_COLOUR = /(?:^|\s)text-(?:white|black|[a-z-]*foreground|[a-z]+-\d{2,3})/;

/** The class lists written on a `<Badge>` that colour its ground and not its words. */
function unreadableLabels(source: string, fileName: string): string[] {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  const texts = (node: ts.Node): string[] =>
    ts.isStringLiteralLike(node)
      ? [node.text]
      : node.getChildren(file).flatMap((child) => texts(child));
  const visit = (node: ts.Node): void => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(file) === 'Badge'
    ) {
      for (const attribute of node.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || attribute.name.getText(file) !== 'className') continue;
        found.push(...texts(attribute).filter((t) => SOLID.test(t) && !TEXT_COLOUR.test(t)));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

it('recognises a label whose words cannot be read', () => {
  const label = (classes: string) => `const a = <Badge className=${classes}>Published</Badge>;`;
  expect(unreadableLabels(label('"bg-green-600 hover:bg-green-700"'), 'a.tsx')).toHaveLength(1);
  expect(unreadableLabels(label(`{on ? 'bg-red-700' : ''}`), 'a.tsx')).toEqual(['bg-red-700']);
  expect(unreadableLabels(label('"bg-green-600 text-white"'), 'a.tsx')).toEqual([]);
  expect(unreadableLabels(label('"bg-green-50 text-xs"'), 'a.tsx')).toEqual([]);
});

it('gives every label on a solid colour a text colour', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src/**/*.tsx'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file && !file.includes('__tests__'));
  expect(files.length).toBeGreaterThan(500);
  const unreadable = files.flatMap((file) => {
    const source = readFileSync(join(repoRoot, file), 'utf8');
    if (!source.includes('<Badge')) return [];
    return unreadableLabels(source, file).map((classes) => `${file}: ${classes}`);
  });
  expect(unreadable).toEqual([]);
});

/** Outlined and ghost buttons with white words that turn dark under the pointer. */
function losesItsWords(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (node) => {
    const tag = tagOf(node);
    if (!tag || tagName(node) !== 'Button') return;
    const attributes = attributesOf(tag);
    if (!says(attributes, 'variant', /^["'](outline|ghost|secondary)["']$/)) return;
    const isWhite = says(attributes, 'className', /(^|[\s'"`])text-white(?=[\s'"`/])/);
    if (isWhite && !says(attributes, 'className', /hover:text-/)) found.push(`${lineOf(node)}`);
  });
  return found;
}

it('keeps the words of a painted button under the pointer', () => {
  const button = (rest: string) => `const a = <Button ${rest}>Save</Button>;`;
  expect(losesItsWords(button('variant="outline" className="bg-black text-white"'))).toHaveLength(
    1,
  );
  expect(losesItsWords(button('variant="ghost" className="text-white hover:text-white"'))).toEqual(
    [],
  );
  expect(losesItsWords(button('className="bg-black text-white"'))).toEqual([]);
  expect(everywhere(losesItsWords)).toEqual([]);
}, 60_000);
