/**
 * PDF of a will the AI interview drafted, from the text it wrote. jsPDF is
 * imported dynamically so the library stays out of the main bundle until an
 * adviser downloads.
 */
import type { jsPDF } from 'jspdf';
import { navigateWealthPdfSaveFileName } from '../../../../../../utils/pdfPrintTitle';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';
import { loadBrandLogoDataUrl } from '@/shared/brand/loadBrandLogo';
import { readMarkdown } from '@/shared/formatting/markdown';
import { drawsAnyText, pdfLetters } from '@/shared/formatting/pdfLetters';
import { drawnWidth, layOutMarkdown, reachOf } from '@/shared/formatting/textLayout';

const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const MARGIN = 20;
const RIGHT = PAGE_WIDTH - MARGIN;
const TOP = 25;
const BOTTOM = PAGE_HEIGHT - 25;

const INK = [17, 24, 39] as const;
const QUIET = [107, 114, 128] as const;
const HAIRLINE = [229, 231, 235] as const;

/** Resolves once the file has been handed to the browser. */
export async function generateTextPdf(willText: string, clientName: string): Promise<void> {
  const [{ default: JsPdf }, logo] = await Promise.all([
    import('jspdf'),
    loadBrandLogoDataUrl('light'),
  ]);
  buildWillTextPdf(JsPdf, willText, clientName, logo).save(
    navigateWealthPdfSaveFileName(
      clientName.trim()
        ? `Last Will and Testament - ${clientName.trim()}`
        : 'Last Will and Testament',
    ),
  );
}

export function buildWillTextPdf(
  JsPdf: typeof jsPDF,
  willText: string,
  clientName: string,
  logo: string | null,
): jsPDF {
  const doc = drawsAnyText(new JsPdf({ orientation: 'portrait', unit: 'mm', format: 'a4' }));
  const title = `${clientName} Last Will & Testament`;
  const look = ({ size, bold, italic }: { size: number; bold?: boolean; italic?: boolean }) => {
    doc.setFont('helvetica', `${bold ? 'bold' : ''}${italic ? 'italic' : ''}` || 'normal');
    doc.setFontSize(size);
  };

  drawHeader(doc, logo);

  let y = 24;
  look({ size: 16, bold: true });
  doc.setTextColor(...INK);
  for (const line of doc.splitTextToSize(pdfLetters(title.toUpperCase()), RIGHT - MARGIN)) {
    doc.text(line, PAGE_WIDTH / 2, y, { align: 'center' });
    y += 7;
  }
  y += 5;

  const lines = layOutMarkdown(readMarkdown(willText), {
    width: RIGHT - MARGIN,
    size: 10,
    lineHeight: (size) => size * 0.55,
    headingSize: (level) => [13, 11.5, 11][level - 1] ?? 10,
    measure: (text, words) => {
      look(words);
      return drawnWidth(pdfLetters(text), (sign) => doc.getTextWidth(sign));
    },
  });
  lines.forEach((line, i) => {
    y += line.above;
    if (y + reachOf(lines, i) > BOTTOM) {
      drawFooter(doc, title);
      doc.addPage();
      y = TOP;
    }
    doc.setTextColor(...INK);
    for (const words of line.texts) {
      look(words);
      doc.text(words.text, MARGIN + words.x, y);
    }
    if (line.rule) {
      doc.setDrawColor(...HAIRLINE);
      doc.setLineWidth(0.3);
      const under = y + line.height * 0.32;
      doc.line(MARGIN + line.rule.x, under, MARGIN + line.rule.x + line.rule.width, under);
    }
    y += line.height;
  });

  drawFooter(doc, title);
  return doc;
}

function drawHeader(doc: jsPDF, logo: string | null): void {
  doc.setFontSize(8);
  doc.setTextColor(...QUIET);
  let drewLogo = false;
  if (logo) {
    try {
      doc.addImage(logo, 'PNG', MARGIN, 9, 4.2 * BRAND_LOGO.aspect, 4.2, 'nw-logo', 'FAST');
      drewLogo = true;
    } catch {
      // An unreadable image falls back to the name in type.
    }
  }
  if (!drewLogo) doc.text('NAVIGATE WEALTH', MARGIN, 12);
  doc.text('CONFIDENTIAL', RIGHT, 12, { align: 'right' });

  doc.setDrawColor(109, 40, 217);
  doc.setLineWidth(0.8);
  doc.line(MARGIN, 16, RIGHT, 16);
}

function drawFooter(doc: jsPDF, title: string): void {
  doc.setDrawColor(...HAIRLINE);
  doc.setLineWidth(0.3);
  doc.line(MARGIN, PAGE_HEIGHT - 18, RIGHT, PAGE_HEIGHT - 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...QUIET);
  doc.text(title, MARGIN, PAGE_HEIGHT - 13);
  doc.text(`Page ${doc.getNumberOfPages()}`, RIGHT, PAGE_HEIGHT - 13, { align: 'right' });
  doc.text(
    'Prepared by Navigate Wealth. This document requires proper execution to be legally valid.',
    MARGIN,
    PAGE_HEIGHT - 9,
  );
}
