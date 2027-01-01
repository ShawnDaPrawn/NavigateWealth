// @vitest-environment jsdom
/** What the two documents of a Record of Advice say, read back from the files. */
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { readPdfPages, readPdfTexts } from '@/test/pdfText';
import {
  createCanonicalRoADocx,
  createCanonicalRoAPdf,
} from '../advice-engine/advice-engine-roa-document-gen.ts';
import type { RoABrandKit } from '../advice-engine/advice-engine-roa-branding.ts';
import type { RoACompiledOutput } from '../advice-engine/advice-engine-roa-draft-types.ts';

const ink = { r: 0, g: 0, b: 0, hex: '000000' };
const kit = {
  entityName: 'Navigate Wealth',
  heading: ink,
  primary: ink,
  muted: ink,
  border: ink,
} as unknown as RoABrandKit;

const compiled = (content: string) =>
  ({
    version: 1,
    status: 'draft',
    client: null,
    adviser: null,
    generatedAt: '2026-12-29T01:40:55.824Z',
    scopeAndPurpose: 'Scope',
    documentSections: [],
    modules: [
      {
        title: 'New investment',
        summary: '',
        outputValues: [{ label: 'Why', value: 'He asked for it.\n*Not* before 2027' }],
        disclosures: ['Costs are shown per year.'],
        sections: [{ id: 'recommendation', title: 'Recommendation', content }],
      },
    ],
  }) as unknown as RoACompiledOutput;

const withSections = (...sections: Array<{ title: string; content: string }>) =>
  ({ ...compiled(''), documentSections: sections, modules: [] }) as unknown as RoACompiledOutput;

const fileOf = async (output: RoACompiledOutput) =>
  (await createCanonicalRoAPdf(output, kit)).slice().buffer;

/** The reader puts a space where the look of the words changes. */
const pdfOf = async (content: string) =>
  (await readPdfPages(await fileOf(compiled(content)))).join(' ').replace(/ (?=[.,])/g, '');

/** The text of each paragraph of the Word file, with what is bold, and its tables. */
async function docxOf(content: string) {
  const zip = await JSZip.loadAsync(await createCanonicalRoADocx(compiled(content), kit));
  const xml = await zip.file('word/document.xml')!.async('string');
  const dom = new DOMParser().parseFromString(xml, 'application/xml');
  const tagged = (within: Element | Document, name: string) => [
    ...within.getElementsByTagName(`w:${name}`),
  ];
  const signs: Record<string, string> = { 'w:br': '\n', 'w:tab': '\t' };
  const textOf = (within: Element) =>
    tagged(within, 'r')
      .map((run) => {
        const text = [...run.children]
          .map((part) => signs[part.tagName] ?? (part.tagName === 'w:t' ? part.textContent : ''))
          .join('');
        return text && tagged(run, 'b').length > 0 ? `<${text}>` : text;
      })
      .join('');
  return {
    /** The width of each column of the first table, in twentieths of a point. */
    columns: tagged(dom, 'gridCol').map((column) => Number(column.getAttribute('w:w'))),
    styles: tagged(dom, 'pStyle').map((style) => style.getAttribute('w:val')),
    paragraphs: tagged(dom, 'p').map(textOf),
    rows: tagged(dom, 'tr').map((row) => tagged(row, 'tc').map(textOf)),
    points: tagged(dom, 'p')
      .filter((paragraph) => tagged(paragraph, 'numPr').length > 0)
      .map(textOf),
  };
}

/** As a model writes a section: emphasis, lists in lists, a table, a line to sign on. */
const NARRATIVE = [
  '### Costs',
  '',
  'The **total annual fee** is *1.5%*. See [the fact sheet](https://example.test/f).',
  '',
  '1. First **step**',
  '   - what it needs',
  '2. Second step',
  '',
  '| Fund | Share |',
  '| --- | ---: |',
  '| Made-up Balanced | 60% |',
  '',
  '> Keep this.',
  '- [ ] Client has read it',
  'Signed: ____________',
].join('\n');

