/**
 * The website fills the screen on tablets, laptops and monitors.
 *
 * Until 2026-12-27 every section sat in a column 1,320px wide, which left empty
 * bands down both sides of anything larger than a small laptop. The header, the
 * sections and the footer now share one side margin (--nw-gutter) and one limit
 * (--nw-page), set in navigator.css. These checks read the stylesheets, because
 * jsdom does no layout: a page that brings its own narrow column back looks
 * right in every other test.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const STYLES = join(__dirname, '..', 'styles');

/** Every rule of a stylesheet, media queries opened up, as selector and body. */
function rules(file: string): Array<{ selector: string; body: string }> {
  const css = readFileSync(join(STYLES, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim().replace(/\s+/g, ' '),
    body,
  }));
}

/**
 * The parts that stay narrower on purpose. A section or a page container never
 * belongs in this list.
 */
const NARROW_ON_PURPOSE = new Set([
  // Vasco's chat and the note under it: a conversation reads badly when wide.
  '.nw-site.nwav .nwav-chat',
  '.nw-site.nwav .nwav-after',
  // The signing screen's two bars line up with the document being signed.
  '.nw-site .nwes-bar-in',
  '.nw-site .nwes-actions-in',
  // The window that shows a legal document's PDF.
  '.nwld-pdf-panel',
  // Two contact cards under a centred heading.
  '.nw-site .nwpr2-contact-grid',
]);

describe('the full-width layout', () => {
  it('gives the header, the sections and the footer one width and one side margin', () => {
    const chrome = rules('navigator.css');
    for (const selector of ['.nw-site .nw-wrap', '.nw-site .nwh-wrap', '.nw-site .nwf-inner']) {
      const body = chrome
        .filter((rule) => rule.selector === selector)
        .map((rule) => rule.body)
        .join('\n');
      expect(body, selector).toContain('max-width: calc(var(--nw-page) / var(--nw-scale))');
      expect(body, selector).toContain('var(--nw-gutter)');
    }
  });

  it('has no page or section in a fixed column of its own', () => {
    const narrow = readdirSync(STYLES)
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) =>
        rules(file)
          .filter(({ body }) => Number(/max-width:\s*(\d+)px/.exec(body)?.[1] ?? 0) >= 1000)
          .map(({ selector }) => selector),
      );
    expect(narrow.filter((selector) => !NARROW_ON_PURPOSE.has(selector))).toEqual([]);
    // An entry whose rule is gone leaves the list.
    expect([...NARROW_ON_PURPOSE].filter((selector) => !narrow.includes(selector))).toEqual([]);
  });

  it('keeps the Important Disclosure in one block, under the full footer', () => {
    // Filling the screen first set it in two columns, which broke the statement
    // off mid-sentence and carried it on at the top of the other half.
    const disclosure = rules('navigator.css').filter(({ selector }) =>
      /\.nwf-disc$/.test(selector),
    );
    expect(disclosure.length).toBeGreaterThan(0);
    for (const { body } of disclosure) {
      expect(body).not.toMatch(/(?:^|[;\s])(?:columns|column-count|column-width|max-width)\s*:/);
    }
  });
});
