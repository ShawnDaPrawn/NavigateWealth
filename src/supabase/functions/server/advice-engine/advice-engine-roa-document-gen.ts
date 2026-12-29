import { degrees, PDFDocument, rgb, StandardFonts, type PDFImage } from 'npm:pdf-lib@1.17.1';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  PageNumber,
  Packer,
  Paragraph,
  Tab,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
} from 'npm:docx';
import {
  readMarkdown,
  type MarkdownBlock,
  type Span,
} from '../../../../shared/formatting/markdown.ts';
import { takesAnyText } from '../../../../shared/formatting/pdfLetters.ts';
import {
  drawnWidth,
  layOutMarkdown,
  reachOf,
  shareOut,
  type Look,
} from '../../../../shared/formatting/textLayout.ts';
import { getRoABrandKit, type RoABrandKit } from './advice-engine-roa-branding.ts';
import type { RoACompiledOutput } from './advice-engine-roa-draft-types.ts';
import { momentInWords } from './advice-engine-roa-utils.ts';

// ---------------------------------------------------------------------------
// What both files say
// ---------------------------------------------------------------------------

const heading = (level: number, text: string): MarkdownBlock => ({
  kind: 'heading',
  level,
  spans: [{ text }],
});
const line = (...spans: Span[]): MarkdownBlock => ({ kind: 'text', spans });
const point = (text: string): MarkdownBlock => ({ kind: 'item', depth: 0, spans: [{ text }] });

/** What a model wrote; its titles stand under the document's own two levels. */
const written = (content: string): MarkdownBlock[] =>
  readMarkdown(content).map((block) =>
    block.kind === 'heading' ? { ...block, level: block.level + 2 } : block,
  );

/** The document after its first page's opening lines, for the PDF and for Word. */
function documentBlocks({
  scopeAndPurpose,
  documentSections,
  modules,
}: RoACompiledOutput): MarkdownBlock[] {
  return [
    ...written(scopeAndPurpose),
    ...documentSections.flatMap(({ title, content }) => [heading(1, title), ...written(content)]),
    ...modules.flatMap((module) => [
      heading(1, module.title),
      ...(module.summary ? [line({ text: module.summary, italic: true })] : []),
      // What was typed into a form, as it was typed: its signs are no markup.
      ...module.outputValues.map(({ label, value }) =>
        line({ text: `${label}: `, bold: true }, { text: value }),
      ),
      ...module.sections.flatMap(({ title, content }) => [heading(2, title), ...written(content)]),
      ...(module.disclosures.length > 0 ? [heading(2, 'Disclosures')] : []),
      ...module.disclosures.map(point),
    ]),
  ];
}

/** What the first page and every page's head say of the record's standing. */
const standing = ({ status, version }: RoACompiledOutput) =>
  `Version ${version} | ${status === 'final' ? 'Final' : 'DRAFT'}`;

/** The lines under the document's title. */
const openingLines = (output: RoACompiledOutput) => [
  `Prepared for ${output.client?.displayName || 'Unknown Client'}`,
  `Adviser: ${output.adviser?.displayName || 'Unknown Adviser'}`,
  `Generated: ${momentInWords(output.generatedAt)} | ${standing(output)}`,
];

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

const LEFT = 48;
const RIGHT = 547;
const TOP = 772;
/** No line of text stands below this. */
const FOOT = 56;

