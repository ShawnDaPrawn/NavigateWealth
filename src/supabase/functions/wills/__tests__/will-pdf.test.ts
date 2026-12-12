// @vitest-environment node
// pdf.js and pdf-lib both want Node's typed arrays, not jsdom's.
/**
 * The will as a PDF: what is on each page, and where.
 *
 * The pages are read back with pdf.js, the way a viewer reads them, so these
 * tests are about what a person sees, not about how the renderer is written.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/will-pdf.test.ts
 */
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import {
  assessWill,
  planWill,
  writeWill,
  type WillAnswers,
  type WrittenWill,
} from '../../../../shared/wills/index';
import { familyWill, simpleWill, TODAY } from '../../../../shared/wills/__tests__/fixtures';
import { renderWillPdf, UnprintableTextError, type WillPdfOptions } from '../will-pdf';
import { embedWillFonts } from '../will-pdf-fonts';

/** Below this the page holds only the signing strip and the footer. */
const TEXT_FLOOR = 128;
const RIGHT_MARGIN = 595.28 - 72;

interface Item {
  str: string;
  x: number;
  y: number;
  right: number;
}

/** Each page's text, in the order it was drawn. */
async function read(bytes: Uint8Array): Promise<Item[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 })
    .promise;
  const pages: Item[][] = [];
  for (let number = 1; number <= doc.numPages; number += 1) {
    const content = await (await doc.getPage(number)).getTextContent();
    pages.push(
      (content.items as Array<{ str: string; transform: number[]; width: number }>)
        .filter((item) => item.str.trim())
        .map((item) => ({
          str: item.str,
          x: item.transform[4],
          y: item.transform[5],
          right: item.transform[4] + item.width,
        })),
    );
  }
  return pages;
}

const body = (page: Item[]) => page.filter((item) => item.y >= TEXT_FLOOR && item.str !== 'DRAFT');
const foot = (page: Item[]) => page.filter((item) => item.y < TEXT_FLOOR).map((item) => item.str);
const has = (page: Item[], text: string) => page.some((item) => item.str.includes(text));
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
/** The will's text across every page, as one string. */
const bodyText = (pages: Item[][]) =>
  squash(
    pages
      .flatMap(body)
      .map((item) => item.str)
      .join(' '),
  );

function written(answers: WillAnswers): WrittenWill {
  const plan = planWill(answers, assessWill(answers, TODAY));
  const drafted = new Map<string, string[]>();
  for (const clause of plan.clauses) {
    if (clause.kind !== 'drafted') continue;
    for (const item of clause.items) {
      drafted.set(item.id, [`I leave my estate to ${item.requiredTokens.join(' and ')}.`]);
    }
  }
  return writeWill(answers, plan, drafted);
}

const CREATED = new Date('2026-12-12T08:00:00Z');
const DRAFT: WillPdfOptions = { testatorName: 'Thandi Mokoena', createdAt: CREATED };
const ISSUED: WillPdfOptions = {
  ...DRAFT,
  issue: { code: 'NW-7K3M-Q9TD-X2HP', verifyAt: 'navigatewealth.co/verify' },
};

/** A will whose text is as long as the test wants it. */
function willOf(
  paragraphs: number,
  lastParagraph = 'This is the last thing my will says.',
): WrittenWill {
  const base = written(simpleWill());
  return {
    ...base,
    clauses: [
      {
        number: 1,
        heading: 'My wishes',
        paragraphs: [
          ...Array.from({ length: paragraphs }, (_, index) => `Wish number ${index + 1} is short.`),
          lastParagraph,
        ],
      },
    ],
  };
}