describe('the PDF', () => {
  it('is made whatever signs a model writes', async () => {
    // The document failed as a whole: "WinAnsi cannot encode "≥"".
    expect(await pdfOf('Growth ≥ 5% → a non\u2011guaranteed return of −2% to 8%')).toContain(
      'Growth >= 5% -> a non-guaranteed return of -2% to 8%',
    );
  });

  it('prints what the model meant, not its signs', async () => {
    const text = await pdfOf(NARRATIVE);
    expect(text).toContain(
      'Costs The total annual fee is 1.5%. See the fact sheet (https://example.test/f). ' +
        '1. First step • what it needs 2. Second step ' +
        'Fund Share Made-up Balanced 60% Keep this. [ ] Client has read it Signed: ____________',
    );
    expect(text.slice(text.indexOf('Costs'))).not.toMatch(/\*\*|\||#|---/);
  });

  it('prints what was typed into a form as it was typed', async () => {
    const text = await pdfOf('Text');
    expect(text).toContain('Why: He asked for it. *Not* before 2027');
    expect(text).toContain('• Costs are shown per year.');
  });

  it('marks every page of a draft, and none of a final record', async () => {
    const long = compiled('Line.\n\n'.repeat(80));
    const draft = await readPdfPages(await fileOf(long));
    expect(draft.length).toBeGreaterThan(2);
    for (const page of draft) expect(page).toMatch(/DRAFT .*Version 1 \| DRAFT/);
    const final = await readPdfPages(await fileOf({ ...long, status: 'final' }));
    for (const page of final) {
      expect(page).not.toContain('DRAFT');
      expect(page).toContain('Version 1 | Final');
    }
  });

  it('says when it was made by the clock in South Africa', async () => {
    expect(await pdfOf('Text')).toContain('Generated: 29 Dec 2026, 03:40 | Version 1');
  });

  it('keeps every text between its margins', async () => {
    const wide = 'W'.repeat(30);
    const pages = await readPdfTexts(
      await fileOf(
        withSections({
          title: `${wide} ${wide}`,
          content: `${NARRATIVE}\n\n${'WORDS '.repeat(40)}\n- ${'9'.repeat(400)}`,
        }),
      ),
    );
    // The mark of a draft lies across the page.
    const texts = pages.flat().filter(({ text }) => text.trim() && text !== 'DRAFT');
    expect(Math.min(...texts.map(({ from }) => from))).toBeGreaterThanOrEqual(48);
    expect(Math.max(...texts.map(({ to }) => to))).toBeLessThanOrEqual(547.1);
  });

  it('starts each text where the one before it ends', async () => {
    // Drawn 1 to 3 points too early: words ran together where bold begins.
    const [texts] = await readPdfTexts(
      await fileOf(
        withSections({ title: 'Look', content: 'We pay Vuyo a yearly fee, with **at most** 5%.' }),
      ),
    );
    const at = texts.findIndex(({ text }) => text.startsWith('at most'));
    const before = texts.slice(0, at).findLast(({ text }) => text.trim() !== '');
    expect(texts[at].from - before!.to).toBeGreaterThan(before!.text.endsWith(' ') ? -0.1 : 2.5);
  });

  it('leaves no title alone at the foot of a page', async () => {
    for (let lines = 34; lines < 44; lines += 1) {
      const pages = await readPdfPages(
        await fileOf(
          withSections(
            { title: 'First', content: Array(lines).fill('- Line').join('\n') },
            { title: 'Second', content: '# Written title\nWhat stands under it' },
          ),
        ),
      );
      expect(
        pages.find((text) => text.includes('Second')),
        `${lines} lines before it`,
      ).toMatch(/Second Written title What stands under it$/);
    }
  });
});

describe('the Word file', () => {
  it('holds what the model meant, not its signs', async () => {
    const { paragraphs, rows, points } = await docxOf(NARRATIVE);
    expect(rows).toEqual([
      ['<Fund>', '<Share>'],
      ['Made-up Balanced', '60%'],
    ]);
    expect(points).toEqual(['what it needs', 'Costs are shown per year.']);
    expect(paragraphs).toEqual(
      expect.arrayContaining([
        '<Costs>',
        'The <total annual fee> is 1.5%. See the fact sheet (https://example.test/f).',
        '1.\tFirst <step>',
        '2.\tSecond step',
        'Keep this.',
        '☐\tClient has read it',
        'Signed: ____________',
        '<Why: >He asked for it.\n*Not* before 2027',
      ]),
    );
    const words = paragraphs.join('\n');
    expect(words.slice(words.indexOf('<Costs>'))).not.toMatch(/\*\*|\||#|---/);
  });

  it('says on its first page whether it is a draft', async () => {
    const { paragraphs } = await docxOf('Text');
    expect(paragraphs.find((text) => text.startsWith('Generated'))).toMatch(/Version 1 \| DRAFT$/);
  });

  it('gives a table the width of its words, and the titles their level', async () => {
    const { columns, styles } = await docxOf(
      `# Written title\n| Fund | Why |\n|---|---|\n| A | ${'A long reason. '.repeat(20)} |`,
    );
    expect(columns).toEqual([680, 9026 - 680]);
    expect(styles).toEqual(
      expect.arrayContaining(['Title', 'Heading1', 'Heading2', 'Heading3', 'ListParagraph']),
    );
  });

  it.each([
    ['draft', 'Version 1 | DRAFT'],
    ['final', 'Version 1 | Final'],
  ] as const)('says at the top of every page that it is a %s record', async (status, says) => {
    const zip = await JSZip.loadAsync(
      await createCanonicalRoADocx({ ...compiled('Text'), status }, kit),
    );
    const [header] = zip.file(/^word\/header\d+\.xml$/);
    expect(await header.async('string')).toContain(says);
  });

  it('draws the logo in its own shape, and is made without one that cannot be read', async () => {
    // One dot, stretched: as wide as it is high stays as wide as it is high.
    const dot = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      ),
      (sign) => sign.charCodeAt(0),
    );
    const drawnWith = async (bytes: Uint8Array) => {
      const file = await createCanonicalRoADocx(compiled('Text'), {
        ...kit,
        logo: { bytes, format: 'png' },
      });
      const xml = await (await JSZip.loadAsync(file)).file('word/document.xml')!.async('string');
      return /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(xml)?.slice(1);
    };
    const [width, height] = (await drawnWith(dot))!;
    expect(width).toBe(height);
    expect(await drawnWith(new Uint8Array([1, 2, 3]))).toBeUndefined();
  });
});