export async function createCanonicalRoAPdf(
  compilation: RoACompiledOutput,
  brand?: RoABrandKit,
): Promise<Uint8Array> {
  const kit = brand || (await getRoABrandKit());
  const pdfDoc = await PDFDocument.create();
  const regularFont = takesAnyText(await pdfDoc.embedFont(StandardFonts.Helvetica));
  const boldFont = takesAnyText(await pdfDoc.embedFont(StandardFonts.HelveticaBold));
  const italicFont = takesAnyText(await pdfDoc.embedFont(StandardFonts.HelveticaOblique));
  const boldItalicFont = takesAnyText(await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique));
  const fontFor = ({ bold, italic }: Look) =>
    bold ? (italic ? boldItalicFont : boldFont) : italic ? italicFont : regularFont;

  const headingColor = rgb(kit.heading.r, kit.heading.g, kit.heading.b);
  const primaryColor = rgb(kit.primary.r, kit.primary.g, kit.primary.b);
  const mutedColor = rgb(kit.muted.r, kit.muted.g, kit.muted.b);
  const borderColor = rgb(kit.border.r, kit.border.g, kit.border.b);
  const inkColor = rgb(0.1, 0.1, 0.1);

  const logo = await embedLogo(pdfDoc, kit);
  let page = pdfDoc.addPage([595, 842]);
  let pageNumber = 1;
  let y = TOP;

  const measure = (text: string, look: Look) =>
    drawnWidth(text, (sign) => fontFor(look).widthOfTextAtSize(sign, look.size));

  const drawShell = () => {
    const across = (at: number, thickness: number, color: ReturnType<typeof rgb>) =>
      page.drawLine({ start: { x: LEFT, y: at }, end: { x: RIGHT, y: at }, thickness, color });
    const left = (text: string, at: number, color: ReturnType<typeof rgb>) =>
      page.drawText(text, { x: LEFT, y: at, size: 8, font: boldFont, color });
    const right = (text: string, at: number) =>
      page.drawText(text, {
        x: RIGHT - measure(text, { size: 8 }),
        y: at,
        size: 8,
        font: regularFont,
        color: mutedColor,
      });

    if (compilation.status !== 'final') {
      // Across the page, and under everything that is written on it.
      page.drawText('DRAFT', {
        x: 130,
        y: 250,
        size: 150,
        font: boldFont,
        color: rgb(0.94, 0.94, 0.96),
        rotate: degrees(45),
      });
    }
    left(`${kit.entityName.toUpperCase()} | RECORD OF ADVICE`, 806, headingColor);
    right(standing(compilation), 806);
    across(794, 1.2, primaryColor);
    across(42, 0.6, borderColor);
    left(`Page ${pageNumber}`, 28, mutedColor);
    right(`${kit.entityName} — Record of Advice`, 28);
  };

  const newPage = () => {
    page = pdfDoc.addPage([595, 842]);
    pageNumber += 1;
    y = TOP;
    drawShell();
  };

  const draw = (
    blocks: readonly MarkdownBlock[],
    { size = 10, color = inkColor }: { size?: number; color?: ReturnType<typeof rgb> } = {},
  ) => {
    const lines = layOutMarkdown(blocks, {
      width: RIGHT - LEFT,
      size,
      lineHeight: (of) => of + 6,
      headingSize: (level) => [26, 14, 11][level] ?? 10.5,
      underlined: 1,
      measure,
    });
    lines.forEach((drawn, i) => {
      y -= drawn.above;
      if (y - reachOf(lines, i) < FOOT) newPage();
      for (const run of drawn.texts) {
        page.drawText(run.text, {
          x: LEFT + run.x,
          y,
          size: run.size,
          font: fontFor(run),
          color: drawn.heading ? headingColor : color,
        });
      }
      if (drawn.rule) {
        const under = y - drawn.height * 0.32;
        const from = LEFT + drawn.rule.x;
        page.drawLine({
          start: { x: from, y: under },
          end: { x: from + drawn.rule.width, y: under },
          thickness: 0.5,
          color: borderColor,
        });
      }
      y -= drawn.height;
    });
  };

  // ── Branded cover ─────────────────────────────────────────────────
  drawShell();
  if (logo) page.drawImage(logo.image, { x: LEFT, y: 760 - logo.size.height, ...logo.size });
  y = logo ? 760 - logo.size.height - 30 : 740;
  draw([heading(0, 'Record of Advice')]);
  y -= 4;
  for (const text of openingLines(compilation)) {
    draw([line({ text })], { size: 11, color: mutedColor });
  }
  y -= 10;

  draw(documentBlocks(compilation));
  return await pdfDoc.save();
}

/** The firm's logo and the size it is drawn in, in its own shape; nothing if it cannot be read. */
async function embedLogo(
  doc: PDFDocument,
  { logo }: RoABrandKit,
): Promise<{ image: PDFImage; size: { width: number; height: number } } | undefined> {
  if (!logo) return undefined;
  try {
    const image =
      logo.format === 'jpeg' ? await doc.embedJpg(logo.bytes) : await doc.embedPng(logo.bytes);
    const scale = Math.min(150 / image.width, 60 / image.height, 1);
    return { image, size: { width: image.width * scale, height: image.height * scale } };
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// DOCX
// ---------------------------------------------------------------------------

/** Between the margins of an A4 page, in twentieths of a point like all of Word's lengths. */
const PAGE_WIDTH = 9026;
/** How far a point of a list, or a quote, is set in. */
const STEP = 360;

const HEADINGS = [
  { heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 80 } },
  { heading: HeadingLevel.HEADING_2, spacing: { before: 160, after: 60 } },
  { heading: HeadingLevel.HEADING_3, spacing: { before: 120, after: 60 } },
];

const SIDES = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
} as const;

const docxRuns = (spans: readonly Span[], look: { bold?: boolean; color?: string } = {}) =>
  spans.flatMap(({ text, bold, italic }) =>
    text.split('\n').map(
      (line, i) =>
        new TextRun({
          text: line,
          bold: bold || look.bold || undefined,
          italics: italic,
          color: look.color,
          break: i > 0 ? 1 : undefined,
        }),
    ),
  );