describe('the will as a PDF', () => {
  it('prints the title, the opening and every clause in order, numbered', async () => {
    const will = written(familyWill());

    const pdf = await renderWillPdf(will, ISSUED);
    const pages = await read(pdf.bytes);
    const text = bodyText(pages);

    expect(pages).toHaveLength(pdf.pages);
    expect(text.slice(0, 120)).toBe(
      `${will.title.toUpperCase()} ${squash(will.opening)}`.slice(0, 120),
    );
    let from = 0;
    for (const clause of will.clauses) {
      const heading = text.indexOf(`${clause.number}. ${clause.heading.toUpperCase()}`, from);
      expect(heading, clause.heading).toBeGreaterThanOrEqual(from);
      from = heading;
      clause.paragraphs.forEach((paragraph, index) => {
        const at = text.indexOf(`${clause.number}.${index + 1} ${squash(paragraph)}`, from);
        expect(at, `${clause.number}.${index + 1}`).toBeGreaterThanOrEqual(from);
        from = at;
      });
    }
    expect(text.indexOf(squash(will.attestation.testator))).toBeGreaterThan(from);
    expect(text.indexOf(squash(will.attestation.witnesses))).toBeGreaterThan(from);
  });

  it('says on every page whose will it is and which page of how many', async () => {
    const pages = await read((await renderWillPdf(written(familyWill()), ISSUED)).bytes);

    expect(pages.length).toBeGreaterThan(1);
    pages.forEach((page, index) => {
      expect(foot(page)).toContain('Last Will and Testament of Thandi Mokoena');
      expect(foot(page)).toContain(`Page ${index + 1} of ${pages.length}`);
    });
  });

  it('has a place to sign at the foot of every page, and the full signatures on the last', async () => {
    const pages = await read((await renderWillPdf(written(familyWill()), ISSUED)).bytes);
    const last = pages[pages.length - 1];

    for (const page of pages.slice(0, -1)) {
      expect(foot(page)).toEqual(expect.arrayContaining(['Testator', 'Witness 1', 'Witness 2']));
    }
    expect(foot(last)).not.toContain('Testator');
    for (const label of [
      'Signature of the testator',
      'Signature of witness 1',
      'Signature of witness 2',
      'Full name',
      'Identity number',
      'Address',
    ]) {
      expect(has(last, label), label).toBe(true);
    }
    // The testator's name is printed under the line they sign on.
    expect(body(last).map((item) => item.str)).toContain('Thandi Mokoena');
  });

  it('prints the verification code on every page of an issued will', async () => {
    const pages = await read((await renderWillPdf(written(familyWill()), ISSUED)).bytes);

    for (const page of pages) {
      expect(foot(page)).toContain('NW-7K3M-Q9TD-X2HP');
      expect(foot(page).join(' ')).toContain('Check it at navigatewealth.co/verify');
      expect(has(page, 'DRAFT')).toBe(false);
      expect(has(page, 'Not for signing')).toBe(false);
    }
  });

  it('marks every page of a draft, and gives it no verification code', async () => {
    const pdf = await renderWillPdf(written(familyWill()), DRAFT);
    const pages = await read(pdf.bytes);

    for (const page of pages) {
      expect(foot(page)).toContain('Draft for review. Not for signing.');
      expect(has(page, 'DRAFT')).toBe(true);
      expect(foot(page).join(' ')).not.toContain('Verification code');
    }
    expect((await PDFDocument.load(pdf.bytes)).getTitle()).toBe('Last Will and Testament (draft)');
  });

  it('lays a draft out on the same pages as the issued will', async () => {
    const will = written(familyWill());

    const draft = await read((await renderWillPdf(will, DRAFT)).bytes);
    const issued = await read((await renderWillPdf(will, ISSUED)).bytes);

    expect(draft.map((page) => body(page).map((item) => item.str))).toEqual(
      issued.map((page) => body(page).map((item) => item.str)),
    );
  });

  it('writes the date it was made, and what it is, into the file', async () => {
    const doc = await PDFDocument.load((await renderWillPdf(written(simpleWill()), ISSUED)).bytes);

    expect(doc.getCreationDate()?.toISOString()).toBe(CREATED.toISOString());
    expect(doc.getTitle()).toBe('Last Will and Testament');
    expect(doc.getSubject()).toBe('Verification code NW-7K3M-Q9TD-X2HP');
  });
});

