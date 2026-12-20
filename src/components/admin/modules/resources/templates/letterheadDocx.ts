/**
 * The firm's blank letterhead as a Word file, to type a letter on.
 *
 * Page one carries the full letterhead; Word gives the pages after it a small
 * one of their own (a different first page), and numbers every page. The legal
 * version's first header and its footer are the composed letter's own
 * (letterDocxChrome); the words come from letterheadParticulars.ts.
 */
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  Tab,
  Table,
  TableCell,
  TableRow,
  TabStopType,
  TextRun,
  WidthType,
  convertMillimetersToTwip,
} from 'docx';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';
import { loadBrandLogoPng } from '@/shared/brand/loadBrandLogo';
import { buildLetterFooter, buildLetterheadHeader } from './letterDocxChrome';
import {
  BORDER_COLOR,
  MARGIN_BOTTOM_MM,
  MARGIN_LEFT_MM,
  MARGIN_RIGHT_MM,
  MARGIN_TOP_MM,
  NO_BORDERS,
  NW_PURPLE,
  TEXT_DARK,
  TEXT_LIGHT,
  TEXT_MUTED,
} from './letterDocxTheme';
import {
  EVERYDAY_CONTACT,
  EVERYDAY_FOOTER,
  LEGAL_REFERENCES,
  letterheadFileName,
  type LetterheadVersion,
} from './letterheadParticulars';

/** Logo heights, in pixels at 96 dpi: page one (as on a letter), then the pages after. */
const LOGO_PX = 25;
const RUNNING_LOGO_PX = 15;

/** The width between the margins: the page number's tab stop sits at its right edge. */
const TEXT_WIDTH = convertMillimetersToTwip(210 - MARGIN_LEFT_MM - MARGIN_RIGHT_MM);

/** The logo at a height, or the firm's name set in type when it could not load. */
function logoRun(logo: Uint8Array | null | undefined, heightPx: number) {
  return logo
    ? new ImageRun({
        type: 'png',
        data: logo,
        transformation: { width: Math.round(heightPx * BRAND_LOGO.aspect), height: heightPx },
        altText: {
          name: 'Navigate Wealth',
          description: 'Navigate Wealth',
          title: 'Navigate Wealth',
        },
      })
    : new TextRun({
        text: 'Navigate Wealth',
        size: Math.round(heightPx * 1.6),
        font: 'Georgia',
        color: TEXT_DARK,
      });
}

/** Everyday page one: the logo, and how to reach us beside it. */
function everydayHeader(logo?: Uint8Array | null): Header {
  const contact = EVERYDAY_CONTACT.map(
    (line) =>
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [new TextRun({ text: line, size: 17, font: 'Calibri', color: '4B5563' })],
        spacing: { after: 10 },
      }),
  );
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            children: [new Paragraph({ children: [logoRun(logo, LOGO_PX)] })],
            borders: NO_BORDERS,
            width: { size: 55, type: WidthType.PERCENTAGE },
          }),
          new TableCell({
            children: contact,
            borders: NO_BORDERS,
            width: { size: 45, type: WidthType.PERCENTAGE },
          }),
        ],
      }),
    ],
  });
  const rule = new Paragraph({
    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: NW_PURPLE, space: 4 } },
  });
  return new Header({ children: [table, rule] });
}

/** The pages after the first, either version: the logo, small, over a hairline. */
function runningHeader(logo?: Uint8Array | null): Header {
  return new Header({
    children: [
      new Paragraph({
        children: [logoRun(logo, RUNNING_LOGO_PX)],
        border: { bottom: { style: BorderStyle.SINGLE, size: 2, color: BORDER_COLOR, space: 4 } },
      }),
    ],
  });
}

/** Everyday: the registered name, licence and registration, the address, and the page. */
function everydayFooter(): Footer {
  const [firm, address] = EVERYDAY_FOOTER;
  return new Footer({
    children: [
      new Paragraph({
        border: { top: { style: BorderStyle.SINGLE, size: 2, color: BORDER_COLOR, space: 4 } },
        children: [new TextRun({ text: firm, size: 15, font: 'Calibri', color: TEXT_MUTED })],
        spacing: { after: 20 },
      }),
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: TEXT_WIDTH }],
        children: [
          new TextRun({ text: address, size: 15, font: 'Calibri', color: TEXT_LIGHT }),
          new TextRun({
            children: [new Tab(), 'Page '],
            size: 15,
            font: 'Calibri',
            color: TEXT_MUTED,
          }),
          new TextRun({
            children: [PageNumber.CURRENT],
            size: 15,
            font: 'Calibri',
            color: TEXT_MUTED,
          }),
        ],
      }),
    ],
  });
}

/** Legal: a line for each reference, the cursor's place after it set by a tab stop. */
function legalReferences(): Paragraph[] {
  return LEGAL_REFERENCES.map(
    (label, index) =>
      new Paragraph({
        tabStops: [{ type: TabStopType.LEFT, position: convertMillimetersToTwip(22) }],
        children: [
          new TextRun({ text: `${label}:`, bold: true, color: TEXT_MUTED }),
          new TextRun({ children: [new Tab()] }),
        ],
        // Clear of the letterhead's rule, as on the printed sheet.
        spacing: { before: index === 0 ? 240 : 0, after: 120 },
      }),
  );
}

/** The document, built: `logo` is the PNG for light paper, or null to set the name in type. */
export function buildBlankLetterhead(
  version: LetterheadVersion,
  logo?: Uint8Array | null,
): Document {
  const legal = version === 'legal';
  const footer = legal ? buildLetterFooter() : everydayFooter();
  return new Document({
    title: letterheadFileName(version),
    creator: 'Navigate Wealth',
    styles: {
      default: { document: { run: { font: 'Calibri', size: 20, color: TEXT_DARK } } },
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            margin: {
              top: convertMillimetersToTwip(MARGIN_TOP_MM),
              bottom: convertMillimetersToTwip(MARGIN_BOTTOM_MM),
              left: convertMillimetersToTwip(MARGIN_LEFT_MM),
              right: convertMillimetersToTwip(MARGIN_RIGHT_MM),
            },
          },
        },
        headers: {
          first: legal ? buildLetterheadHeader(logo) : everydayHeader(logo),
          default: runningHeader(logo),
        },
        footers: { first: footer, default: legal ? buildLetterFooter() : everydayFooter() },
        children: [
          ...(legal ? legalReferences() : []),
          new Paragraph({ children: [new TextRun('')], spacing: { before: legal ? 240 : 0 } }),
        ],
      },
    ],
  });
}

/** Builds the version's Word file and downloads it. */
export async function downloadBlankLetterhead(version: LetterheadVersion): Promise<void> {
  const logo = await loadBrandLogoPng('light');
  const blob = await Packer.toBlob(buildBlankLetterhead(version, logo?.bytes));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${letterheadFileName(version)}.docx`;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 100);
}
