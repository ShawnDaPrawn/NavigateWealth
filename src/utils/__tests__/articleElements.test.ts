// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { articleElements } from '../articleElements';

const LONG = 'A first paragraph that is long enough to carry the drop cap at its start.';

describe('articleElements', () => {
  it('dresses the first full paragraph, the boxes and the quotes', () => {
    const html = (look: 'article' | 'preview') =>
      articleElements(
        `<p>Short.</p><p>${LONG}</p><p>${LONG}</p>` +
          '<p>Key Takeaway: <strong>save</strong> early.</p><p>Risk Warning: values can fall.</p>' +
          '<blockquote><p>Said</p></blockquote>',
        look,
      ).innerHTML;
    expect(html('article')).toBe(
      `<p>Short.</p><p class="article-drop-cap">${LONG}</p><p>${LONG}</p>` +
        '<div class="article-callout article-callout-takeaway">Key Takeaway: <strong>save</strong> early.</div>' +
        '<div class="article-callout article-callout-warning">Risk Warning: values can fall.</div>' +
        '<blockquote class="article-pull-quote"><p>Said</p></blockquote>',
    );
    // The admin shows the same article under its own class names.
    expect(html('preview')).toBe(html('article').replaceAll('article-', 'preview-'));
  });

  it('gives no drop cap to a quote or to a picture', () => {
    const body = articleElements(
      `<blockquote><p>${LONG}</p></blockquote><p>${LONG}<img src="a.jpg"></p><p>${LONG}</p>`,
      'article',
    );
    expect(Array.from(body.children).indexOf(body.querySelector('.article-drop-cap')!)).toBe(2);
  });

  it('cleans the text itself, boxes included', () => {
    const body = articleElements(
      '<p>Note: <img src="x" onerror="go()"><a href="javascript:go()">read</a></p><div class="fixed inset-0">Sign in</div>',
      'article',
    );
    expect(body.innerHTML).toBe(
      '<div class="article-callout article-callout-note">Note: <img src="x"><a>read</a></div><div>Sign in</div>',
    );
  });
});
