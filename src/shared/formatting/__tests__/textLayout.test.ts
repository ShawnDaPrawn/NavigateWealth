/** Where words go on a page: counted here with letters that are all one unit wide. */
import { describe, expect, it } from 'vitest';
import { readMarkdown } from '../markdown';
import {
  drawnWidth,
  layOutMarkdown,
  reachOf,
  shareOut,
  wrapRuns,
  type PageLine,
} from '../textLayout';

const lengthOf = ({ text }: { text: string }) => text.length;
const lines = (runs: Array<{ text: string; bold?: boolean }>, width: number) =>
  wrapRuns(runs, width, lengthOf).map((line) =>
    line.map(({ text, bold }) => (bold ? `<${text}>` : text)).join(''),
  );

describe('wrapping', () => {
  it('fills lines with whole words and leaves no space at their ends', () => {
    expect(lines([{ text: 'one two  three four' }], 9)).toEqual(['one two', 'three', 'four']);
    expect(lines([{ text: '  set in' }], 9)).toEqual(['set in']);
    expect(lines([{ text: '' }], 9)).toEqual(['']);
  });

  it('keeps a word whole where its look changes', () => {
    expect(lines([{ text: 'My ' }, { text: 'Fund', bold: true }, { text: ': 60%' }], 7)).toEqual([
      'My',
      '<Fund>:',
      '60%',
    ]);
  });

  it('cuts only a word that is longer than a line', () => {
    expect(lines([{ text: 'see abcdefghijkl now' }], 5)).toEqual([
      'see a',
      'bcdef',
      'ghijk',
      'l now',
    ]);
  });

  it('starts a line where the text does', () => {
    expect(lines([{ text: 'a\n\nb ' }, { text: '\n' }, { text: 'c' }], 9)).toEqual([
      'a',
      '',
      'b',
      'c',
    ]);
  });
});

it('measures a text as it is drawn, without the kerning the libraries take off', () => {
  // As pdf-lib does it: a pair such as "Ta" counts less than its two letters.
  const widthOf = (text: string) => text.length * 10 - (text.includes('Ta') ? 1 : 0);
  expect(widthOf('Tax')).toBe(29);
  expect(drawnWidth('Tax', widthOf)).toBe(30);
});

it('gives each column what it asks for, and lets the widest give way', () => {
  expect(shareOut([10, 20], 50)).toEqual([10, 20]);
  expect(shareOut([90, 10, 30], 100)).toEqual([60, 10, 30]);
  expect(shareOut([90, 80, 10], 100)).toEqual([45, 45, 10]);
});

const page = {
  width: 40,
  size: 10,
  lineHeight: (size: number) => size,
  headingSize: (level: number) => (level === 1 ? 14 : 12),
  measure: (text: string) => text.length,
};
/** A line as "x:text" for each run, "_" for the line under it. */
const inShort = (line: PageLine) =>
  line.texts.map(({ x, text }) => `${Math.round(x * 10) / 10}:${text}`).join(' ') +
  (line.rule ? ` _${Math.round(line.rule.width)}` : '');
const laidOut = (text: string, setup = {}) =>
  layOutMarkdown(readMarkdown(text), { ...page, ...setup });

describe('what a model wrote, on a page', () => {
  it('sets headings apart, and says how much must stay on their page', () => {
    const drawn = laidOut('# Plan\nText of it\n\n## Costs\nMore');
    expect(drawn.map((line) => [inShort(line), line.above, line.height])).toEqual([
      ['0:Plan', 0, 14],
      ['0:Text of it', 0, 10],
      ['0:Costs', 5, 12],
      ['0:More', 0, 10],
    ]);
    expect(drawn[0].texts[0]).toMatchObject({ size: 14, bold: true });
    expect([0, 1, 2, 3].map((i) => reachOf(drawn, i))).toEqual([14, 0, 12, 0]);
    expect(reachOf(laidOut('# Alone'), 0)).toBe(0);
    // Titles with nothing under them are a list: they may be parted.
    expect(reachOf(laidOut('# T\n'.repeat(60)), 0)).toBeLessThan(200);
  });

  it('draws a line under the headings that stand over one', () => {
    const drawn = laidOut('# A title too long for one line of this page\nText', { underlined: 1 });
    expect(drawn.map((line) => [inShort(line), line.above])).toEqual([
      ['0:A title too long for one line of this', 0],
      ['0:page _40', 0],
      ['0:Text', 3],
    ]);
  });

  it('goes on beside the mark of a point, not under it', () => {
    expect(
      laidOut(
        '- one two three four five six seven eight nine\n  - **deep**er\n12. twelve\n- [ ] sign',
      ).map(inShort),
    ).toEqual([
      '0:• 4:one two three four five six seven',
      '4:eight nine',
      '4:• 8:deep 12:er',
      '0:12. 4:twelve',
      '0:☐ 4:sign',
    ]);
    expect(laidOut('100. a').map(inShort)).toEqual(['0:100. 5:a']);
  });

  it('leaves room for a hand above a line to sign on', () => {
    const drawn = laidOut('Signed\n____________\nTestator\n1. ____________\nName: ____________');
    expect(drawn.map((line) => line.above)).toEqual([0, 10, 0, 10, 0]);
  });

  it('sets in a quote and text to be shown as it is, and draws a rule half way', () => {
    const drawn = laidOut('> said\n\n---\n```\na  = 1\n```');
    expect(drawn.map((line) => [inShort(line), line.above, line.height])).toEqual([
      ['10:said', 0, 10],
      [' _40', 0, 0],
      ['10:a = 1', 13, 10],
    ]);
  });

  it('gives a table the width of its words, and a line under each row', () => {
    const drawn = laidOut('Split:\n| Fund | Share |\n|---|---:|\n| **Income** | 5% |\nDone');
    expect(drawn.map(inShort)).toEqual([
      '0:Split:',
      '0:Fund 15:Share _20',
      '0:Income 18:5% _20',
      '0:Done',
    ]);
    // The names of the columns stay with the first row.
    expect(reachOf(drawn, 1)).toBeCloseTo(11.5);
  });

  it('breaks the widest column of a table that is too wide', () => {
    const drawn = laidOut(
      '| Fund | Why it is there |\n|:-:|---|\n| A | A long reason that needs more than one line of it |',
    );
    // 40 wide, 9 of them between the columns: 4 for the fund, 27 for the reason.
    expect(drawn.map(inShort)).toEqual([
      '0:Fund 13:Why it is there _40',
      '1.5:A 13:A long reason that needs',
      '13:more than one line of it _40',
    ]);
  });
});