describe('where a page ends', () => {
  // One more short paragraph each time walks the end of the text down the
  // page and over onto the next, through every place a break can fall.
  // The walk is taken in three stretches, since each will is rendered and
  // then read back, and the whole of it is slow for one test.
  it.each([
    [0, 14],
    [15, 29],
    [30, 44],
  ])(
    'keeps the signatures whole, and on a page that carries the end of the will (%i to %i paragraphs)',
    async (from, to) => {
      for (let paragraphs = from; paragraphs <= to; paragraphs += 1) {
        const pdf = await renderWillPdf(willOf(paragraphs), ISSUED);
        const pages = await read(pdf.bytes);
        const signing = pages.filter((page) => has(page, 'Signature of'));

        expect(signing, `${paragraphs} paragraphs`).toHaveLength(1);
        const [page] = signing;
        expect(page).toBe(pages[pages.length - 1]);
        for (const label of ['Signature of the testator', 'Signature of witness 2', 'Address']) {
          expect(has(page, label), `${paragraphs} paragraphs: ${label}`).toBe(true);
        }
        expect(has(page, 'I sign this will'), `${paragraphs} paragraphs`).toBe(true);
        expect(
          has(page, 'This is the last thing my will says.'),
          `${paragraphs} paragraphs: the signing page carries no will`,
        ).toBe(true);
      }
    },
  );

  it('walks the end of the will from one page over onto the next', async () => {
    const shortest = await renderWillPdf(willOf(0), ISSUED);
    const longest = await renderWillPdf(willOf(44), ISSUED);
    expect(longest.pages).toBeGreaterThan(shortest.pages);
  });

  it('moves only the end of a long last paragraph over to the signatures', async () => {
    const long = Array.from(
      { length: 60 },
      (_, index) => `Sentence ${index + 1} of the last clause.`,
    );
    let moved = 0;
    for (let paragraphs = 14; paragraphs <= 30; paragraphs += 1) {
      const pages = await read(
        (await renderWillPdf(willOf(paragraphs, long.join(' ')), ISSUED)).bytes,
      );
      const last = pages[pages.length - 1];

      expect(has(last, 'Signature of the testator')).toBe(true);
      expect(has(last, 'Sentence 60 of the last clause.'), `${paragraphs} paragraphs`).toBe(true);
      expect(bodyText(pages)).toContain(long.join(' '));
      if (pages.length > 1 && has(pages[pages.length - 2], 'Sentence 1 of the last clause.')) {
        moved += 1;
      }
    }
    // In at least one of them the paragraph starts on the page before.
    expect(moved).toBeGreaterThan(0);
  });

  it('never leaves a heading or a single line of a paragraph at the foot of a page', async () => {
    const base = written(familyWill());
    const paragraph =
      'This paragraph runs to more than one line of the page, so that it can be seen whether its first line was left behind at the foot of a page or its last line was carried over alone.';
    for (let extra = 0; extra <= 12; extra += 1) {
      const will: WrittenWill = {
        ...base,
        clauses: base.clauses.map((clause, index) => ({
          ...clause,
          paragraphs:
            index === 0
              ? [...Array(extra).fill('A short wish.'), ...clause.paragraphs]
              : [paragraph, ...clause.paragraphs],
        })),
      };
      const pages = await read((await renderWillPdf(will, ISSUED)).bytes);

      for (const page of pages.slice(0, -1)) {
        const lines = [...new Set(body(page).map((item) => item.y))].sort((a, b) => a - b);
        const lowest = body(page).filter((item) => item.y === lines[0]);
        const text = lowest.map((item) => item.str).join(' ');
        // A heading is bold capitals after its number.
        expect(text, `extra ${extra}`).not.toMatch(/^\d+\. [A-Z ]+$|^[A-Z ]{4,}$/);
        // The first line of a paragraph starts with its number, 3.1.
        const firstLine = /^\d+\.\d+ /.test(text);
        if (firstLine) {
          const whole = text.replace(/^\d+\.\d+ /, '');
          expect(
            will.clauses.some((clause) => clause.paragraphs.some((p) => squash(p) === whole)),
            `extra ${extra}: "${text}" is the first line of a longer paragraph`,
          ).toBe(true);
        }
      }
    }
  });

  it('fills each line as far as its words allow, and no further', async () => {
    // The renderer adds up the widths of the words. Here each line is measured
    // whole, the way it is drawn, so the two cannot drift apart.
    const vocabulary = ['Ṱhalukanyo', 'of', 'field', 'Waffle,', 'I', 'bequeath', 'ŉ', 'office.'];
    const words = Array.from({ length: 420 }, (_, index) => vocabulary[(index * 5 + 3) % 8]);
    const pages = await read((await renderWillPdf(willOf(0, words.join(' ')), ISSUED)).bytes);
    const items = pages.flatMap(body);
    const start = items.find((item) => item.str.startsWith(words.slice(0, 3).join(' ')));
    expect(start).toBeDefined();
    const lines = items
      .slice(items.indexOf(start!))
      .filter((item) => Math.abs(item.x - start!.x) < 0.01)
      .map((item) => item.str);
    expect(squash(lines.join(' '))).toBe(words.join(' '));

    const { body: font } = await embedWillFonts(await PDFDocument.create());
    const room = RIGHT_MARGIN - start!.x;
    const size = 10.5; // the size the will's text is set in
    expect(lines.length).toBeGreaterThan(30);
    lines.forEach((line, index) => {
      expect(font.widthOfTextAtSize(line, size)).toBeLessThanOrEqual(room);
      const next = lines[index + 1]?.split(' ')[0];
      if (next) expect(font.widthOfTextAtSize(`${line} ${next}`, size)).toBeGreaterThan(room);
    });
  });

  it('keeps everything inside the margins, a word too long for a line included', async () => {
    const will = willOf(3, `My account is ${'9'.repeat(160)} and nothing else.`);

    const pages = await read((await renderWillPdf(will, ISSUED)).bytes);

    for (const item of pages.flat()) {
      expect(item.x, item.str).toBeGreaterThanOrEqual(72 - 0.5);
      expect(item.right, item.str).toBeLessThanOrEqual(RIGHT_MARGIN + 0.5);
    }
    expect(bodyText(pages).replace(/ /g, '')).toContain('9'.repeat(160));
    // Nothing but the signing strip and the footer is below the text.
    for (const page of pages) {
      for (const text of foot(page)) {
        expect(text).toMatch(
          /^(Testator|Witness [12]|Page \d+ of \d+|Last Will and Testament of .+|Verification code|NW-7K3M-Q9TD-X2HP|Check it at .+)$/,
        );
      }
    }
  });

  it('cuts a name too long for the footer, and prints it whole under the signature', async () => {
    // The longest name the answers accept.
    const name = `Thandiwe ${'Nomvula '.repeat(13)}Mokoena`;
    expect(name).toHaveLength(120);

    const pdf = await renderWillPdf(written(simpleWill()), { ...ISSUED, testatorName: name });
    const pages = await read(pdf.bytes);

    const footer = foot(pages[0]).find((text) => text.startsWith('Last Will and Testament of'));
    expect(footer?.endsWith('…')).toBe(true);
    for (const item of pages.flat()) {
      expect(item.right, item.str).toBeLessThanOrEqual(RIGHT_MARGIN + 0.5);
    }
    // Under the signature the name is the testator's identity: all of it, on
    // as many lines as it takes, still on the page with the signatures.
    const last = pages[pages.length - 1];
    expect(has(last, 'Signature of witness 2')).toBe(true);
    const signature = body(last).findIndex((item) => item.str === 'Signature of the testator');
    const witnesses = body(last).findIndex((item) => item.str.startsWith('We sign as witnesses'));
    const printed = body(last)
      .slice(signature + 1, witnesses)
      .map((item) => item.str);
    expect(printed.length).toBeGreaterThan(1);
    expect(squash(printed.join(' '))).toBe(name);
  });
});

