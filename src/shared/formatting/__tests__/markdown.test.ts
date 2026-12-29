/** What a model writes, read: the blocks of it, and the looks within a line. */
import { describe, expect, it } from 'vitest';
import { readMarkdown, runningText, type MarkdownBlock, type Span } from '../markdown';

/** A line's spans in short: "plain|b:bold|i:italic|c:code". */
const inShort = (spans: readonly Span[]) =>
  spans
    .map((span) => {
      const look = `${span.bold ? 'b' : ''}${span.italic ? 'i' : ''}${span.code ? 'c' : ''}`;
      return look ? `${look}:${span.text}` : span.text;
    })
    .join('|');

const lineOf = (text: string) => {
  const [block, ...more] = readMarkdown(text);
  if (more.length > 0 || block?.kind !== 'text') throw new Error(`not one line: ${text}`);
  return inShort(block.spans);
};

/** The blocks in short, a line for each. */
const outline = (blocks: readonly MarkdownBlock[], set = ''): string[] =>
  blocks.flatMap((block) => {
    switch (block.kind) {
      case 'heading':
        return [`${set}h${block.level} ${inShort(block.spans)}`];
      case 'item': {
        const mark = block.done === undefined ? (block.number ?? '•') : block.done ? '☑' : '☐';
        return [`${set}${'  '.repeat(block.depth)}${mark} ${inShort(block.spans)}`];
      }
      case 'quote':
        return outline(block.blocks, `${set}> `);
      case 'table':
        return [block.head, ...block.rows].map((row) => `${set}[${row.map(inShort).join(' ¦ ')}]`);
      case 'text':
        return [set + inShort(block.spans)];
      case 'code':
        return [`${set}code ${block.text}`];
      default:
        return [set + block.kind];
    }
  });
const blocksOf = (text: string) => outline(readMarkdown(text));

describe('within a line', () => {
  it.each([
    ['The **total fee** is *1.5%*.', 'The |b:total fee| is |i:1.5%|.'],
    ['**All *of* it**', 'b:All |bi:of|b: it'],
    ['***Both***', 'bi:Both'],
    ['*a **b** c*', 'i:a |bi:b|i: c'],
    ['__Bold__ and _italic_ words', 'b:Bold| and |i:italic| words'],
    ['snake_case_name and __init__.py', 'snake_case_name and |b:init|.py'],
    ['Set `a * b` here', 'Set |c:a * b| here'],
    ['``a ` b``', 'c:a ` b'],
    ['R1m\\* is \\_not\\_ it', 'R1m* is _not_ it'],
    ['C:\\Users\\name', 'C:\\Users\\name'],
    ['One<br>two<br />three', 'One\ntwo\nthree'],
    ['<b>Private</b> and a < b', '<b>Private</b> and a < b'],
    ['Zoë*s* and é*x*', 'Zoë*s* and é*x*'],
  ])('reads the looks of %s', (text, read) => {
    expect(lineOf(text)).toBe(read);
  });

  it.each([
    'R500 000* a year or R36 000* a month',
    'R1m*/R2m* applies',
    '3 * 4 * 5 and 3*4*5',
    '2 ** 3 ** 4',
    '*A note that never closes',
    '**Bold that is still arriving*',
    '`Code that is still arriving',
    '[A link that is still](https://www.example.te',
    '#1 on the list',
    '-5% in a bad year',
    '1.5% a year',
    '2026. A year to remember',
  ])('leaves ordinary signs alone: %s', (text) => {
    expect(lineOf(text)).toBe(text);
  });

  it.each([
    'Signature of testator: ____________________',
    'Signature:____________',
    'Signed at __________ on this ____ day of __________ 2026.',
    'on this ___day of___ 2026',
    'Date: __/__/____',
    'Date: _/_/_',
    '____________________',
  ])('keeps a line to write on: %s', (text) => {
    expect(lineOf(text)).toBe(text);
  });

  it('writes a link out, and an address only where it says more than its name', () => {
    expect(lineOf('See [the **guide**](https://example.test/a_(b) "Title").')).toBe(
      'See the |b:guide| (https://example.test/a_(b)).',
    );
    expect(lineOf('[example.test](https://example.test/)')).toBe('example.test');
    expect(lineOf('[info@example.test](mailto:info@example.test)')).toBe('info@example.test');
    expect(lineOf('[Write to us](mailto:info@example.test)')).toBe(
      'Write to us (info@example.test)',
    );
    expect(lineOf('[Contact page](/contact) <https://example.test/x>')).toBe(
      'Contact page https://example.test/x',
    );
    expect(lineOf('![A graph](https://example.test/g.png)')).toBe('A graph');
  });

  it('loses no word of brackets that are not a link', () => {
    for (const text of ['Discovery [life](LIFE-0001) [1]', 'years [2024, 2025] {all}']) {
      expect(lineOf(text)).toBe(text);
    }
  });
});