function docxTable(
  { head, rows, align }: Extract<MarkdownBlock, { kind: 'table' }>,
  brand: RoABrandKit,
  left: number,
): Table {
  const all = [head, ...rows];
  const lengthOf = (cell: readonly Span[]) =>
    Math.max(
      ...cell
        .map(({ text }) => text)
        .join('')
        .split('\n')
        .map((line) => line.length),
    );
  const MARGIN = 100;
  const widths = shareOut(
    head.map(
      (_, column) => Math.max(...all.map((row) => lengthOf(row[column]))) * 120 + 2 * MARGIN,
    ),
    PAGE_WIDTH - left,
  ).map(Math.floor);
  const thin = { style: BorderStyle.SINGLE, size: 4, color: brand.border.hex };
  const none = { style: BorderStyle.NONE, size: 0, color: 'auto' };
  return new Table({
    columnWidths: widths,
    width: { size: widths.reduce((sum, width) => sum + width, 0), type: WidthType.DXA },
    indent: { size: left, type: WidthType.DXA },
    borders: {
      top: none,
      bottom: thin,
      left: none,
      right: none,
      insideHorizontal: thin,
      insideVertical: none,
    },
    rows: all.map(
      (row, i) =>
        new TableRow({
          tableHeader: i === 0,
          children: row.map(
            (spans, column) =>
              new TableCell({
                width: { size: widths[column], type: WidthType.DXA },
                margins: { top: 50, bottom: 50, left: MARGIN, right: MARGIN },
                children: [
                  new Paragraph({
                    alignment: SIDES[align[column]],
                    children: docxRuns(spans, { bold: i === 0 }),
                  }),
                ],
              }),
          ),
        }),
    ),
  });
}

function docxBlocks(
  blocks: readonly MarkdownBlock[],
  brand: RoABrandKit,
  left = 0,
): Array<Paragraph | Table> {
  const indent = { left };
  return blocks.flatMap((block): Array<Paragraph | Table> => {
    switch (block.kind) {
      case 'heading':
        return [
          new Paragraph({
            ...(HEADINGS[block.level - 1] ?? HEADINGS[HEADINGS.length - 1]),
            children: docxRuns(block.spans, { bold: true, color: brand.heading.hex }),
            keepNext: true,
            indent,
          }),
        ];
      case 'text':
        return [new Paragraph({ children: docxRuns(block.spans), spacing: { after: 60 }, indent })];
      case 'item': {
        const drawn = {
          indent: { left: left + STEP * (block.depth + 1), hanging: STEP },
          children: docxRuns(block.spans),
        };
        if (block.done === undefined && block.number === undefined) {
          return [new Paragraph({ ...drawn, bullet: { level: Math.min(block.depth, 8) } })];
        }
        const mark =
          block.done === undefined
            ? new TextRun({ children: [`${block.number}.`, new Tab()] })
            : // The signs and the font of Word's own tick boxes.
              new TextRun({ children: [block.done ? '☒' : '☐', new Tab()], font: 'MS Gothic' });
        return [new Paragraph({ ...drawn, children: [mark, ...drawn.children] })];
      }
      case 'quote':
        return docxBlocks(block.blocks, brand, left + STEP);
      case 'table':
        // Word joins two tables with nothing between them.
        return [docxTable(block, brand, left), new Paragraph({ spacing: { after: 60 } })];
      case 'code':
        return [
          new Paragraph({
            children: docxRuns([{ text: block.text }]),
            indent: { left: left + STEP },
          }),
        ];
      case 'rule':
        return [new Paragraph({ thematicBreak: true, spacing: { after: 120 } })];
      case 'gap':
        return [];
    }
  });
}

export async function createCanonicalRoADocx(
  compilation: RoACompiledOutput,
  brand?: RoABrandKit,
): Promise<Uint8Array> {
  const kit = brand || (await getRoABrandKit());
  const logo = await embedLogo(await PDFDocument.create(), kit);
  const inMuted = (text: string) => new TextRun({ text, color: kit.muted.hex });

  const cover = [
    ...(logo && kit.logo
      ? [
          new Paragraph({
            children: [
              new ImageRun({
                type: kit.logo.format === 'jpeg' ? 'jpg' : 'png',
                data: kit.logo.bytes,
                transformation: logo.size,
              }),
            ],
          }),
        ]
      : []),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [new TextRun({ text: 'Record of Advice', bold: true, color: kit.heading.hex })],
    }),
    ...openingLines(compilation).map(
      (text, i, all) =>
        new Paragraph({
          children: [inMuted(text)],
          spacing: { after: i === all.length - 1 ? 240 : 0 },
        }),
    ),
  ];

  const small = { size: 16, color: kit.muted.hex };
  const doc = new Document({
    // As the PDF: Helvetica's twin, in the same size.
    styles: { default: { document: { run: { font: 'Arial', size: 20 } } } },
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${kit.entityName} — Record of Advice`,
                    bold: true,
                    size: 16,
                    color: kit.heading.hex,
                  }),
                  new TextRun({
                    children: [new Tab(), standing(compilation)],
                    ...small,
                    bold: true,
                  }),
                ],
                tabStops: [{ type: TabStopType.RIGHT, position: PAGE_WIDTH }],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: 'Page ', ...small }),
                  new TextRun({ children: [PageNumber.CURRENT], ...small }),
                  new TextRun({ text: ' of ', ...small }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], ...small }),
                ],
              }),
            ],
          }),
        },
        children: [...cover, ...docxBlocks(documentBlocks(compilation), kit)],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  return buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
}