describe('the letters a will is written in', () => {
  it('prints the accents and marks of English, Afrikaans, Sesotho and Setswana', async () => {
    const will = willOf(
      1,
      'I leave my farm “Môreson” to Zoë Müller-Šuštar, née Lefèbvre – and ŉ beurs to André’s son.',
    );

    const pages = await read(
      (await renderWillPdf(will, { ...ISSUED, testatorName: 'Zoë Müller-Šuštar' })).bytes,
    );

    expect(bodyText(pages)).toContain(
      '“Môreson” to Zoë Müller-Šuštar, née Lefèbvre – and ŉ beurs to André’s son.',
    );
  });

  it('prints the Tshivenda letters, in the text, under the signature and in the footer', async () => {
    const will = willOf(1, 'I leave my house in Ṱhohoyanḓou to Ṋdivhuwo, Ḽuvhengo and Ṅwali.');

    const pages = await read(
      (await renderWillPdf(will, { ...ISSUED, testatorName: 'Ṋdivhuwo Ṱhalukanyo Mudau' })).bytes,
    );

    expect(bodyText(pages)).toContain('Ṱhohoyanḓou to Ṋdivhuwo, Ḽuvhengo and Ṅwali.');
    expect(body(pages[0]).map((item) => item.str)).toContain('Ṋdivhuwo Ṱhalukanyo Mudau');
    expect(foot(pages[0])).toContain('Last Will and Testament of Ṋdivhuwo Ṱhalukanyo Mudau');
  });

  it('prints a letter typed as a letter and a separate accent as the one letter it is', async () => {
    const typed = 'Zoe\u0308 and N\u032Ddivhuwo';
    expect(typed).not.toBe(typed.normalize('NFC'));

    const pages = await read(
      (await renderWillPdf(willOf(1, `I leave it to ${typed}.`), ISSUED)).bytes,
    );

    expect(bodyText(pages)).toContain('I leave it to Zoë and Ṋdivhuwo.');
  });

  it('refuses a will with a letter it cannot print, and names the letter', async () => {
    const will = willOf(1, 'I leave my house to Иван and to 李.');

    const attempt = renderWillPdf(will, ISSUED);

    await expect(attempt).rejects.toBeInstanceOf(UnprintableTextError);
    await expect(attempt).rejects.toMatchObject({ characters: ['И', 'в', 'а', 'н', '李'] });
  });

  it('refuses a name it cannot print rather than printing another name', async () => {
    await expect(
      renderWillPdf(written(simpleWill()), { ...DRAFT, testatorName: '李 Mudau' }),
    ).rejects.toMatchObject({ characters: ['李'] });
  });
});