describe('line by line', () => {
  it('reads headings, lines, a gap and a rule', () => {
    expect(
      blocksOf('\n# Plan\n##Costs ##\n#### About C#\n\n\nOne line\r\nanother\n***\n___\n\n'),
    ).toEqual(['h1 Plan', 'h2 Costs', 'h4 About C#', 'gap', 'One line', 'another', 'rule', 'rule']);
  });

  it('keeps a list together over blank lines, with what stands under each point', () => {
    expect(
      blocksOf(
        [
          '1. **Executor**',
          '   Lerato is the executor.',
          '',
          '   - Lerato',
          '    - A slip of one space',
          '      * deeper',
          '',
          '1. Heirs',
          '1) Guardians',
          '',
          'Nobody yet.',
          '',
          '7. Goes on from here',
        ].join('\n'),
      ),
    ).toEqual([
      '1 b:Executor|\n|Lerato is the executor.',
      '  • Lerato',
      '  • A slip of one space',
      '    • deeper',
      '2 Heirs',
      '3 Guardians',
      'gap',
      'Nobody yet.',
      'gap',
      '7 Goes on from here',
    ]);
  });

  it('counts the points under each point from one again', () => {
    expect(blocksOf('1. a\n   1. x\n   1. y\n2. b\n   1. z\n• c')).toEqual([
      '1 a',
      '  1 x',
      '  2 y',
      '2 b',
      '  1 z',
      '• c',
    ]);
  });

  it('reads boxes to tick', () => {
    expect(blocksOf('- [ ] Sign\n- [x] Print\n1. [X] Bind\n- [y] not a box')).toEqual([
      '☐ Sign',
      '☑ Print',
      '☑ Bind',
      '• [y] not a box',
    ]);
  });

  it('reads a quote with what stands in it', () => {
    expect(blocksOf('> **Note:** keep it\n>\n> - one\nOn we go')).toEqual([
      '> b:Note:| keep it',
      '> gap',
      '> • one',
      'On we go',
    ]);
  });

  it('reads a table, however its lines are written', () => {
    const [table, after] = readMarkdown(
      [
        '| Fund | Share | Fee |',
        '|:--|--:|:-:|',
        '| **A** | 60% | 1 \\| 2 |',
        'B | 40%',
        '| C | 1 | 2 | too many |',
        'After it',
      ].join('\n'),
    );
    expect(outline([table])).toEqual([
      '[Fund ¦ Share ¦ Fee]',
      '[b:A ¦ 60% ¦ 1 | 2]',
      '[B ¦ 40% ¦ ]',
      '[C ¦ 1 ¦ 2]',
    ]);
    expect(table.kind === 'table' && table.align).toEqual(['left', 'right', 'center']);
    expect(outline([after])).toEqual(['After it']);
  });

  it.each(['| Fund | Share |', 'a | b\n---', 'either | or'])('makes no table of %j', (text) => {
    expect(blocksOf(text)[0]).toBe(text.split('\n')[0]);
  });

  it('shows fenced text as it is, also while it arrives', () => {
    expect(blocksOf('```ts\nconst a = **1**;\n\n- b\n```\nAfter')).toEqual([
      'code const a = **1**;\n\n- b',
      'After',
    ]);
    expect(blocksOf('```\nstill')).toEqual(['code still']);
  });

  it('finds the data in an answer, and no data in ordinary brackets', () => {
    expect(blocksOf('Here: [{"a": "x]"},\n {"a": 1}] as asked\nMore')).toEqual([
      'Here:',
      'code [{"a": "x]"},\n {"a": 1}]',
      'as asked',
      'More',
    ]);
    expect(blocksOf('{"a": 1}\n- b')).toEqual(['code {"a": 1}', '• b']);
    expect(blocksOf('[{"a": 1')).toEqual(['[{"a": 1']);
    expect(blocksOf('{"a": 1,}')).toEqual(['{"a": 1,}']);
  });

  it('says nothing about nothing', () => {
    expect(readMarkdown('')).toEqual([]);
    expect(readMarkdown(' \n\n')).toEqual([]);
    // An empty point, as a model leaves one, or the start of the next while it writes.
    expect(readMarkdown('-\n * \n•')).toEqual([]);
    expect(blocksOf('- One\n-\n- Two')).toEqual(['• One', '• Two']);
  });
});

describe('a text in one running line', () => {
  it.each([
    ['parts its points', 'We advise:\n- **life** cover\n- a will', 'We advise: life cover; a will'],
    ['leads into a list', 'The client gets\n1. cover\n2. a will', 'The client gets: cover; a will'],
    ['closes a list', '- One\n- Two\n\nAfter that', 'One; Two. After that'],
    [
      'closes a paragraph',
      'He asked\n\nWe advised.\n\nHe agreed',
      'He asked. We advised. He agreed',
    ],
    [
      'joins a line that was only broken',
      'One sentence over\ntwo lines',
      'One sentence over two lines',
    ],
    ['leaves out titles and rules', '# Why\nBecause\n---\nSo', 'Because. So'],
    [
      'reads a table by its rows',
      'We advise\n\n| Fund | Share |\n|---|---|\n| Balanced | **60%** |\n| Income | |\n\nReview it yearly.',
      'We advise: Balanced, 60%; Income. Review it yearly.',
    ],
    ['reads what is quoted', '> Keep this\n\nDone', 'Keep this. Done'],
    ['keeps the signs in words', 'A long-term, 5_year *plan*', 'A long-term, 5_year plan'],
    ['has nothing to say of nothing', '\n# Only a title\n', ''],
  ])('%s', (_, content, line) => {
    expect(runningText(content)).toBe(line);
  });
});
