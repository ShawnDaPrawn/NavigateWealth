// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { htmlToText } from '../htmlText';

describe('htmlToText', () => {
  it('keeps paragraphs, list entries and line breaks apart', () => {
    expect(
      htmlToText(
        '<h2>Retirement</h2><p>Start early.</p><p>Save <strong>often</strong>,<br>and   check.</p><ul><li><p>One</p></li><li>Two</li></ul><p>End.</p>',
      ),
    ).toBe('Retirement\n\nStart early.\n\nSave often,\nand check.\n\nOne\n\nTwo\n\nEnd.');
  });

  it('gives the characters behind the codes, and nothing of what could run', () => {
    expect(htmlToText('<p>Fees &amp; costs &lt;2%&nbsp;a year</p><script>alert(1)</script>')).toBe(
      'Fees & costs <2% a year',
    );
  });

  it('leaves plain words as they are', () => {
    expect(htmlToText('A headline')).toBe('A headline');
    expect(htmlToText('')).toBe('');
  });
});
