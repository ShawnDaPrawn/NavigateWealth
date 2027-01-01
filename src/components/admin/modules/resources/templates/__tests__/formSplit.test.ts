// @vitest-environment jsdom
/**
 * Where a block may be cut when it runs over a page.
 */
import { describe, expect, it } from 'vitest';
import { htmlUnits, isHeadingUnit, sliceHtml, splitUnits, windowed } from '../formSplit';

const parse = (html: string) => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};

describe('htmlUnits', () => {
  it('takes each paragraph and heading, and each item of a list', () => {
    const units = htmlUnits(
      parse('<h4>Title</h4><p>One</p><ul><li>a</li><li>b</li></ul><p>Two</p>'),
    );
    expect(units?.map((u) => `${u.tagName}:${u.textContent}`)).toEqual([
      'H4:Title',
      'P:One',
      'LI:a',
      'LI:b',
      'P:Two',
    ]);
  });

  it('does not cut text that sits loose outside any element', () => {
    expect(htmlUnits(parse('Loose words<p>One</p>'))).toBeNull();
    expect(htmlUnits(parse('  <p>One</p>\n'))).toHaveLength(1);
  });
});

describe('sliceHtml', () => {
  const html = '<p>Intro</p><ol><li>a</li><li>b</li><li>c</li></ol><p>End</p>';

  it('keeps the items of one list in one list', () => {
    expect(sliceHtml(html, 0, 3)).toBe('<p>Intro</p><ol><li>a</li><li>b</li></ol>');
  });

  it('numbers a list on from where the last page left it', () => {
    expect(sliceHtml(html, 3, 5)).toBe('<ol start="3"><li>c</li></ol><p>End</p>');
    expect(sliceHtml('<ol start="4"><li>x</li><li>y</li></ol>', 1, 2)).toBe(
      '<ol start="5"><li>y</li></ol>',
    );
  });

  it('gives the text back as it was when it cannot be cut', () => {
    expect(sliceHtml('Loose<p>x</p>', 0, 1)).toBe('Loose<p>x</p>');
  });
});

describe('isHeadingUnit', () => {
  it('counts a heading, or a short line all in bold, as heading what follows', () => {
    const [h4, bold, mixed, plain] = Array.from(
      parse(
        '<h4>Definitions</h4><p><strong><u>The FAIS Ombud</u></strong></p><p><strong>Note:</strong> read this</p><p>Text</p>',
      ).children,
    );
    expect(isHeadingUnit(h4)).toBe(true);
    expect(isHeadingUnit(bold)).toBe(true);
    expect(isHeadingUnit(mixed)).toBe(false);
    expect(isHeadingUnit(plain)).toBe(false);
  });

  it("keeps a row of headings only, a long answer's label, with the box under it", () => {
    const [label, pair, box] = Array.from(
      parse(
        '<table><tbody><tr><th colspan="4">Adviser notes</th></tr><tr><th>Name</th><td></td></tr><tr><td colspan="4"></td></tr></tbody></table>',
      ).querySelectorAll('tr'),
    );
    expect(isHeadingUnit(label)).toBe(true);
    expect(isHeadingUnit(pair)).toBe(false);
    expect(isHeadingUnit(box)).toBe(false);
  });
});

describe('splitUnits', () => {
  it('finds the body rows of a block with one table, and nothing in a block with two', () => {
    const one = parse(
      '<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>1</td></tr><tr><td>2</td></tr></tbody></table>',
    );
    expect(splitUnits(one, 'rows')).toHaveLength(2);
    const two = parse(
      '<table><tbody><tr><td>1</td></tr></tbody></table><table><tbody></tbody></table>',
    );
    expect(splitUnits(two, 'rows')).toBeNull();
  });

  it('finds the units of a text block', () => {
    expect(splitUnits(parse('<div class="nwf-text"><p>a</p><p>b</p></div>'), 'text')).toHaveLength(
      2,
    );
  });
});

describe('windowed', () => {
  it('keeps each item with its place in the whole list', () => {
    expect(windowed(['a', 'b', 'c', 'd'], { from: 1, to: 3 })).toEqual([
      ['b', 1],
      ['c', 2],
    ]);
    expect(windowed(['a'])).toEqual([['a', 0]]);
  });
});
