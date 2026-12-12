/**
 * Letterhead header and compliance footer for the letter .docx export.
 * Moved verbatim from letterDocxExport.ts.
 */
import {
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  Header,
  Footer,
  AlignmentType,
  BorderStyle,
  WidthType,
  PageNumber,
  TabStopPosition,
  TabStopType,
  ImageRun,
} from 'docx';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';
import {
  NW_PURPLE,
  TEXT_DARK,
  TEXT_MUTED,
  TEXT_LIGHT,
  BORDER_COLOR,
  NO_BORDERS,
} from './letterDocxTheme';

// ============================================================================
// LETTERHEAD HEADER — Two-column company header using a table
// ============================================================================

/** The logo's height on the letterhead, in pixels at 96 dpi (about 6.6mm). */
const LOGO_PX_H = 25;

/**
 * The letterhead. `logo` is the PNG of the logo for light paper (see
 * loadBrandLogoPng); without it the firm's name is set in type.
 */
export function buildLetterheadHeader(logo?: Uint8Array | null): Header {
  const brandRuns = logo
    ? [
        new ImageRun({
          type: 'png',
          data: logo,
          transformation: {
            width: Math.round(LOGO_PX_H * BRAND_LOGO.aspect),
            height: LOGO_PX_H,
          },
          altText: {
            name: 'Navigate Wealth',
            description: 'Navigate Wealth',
            title: 'Navigate Wealth',
          },
        }),
      ]
    : [
        new TextRun({
          text: 'Navigate Wealth',
          size: 40,
          font: 'Georgia',
          color: TEXT_DARK,
        }),
      ];
  const headerTable = new Table({
    rows: [
      new TableRow({
        children: [
          // Left column — Brand
          new TableCell({
            children: [
              new Paragraph({
                children: brandRuns,
                spacing: { after: 80 },
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Independent Financial Advisory Services',
                    size: 18,
                    font: 'Calibri',
                    color: TEXT_MUTED,
                  }),
                ],
                spacing: { after: 30 },
              }),
              new Paragraph({
                children: [
                  new TextRun({
                    text: 'Authorised Financial Services Provider \u2014 FSP 54606',
                    size: 16,
                    font: 'Calibri',
                    color: TEXT_MUTED,
                  }),
                ],
              }),
            ],
            borders: NO_BORDERS,
            width: { size: 55, type: WidthType.PERCENTAGE },
            verticalAlign: 'top' as any,
          }),

          // Right column — Contact
          new TableCell({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'Wealthfront (Pty) Ltd',
                    bold: true,
                    size: 17,
                    font: 'Calibri',
                    color: TEXT_DARK,
                  }),
                ],
                spacing: { after: 20 },
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 't/a Navigate Wealth',
                    size: 17,
                    font: 'Calibri',
                    color: '4B5563',
                  }),
                ],
                spacing: { after: 20 },
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'First Floor, Milestone Place Block A',
                    size: 17,
                    font: 'Calibri',
                    color: '4B5563',
                  }),
                ],
                spacing: { after: 10 },
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: '25 Sovereign Drive, Route 21 Business Park',
                    size: 17,
                    font: 'Calibri',
                    color: '4B5563',
                  }),
                ],
                spacing: { after: 10 },
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'Pretoria, 0157',
                    size: 17,
                    font: 'Calibri',
                    color: '4B5563',
                  }),
                ],
                spacing: { after: 30 },
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'Tel: (012) 667 2505',
                    size: 17,
                    font: 'Calibri',
                    color: '4B5563',
                  }),
                ],
                spacing: { after: 10 },
              }),
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: 'Email: info@navigatewealth.co',
                    size: 17,
                    font: 'Calibri',
                    color: '4B5563',
                  }),
                ],
              }),
            ],
            borders: NO_BORDERS,
            width: { size: 45, type: WidthType.PERCENTAGE },
            verticalAlign: 'top' as any,
          }),
        ],
      }),
    ],
    width: { size: 100, type: WidthType.PERCENTAGE },
  });

  // Purple divider line after header table
  const divider = new Paragraph({
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 3, color: NW_PURPLE, space: 4 },
    },
    spacing: { after: 0 },
  });

  return new Header({
    children: [headerTable, divider],
  });
}

// ============================================================================
// FOOTER — Company registration info + page number
// ============================================================================

export function buildLetterFooter(): Footer {
  const divider = new Paragraph({
    border: {
      top: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR, space: 4 },
    },
    spacing: { before: 0, after: 40 },
  });

  const line1 = new Paragraph({
    children: [
      new TextRun({
        text: 'Wealthfront (Pty) Ltd',
        bold: true,
        size: 15,
        font: 'Calibri',
        color: TEXT_MUTED,
      }),
      new TextRun({
        text: ' trading as Navigate Wealth is an Authorised Financial Services Provider \u2013 FSP 54606. Registration Number: 2024/071953/07.',
        size: 15,
        font: 'Calibri',
        color: TEXT_LIGHT,
      }),
    ],
    spacing: { after: 20 },
  });

  const line2 = new Paragraph({
    children: [
      new TextRun({
        text: 'First Floor, Milestone Place Block A, 25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157. Tel: (012) 667 2505 | Email: info@navigatewealth.co',
        size: 15,
        font: 'Calibri',
        color: TEXT_LIGHT,
      }),
      new TextRun({ text: '\t', size: 15 }),
      new TextRun({
        text: 'Page ',
        bold: true,
        size: 15,
        font: 'Calibri',
        color: TEXT_MUTED,
      }),
      new TextRun({
        children: [PageNumber.CURRENT],
        bold: true,
        size: 15,
        font: 'Calibri',
        color: TEXT_MUTED,
      }),
    ],
    spacing: { after: 0 },
    tabStops: [
      {
        type: TabStopType.RIGHT,
        position: TabStopPosition.MAX,
      },
    ],
  });

  return new Footer({
    children: [divider, line1, line2],
  });
}
