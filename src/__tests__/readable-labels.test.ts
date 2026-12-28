// @vitest-environment node
/**
 * A label on a solid colour must name the colour of its words.
 *
 * WHY THIS EXISTS. `Badge` writes in the brand's purple on a pale purple ground.
 * Five labels gave it a solid green ground and no text colour of their own, so
 * "Published" on a client's needs analysis was purple on green: hardly there.
 *
 * WHEN THIS FAILS, it names the file and the classes. Add `text-white` (or a
 * dark text on a light ground), or use a pale ground such as `bg-green-50`.
 */
import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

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
