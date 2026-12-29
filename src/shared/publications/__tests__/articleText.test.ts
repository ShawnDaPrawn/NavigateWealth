import { describe, expect, it } from 'vitest';
import { articleText, countWords, readingMinutes } from '../articleText';

describe('articleText', () => {
  it('ends a word where a heading, a paragraph or a list item ends', () => {
    const html =
      '<p>Paid out early.</p><h2>What it costs</h2><ul><li><p>Tax first</p></li><li>Then<br>fees</li></ul>';
    expect(articleText(html)).toBe('Paid out early. What it costs Tax first Then fees');
    expect(countWords(html)).toBe(10);
  });

  it('keeps a word whole that is partly bold, and reads signs as signs', () => {
    expect(
      articleText('<p>Re<strong>tire</strong>&nbsp;at &lt; 65 &amp; &quot;well&quot;</p>'),
    ).toBe('Retire at < 65 & "well"');
  });

  it('counts nothing in markup alone', () => {
    expect(countWords('<p></p><hr/>')).toBe(0);
    expect(countWords('')).toBe(0);
  });
});

describe('readingMinutes', () => {
  it('is one minute for every 200 words begun, and never none', () => {
    const words = (n: number) => `<p class="lead">${'word '.repeat(n)}</p>`;
    expect([0, 1, 200, 201, 401].map((n) => readingMinutes(words(n)))).toEqual([1, 1, 1, 2, 3]);
  });
});
