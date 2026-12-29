/**
 * Block converters for the letter .docx export: turns each FormBlock into
 * docx Paragraphs/Tables. Moved verbatim from letterDocxExport.ts.
 */
import {
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  BorderStyle,
  WidthType,
  convertMillimetersToTwip,
} from 'docx';
import { gridAnswerKey } from '@/shared/forms/answerKeys';
import { withDetails, type Known } from '@/shared/forms/blockDetails';
import { sectionShown } from '@/shared/forms/blockVisibility';
import type { FieldGridItem, FormBlock } from '../builder/types';
import { htmlToParagraphs } from './letterDocxHtml';
import {
  NW_PURPLE,
  TEXT_DARK,
  TEXT_MUTED,
  TEXT_LIGHT,
  BORDER_COLOR,
  NO_BORDERS,
} from './letterDocxTheme';

/** A detail as a cell shows it, or nothing. */
const wordsOf = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

export function convertBlock(
  stored: FormBlock,
  fontSize: number,
  lineHeight?: number,
  known: Known = () => undefined,
): (Paragraph | Table)[] {
  const block = withDetails(stored, known);
  const elements: (Paragraph | Table)[] = [];

  switch (block.type) {
    case 'section_header': {
      const { number, title } = block.data as { number?: string; title?: string };
      elements.push(
        new Paragraph({
          children: [
            ...(number
              ? [
                  new TextRun({
                    text: `${number} `,
                    bold: true,
                    size: (fontSize + 2) * 2,
                    color: NW_PURPLE,
                    font: 'Calibri',
                  }),
                ]
              : []),
            new TextRun({
              text: (title || '').toUpperCase(),
              bold: true,
              size: (fontSize + 2) * 2,
              color: TEXT_DARK,
              font: 'Calibri',
            }),
          ],
          spacing: { before: 300, after: 150 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR, space: 4 },
          },
        }),
      );
      break;
    }

    case 'text': {
      const content = (block.data as { content?: string }).content || '';
      elements.push(...htmlToParagraphs(content, fontSize, lineHeight));
      break;
    }

    case 'field_grid': {
      const { columns = 2, fields = [] } = block.data as {
        columns?: number;
        fields?: (FieldGridItem & { value?: string })[];
      };
      // Render as a two-column table of label: value pairs
      const rows: TableRow[] = [];
      for (let i = 0; i < fields.length; i += columns) {
        const cells: TableCell[] = [];
        for (let j = 0; j < columns; j++) {
          const field = fields[i + j];
          const answer =
            field && wordsOf(known(gridAnswerKey(block.id, field, i + j)) ?? field.value);
          cells.push(
            new TableCell({
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: field ? `${field.label || ''}: ` : '',
                      bold: true,
                      size: fontSize * 2,
                      font: 'Calibri',
                      color: TEXT_MUTED,
                    }),
                    new TextRun({
                      text: field ? answer || '______________________' : '',
                      size: fontSize * 2,
                      font: 'Calibri',
                      color: TEXT_DARK,
                    }),
                  ],
                  spacing: { after: 60 },
                }),
              ],
              borders: NO_BORDERS,
              width: { size: Math.floor(100 / columns), type: WidthType.PERCENTAGE },
            }),
          );
        }
        rows.push(new TableRow({ children: cells }));
      }
      if (rows.length > 0) {
        elements.push(
          new Table({
            rows,
            width: { size: 100, type: WidthType.PERCENTAGE },
          }),
        );
        elements.push(new Paragraph({ spacing: { after: 100 } }));
      }
      break;
    }

    case 'table': {
      const {
        hasColumnHeaders,
        hasRowHeaders,
        columnHeaders = [],
        rowHeaders = [],
        rows: tableRows = [],
      } = block.data as {
        hasColumnHeaders?: boolean;
        hasRowHeaders?: boolean;
        columnHeaders?: string[];
        rowHeaders?: string[];
        rows?: { id: string; cells: { type: string; value?: string }[] }[];
      };

      const cellOf = (text: string, heading = false) =>
        new TableCell({
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text,
                  bold: heading,
                  size: fontSize * 2,
                  font: 'Calibri',
                  color: TEXT_DARK,
                }),
              ],
            }),
          ],
          shading: heading ? { fill: 'F3F4F6' } : undefined,
        });
      const docxRows: TableRow[] = [];

      if (hasColumnHeaders && columnHeaders.length > 0) {
        docxRows.push(
          new TableRow({
            tableHeader: true,
            children: [...(hasRowHeaders ? [''] : []), ...columnHeaders].map((header) =>
              cellOf(header, true),
            ),
          }),
        );
      }

      tableRows.forEach((row, index) => {
        docxRows.push(
          new TableRow({
            children: [
              ...(hasRowHeaders ? [cellOf(rowHeaders[index] || `Row ${index + 1}`, true)] : []),
              ...row.cells.map(({ type, value = '' }) =>
                cellOf(type === 'field' ? wordsOf(known(value)) : value),
              ),
            ],
          }),
        );
      });

      if (docxRows.length > 0) {
        elements.push(
          new Table({
            rows: docxRows,
            width: { size: 100, type: WidthType.PERCENTAGE },
          }),
        );
        elements.push(new Paragraph({ spacing: { after: 150 } }));
      }
      break;
    }

    case 'signature': {
      const { signatories = [], showDate = true } = block.data as {
        signatories?: { label?: string; key?: string }[];
        showDate?: boolean;
      };
      elements.push(new Paragraph({ spacing: { before: 400 } }));

      signatories.forEach((sig) => {
        elements.push(
          new Paragraph({
            children: [
              new TextRun({
                text: '_'.repeat(40),
                size: fontSize * 2,
                font: 'Calibri',
                color: TEXT_MUTED,
              }),
            ],
            spacing: { before: 300, after: 40 },
          }),
        );
        if (sig.label) {
          elements.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: sig.label,
                  size: (fontSize - 1) * 2,
                  font: 'Calibri',
                  color: TEXT_MUTED,
                }),
              ],
              spacing: { after: showDate ? 40 : 100 },
            }),
          );
        }
        if (showDate) {
          elements.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: 'Date: _____________________',
                  size: (fontSize - 1) * 2,
                  font: 'Calibri',
                  color: TEXT_MUTED,
                }),
              ],
              spacing: { after: 100 },
            }),
          );
        }
      });
      break;
    }

    case 'fine_print': {
      const content = (block.data as { content?: string }).content || '';
      elements.push(...htmlToParagraphs(content, Math.max(fontSize - 2, 7), lineHeight));
      break;
    }

    case 'smart_clause': {
      const { clauseNumber, title, content } = block.data as {
        clauseNumber?: string;
        title?: string;
        content?: string;
      };
      const heading = [clauseNumber, title].filter(Boolean).join(' ');
      if (heading) {
        elements.push(
          new Paragraph({
            children: [
              new TextRun({
                text: heading,
                bold: true,
                size: fontSize * 2,
                font: 'Calibri',
                color: TEXT_DARK,
              }),
            ],
            spacing: { before: 100, after: 40 },
            keepNext: true,
          }),
        );
      }
      elements.push(...htmlToParagraphs(content || '', fontSize, lineHeight));
      break;
    }

    case 'container': {
      if (!sectionShown(block.data, known)) break;
      for (const nested of (block.data as { blocks?: FormBlock[] }).blocks ?? []) {
        elements.push(...convertBlock(nested, fontSize, lineHeight, known));
      }
      break;
    }

    case 'clause_initial': {
      const { text, initialLabel } = block.data as { text?: string; initialLabel?: string };
      for (const line of [text, `${initialLabel || 'Initial'}: ${'_'.repeat(12)}`]) {
        elements.push(
          new Paragraph({
            children: [
              new TextRun({ text: line, size: fontSize * 2, font: 'Calibri', color: TEXT_DARK }),
            ],
            spacing: { after: 100 },
          }),
        );
      }
      break;
    }

    case 'spacer': {
      elements.push(new Paragraph({ spacing: { before: 200, after: 200 } }));
      break;
    }

    case 'page_break': {
      elements.push(new Paragraph({ pageBreakBefore: true }));
      break;
    }

    case 'instructional_callout': {
      elements.push(
        new Paragraph({
          children: [
            new TextRun({
              text: wordsOf(block.data.text),
              italics: true,
              size: fontSize * 2,
              font: 'Calibri',
              color: TEXT_MUTED,
            }),
          ],
          spacing: { before: 100, after: 100 },
          indent: { left: convertMillimetersToTwip(3) },
          border: {
            left: { style: BorderStyle.SINGLE, size: 3, color: NW_PURPLE, space: 8 },
          },
        }),
      );
      break;
    }

    default: {
      // For unsupported block types, render a placeholder
      const blockLabel = block.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      elements.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `[${blockLabel}]`,
              italics: true,
              size: fontSize * 2,
              font: 'Calibri',
              color: TEXT_LIGHT,
            }),
          ],
          spacing: { after: 100 },
        }),
      );
    }
  }

  return elements;
}
