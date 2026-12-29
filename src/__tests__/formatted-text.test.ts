/**
 * Text that comes as HTML: a message, an article, a template, a clause.
 *
 * Tailwind's reset takes the marks from every list, and the typography plugin
 * is not loaded, so its `prose` classes style nothing. Such text is shown in
 * `.formatted-text` (src/styles/globals.css) or in a style of its own that says
 * how a list looks.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import {
  attributesOf,
  everywhere,
  lineOf,
  parse,
  tagName,
  tagOf,
  visit,
} from '@/test/screen-source';

const PLUGIN_CLASS = /(^|[\s:])!?prose(-\S+)?(?=\s|$)/;

/** Styles that say how a list looks, each beside the page it is made for. */
const STYLES = [
  'formatted-text',
  'article-body',
  'preview-body',
  'markdown-preview',
  'legal-pdf-block',
  'LEGAL_DOCUMENT_CONTENT_CLASS',
  'nwf-text',
  'nwf-fine',
  'nwar-prose',
  'nwld-prose',
  'nwrc-rich',
  '[&_ul]:list-disc',
];

/** A whole email of its own, shown as it is sent. */
const EMAILS = /\/emailSignature\//;

function pluginClasses(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (node) => {
    if (!ts.isStringLiteralLike(node) && !ts.isTemplateHead(node) && !ts.isTemplateTail(node))
      return;
    // With a brace it is a stylesheet and no list of classes.
    if (!node.text.includes('{') && PLUGIN_CLASS.test(node.text))
      found.push(`${lineOf(node)} ${node.text.trim()}`);
  });
  return found;
}

function unstyled(source: string): string[] {
  const found: string[] = [];
  visit(parse(source), (node) => {
    const tag = tagOf(node);
    if (!tag || tagName(node) === 'style') return;
    const attributes = attributesOf(tag);
    if (!attributes.has('dangerouslySetInnerHTML')) return;
    const className = attributes.get('className') ?? '';
    if (!STYLES.some((style) => className.includes(style)))
      found.push(`${lineOf(node)} ${className}`);
  });
  return found;
}

describe('text that comes as HTML', () => {
  it('finds both faults', () => {
    expect(pluginClasses('<p className="prose prose-sm">a</p>')).toHaveLength(1);
    expect(pluginClasses("cn('text-sm', 'max-w-none md:prose-lg')")).toHaveLength(1);
    expect(pluginClasses('<p className="nwar-prose">prose</p>')).toEqual([]);
    expect(unstyled('<div className="text-sm" dangerouslySetInnerHTML={{ __html: a }} />')).toEqual(
      ['1 "text-sm"'],
    );
    expect(
      unstyled('<div className="formatted-text" dangerouslySetInnerHTML={{ __html: a }} />'),
    ).toEqual([]);
  });

  it('is given no class of a plugin that is not loaded', () => {
    const root = resolve(__dirname, '../..');
    const styles = readFileSync(join(root, 'src/styles/globals.css'), 'utf8');
    expect(styles).not.toMatch(/@plugin[^;]*typography/);
    expect(everywhere(pluginClasses)).toEqual([]);
  }, 60_000);

  it('is shown in a style that says how a list looks', () => {
    expect(everywhere(unstyled).filter((place) => !EMAILS.test(place))).toEqual([]);
  }, 60_000);
});
