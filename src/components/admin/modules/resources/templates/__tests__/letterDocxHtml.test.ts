// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { htmlToParagraphs } from '../letterDocxHtml';

afterEach(() => {
  vi.restoreAllMocks();
});

it('reads a letter in a document of its own, not in the page', () => {
  // In the page's own document an <img onerror> runs, drawn or not.
  const inPage = vi.spyOn(Element.prototype, 'innerHTML', 'set');
  const html =
    '<h2>Terms</h2><p>Dear <b>Ann</b><br>Thanks</p><ol><li>One</li><li>Two</li></ol>Loose<img src="x" onerror="go()">';
  expect(htmlToParagraphs(html, 11)).toHaveLength(5);
  expect(inPage).not.toHaveBeenCalled();
});
