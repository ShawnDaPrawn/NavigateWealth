/**
 * Submission PDF Generator (Isolated Module)
 *
 * Extracted from SubmissionDetailModal to isolate the pdf-lib dependency
 * into its own dynamic chunk. This prevents pdf-lib resolution failures
 * from breaking the entire submissions module chunk.
 *
 * Uses pdf-lib with the Navigate Wealth branded template (same as
 * esign-certificates.ts): purple header band, bordered section headings,
 * form-row layout with table borders, proper multi-page pagination,
 * and branded footer.
 *
 * This file is loaded via dynamic import:
 *   const { downloadSubmissionAsPdf } = await import('./submission-pdf-generator');
 */

import type { Submission } from '../types';
import { phoneOf, submissionFields } from '../submissionFields';
import {
  SUBMISSION_STATUS_CONFIG,
  SUBMISSION_TYPE_CONFIG,
  SOURCE_CHANNEL_LABELS,
} from '../constants';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';
import { loadBrandLogoPng } from '@/shared/brand/loadBrandLogo';
import { quoteSections } from '@/shared/quotes/quoteDetails';
import { takesAnyText } from '@/shared/formatting/pdfLetters';
import { wrapText } from './submission-pdf-text';

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleString('en-ZA', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

// ── Main PDF Generator ────────────────────────────────────────────────────────

export async function downloadSubmissionAsPdf(submission: Submission): Promise<void> {
  const { PDFDocument, rgb, StandardFonts } = await import('pdf-lib');

  const pdfDoc = await PDFDocument.create();
  const font = takesAnyText(await pdfDoc.embedFont(StandardFonts.Helvetica));
  const boldFont = takesAnyText(await pdfDoc.embedFont(StandardFonts.HelveticaBold));
  const italicFont = takesAnyText(await pdfDoc.embedFont(StandardFonts.HelveticaOblique));

  const typeCfg = SUBMISSION_TYPE_CONFIG[submission.type];
  const statusCfg = SUBMISSION_STATUS_CONFIG[submission.status];

  // ── Page constants (A4 portrait: 595 x 842 points) — matches esign template
  const PAGE_W = 595;
  const PAGE_H = 842;
  const MARGIN = 50;
  const CONTENT_W = PAGE_W - MARGIN * 2; // 495pt usable width
  const HEADER_H = 65; // Branded header band
  const FOOTER_ZONE = 70; // Reserved footer space
  const FOOTER_LINE_Y = FOOTER_ZONE + 2;
  const FOOTER_TEXT_Y = FOOTER_ZONE - 15;
  const CONTENT_TOP = PAGE_H - HEADER_H - 24;
  const MIN_CONTENT_Y = FOOTER_ZONE + 15;
  /** What fits on one page. A longer text goes on over the next. */
  const PAGE_LINES = 48;

  // ── Brand colours (identical to esign-certificates.ts) ────────────
  const PURPLE = rgb(109 / 255, 40 / 255, 217 / 255);
  const PURPLE_LIGHT = rgb(139 / 255, 92 / 255, 246 / 255);
  /** The header band: the brand ink, which the reversed logo sits on. */
  const INK = rgb(13 / 255, 22 / 255, 38 / 255);
  const logoPng = await loadBrandLogoPng('dark');
  const logo = logoPng ? await pdfDoc.embedPng(logoPng.bytes).catch(() => null) : null;
  const LOGO_H = 15;
  const TEXT_COLOR = rgb(17 / 255, 24 / 255, 39 / 255);
  const MUTED = rgb(107 / 255, 114 / 255, 128 / 255);
  const LINE_COLOR = rgb(0.82, 0.82, 0.82);
  const WHITE = rgb(1, 1, 1);
  const SECTION_BG = rgb(0.975, 0.975, 0.985);
  const TABLE_BORDER = rgb(0.85, 0.85, 0.88);
  const AMBER_BG = rgb(254 / 255, 243 / 255, 199 / 255);
  const AMBER_BORDER = rgb(251 / 255, 191 / 255, 36 / 255);
  const AMBER_TEXT = rgb(146 / 255, 64 / 255, 14 / 255);
  const NOTES_BG = rgb(0.96, 0.96, 0.97);

  // ── Page management ────────────────────────────────────────────────
  type PDFPage = ReturnType<typeof pdfDoc.addPage>;
  const pages: PDFPage[] = [];
  let currentPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  pages.push(currentPage);
  let y = CONTENT_TOP;

  // ── Drawing primitives (from system standard) ──────────────────────

  const drawHeader = (page: PDFPage) => {
    // Ink header band, which the reversed logo sits on
    page.drawRectangle({
      x: 0,
      y: PAGE_H - HEADER_H,
      width: PAGE_W,
      height: HEADER_H,
      color: INK,
    });
    // Accent line at bottom of header
    page.drawRectangle({
      x: 0,
      y: PAGE_H - HEADER_H,
      width: PAGE_W,
      height: 2,
      color: PURPLE_LIGHT,
    });
    if (logo) {
      page.drawImage(logo, {
        x: MARGIN,
        y: PAGE_H - 30,
        width: LOGO_H * BRAND_LOGO.aspect,
        height: LOGO_H,
      });
    } else {
      page.drawText('Navigate Wealth', {
        x: MARGIN,
        y: PAGE_H - 28,
        size: 16,
        font: boldFont,
        color: WHITE,
      });
    }
    // Subtitle — dynamic based on submission type
    page.drawText(`${typeCfg.label} — Submission Report`, {
      x: MARGIN,
      y: PAGE_H - 48,
      size: 10,
      font,
      color: rgb(0.88, 0.88, 0.95),
    });
    // FSP number
    page.drawText('FSP 54606', {
      x: MARGIN,
      y: PAGE_H - 60,
      size: 7,
      font,
      color: rgb(0.75, 0.75, 0.85),
    });
    // Date on the right
    const dateStr = formatDate(submission.submittedAt);
    page.drawText(dateStr, {
      x: PAGE_W - MARGIN - font.widthOfTextAtSize(dateStr, 8),
      y: PAGE_H - 28,
      size: 8,
      font,
      color: rgb(0.8, 0.8, 0.9),
    });
  };

  const drawFooter = (page: PDFPage, pageNum: number, totalPages: number) => {
    page.drawLine({
      start: { x: MARGIN, y: FOOTER_LINE_Y },
      end: { x: PAGE_W - MARGIN, y: FOOTER_LINE_Y },
      thickness: 0.5,
      color: LINE_COLOR,
    });
    page.drawText(
      'Navigate Wealth  |  FSP 54606  |  info@navigatewealth.co  |  (+27) 12-667-2505',
      { x: MARGIN, y: FOOTER_TEXT_Y, size: 6.5, font: italicFont, color: MUTED },
    );
    page.drawText(
      'First Floor, Milestone Place Block A, 25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157',
      { x: MARGIN, y: FOOTER_TEXT_Y - 10, size: 6, font: italicFont, color: MUTED },
    );
    const pageText = `Page ${pageNum} of ${totalPages}`;
    page.drawText(pageText, {
      x: PAGE_W - MARGIN - font.widthOfTextAtSize(pageText, 7),
      y: FOOTER_TEXT_Y,
      size: 7,
      font,
      color: MUTED,
    });
  };

  const ensureSpace = (needed: number): number => {
    if (y - needed < MIN_CONTENT_Y) {
      currentPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
      pages.push(currentPage);
      drawHeader(currentPage);
      y = CONTENT_TOP;
    }
    return y;
  };

  const sectionHeading = (title: string) => {
    const headingH = 26;
    y = ensureSpace(headingH + 10);
    y -= 6;

    currentPage.drawRectangle({
      x: MARGIN,
      y: y - headingH + 8,
      width: CONTENT_W,
      height: headingH,
      color: PURPLE,
      borderColor: PURPLE,
      borderWidth: 0,
    });
    currentPage.drawText(title, {
      x: MARGIN + 10,
      y: y - headingH + 16,
      size: 9.5,
      font: boldFont,
      color: WHITE,
    });
    y -= headingH + 4;
  };

  const formRow = (
    label: string,
    value: string | string[],
    options?: { isLast?: boolean; labelWidth?: number; valueBold?: boolean },
  ) => {
    const labelW = options?.labelWidth ?? 140;
    const valueMaxW = CONTENT_W - labelW - 25;
    const valueFont = options?.valueBold ? boldFont : font;
    const lines = Array.isArray(value)
      ? value
      : wrapText(value || '\u2014', 8.5, valueFont, valueMaxW);
    const valueLines = lines.slice(0, PAGE_LINES);
    const labelLines = wrapText(label, 8, boldFont, labelW - 10).slice(0, PAGE_LINES);
    const rowH = Math.max(valueLines.length, labelLines.length) * 12 + 6;

    y = ensureSpace(rowH + 2);

    // Row background
    currentPage.drawRectangle({
      x: MARGIN,
      y: y - rowH + 4,
      width: CONTENT_W,
      height: rowH,
      color: SECTION_BG,
    });

    // Left & right borders
    currentPage.drawLine({
      start: { x: MARGIN, y: y + 4 },
      end: { x: MARGIN, y: y - rowH + 4 },
      thickness: 0.5,
      color: TABLE_BORDER,
    });
    currentPage.drawLine({
      start: { x: MARGIN + CONTENT_W, y: y + 4 },
      end: { x: MARGIN + CONTENT_W, y: y - rowH + 4 },
      thickness: 0.5,
      color: TABLE_BORDER,
    });

    // Bottom border
    currentPage.drawLine({
      start: { x: MARGIN, y: y - rowH + 4 },
      end: { x: MARGIN + CONTENT_W, y: y - rowH + 4 },
      thickness: 0.5,
      color: options?.isLast ? TABLE_BORDER : LINE_COLOR,
    });

    // Label
    labelLines.forEach((line, i) => {
      currentPage.drawText(line, {
        x: MARGIN + 10,
        y: y - 6 - i * 12,
        size: 8,
        font: boldFont,
        color: MUTED,
      });
    });

    // Value (potentially multi-line)
    valueLines.forEach((line, i) => {
      currentPage.drawText(line, {
        x: MARGIN + labelW + 10,
        y: y - 6 - i * 12,
        size: 8.5,
        font: valueFont,
        color: TEXT_COLOR,
      });
    });

    y -= rowH;
    if (lines.length > PAGE_LINES) formRow('', lines.slice(PAGE_LINES), options);
  };

  /** A muted row with the name of what follows, kept on the page of its first line. */
  const subHeading = (title: string) => {
    y = ensureSpace(44);
    y -= 2;
    const subH = 20;
    currentPage.drawRectangle({
      x: MARGIN,
      y: y - subH + 4,
      width: CONTENT_W,
      height: subH,
      color: rgb(0.94, 0.94, 0.96),
      borderColor: TABLE_BORDER,
      borderWidth: 0.5,
    });
    currentPage.drawText(title.toUpperCase(), {
      x: MARGIN + 10,
      y: y - subH + 12,
      size: 7.5,
      font: boldFont,
      color: MUTED,
    });
    y -= subH;
  };

  // ── Draw header on first page ──────────────────────────────────────
  drawHeader(currentPage);

  // ── TITLE ROW — submitter name + status ────────────────────────────
  y = ensureSpace(40);
  currentPage.drawText(submission.submitterName || 'Unknown', {
    x: MARGIN,
    y,
    size: 14,
    font: boldFont,
    color: TEXT_COLOR,
  });
  const statusLabel = `Status: ${statusCfg.label}`;
  currentPage.drawText(statusLabel, {
    x: PAGE_W - MARGIN - font.widthOfTextAtSize(statusLabel, 9),
    y: y + 2,
    size: 9,
    font,
    color: MUTED,
  });
  y -= 24;

  // ── CONTACT DETAILS section ────────────────────────────────────────
  sectionHeading('CONTACT DETAILS');
  if (submission.submitterName) formRow('Name', submission.submitterName, { valueBold: true });
  if (submission.submitterEmail) formRow('Email', submission.submitterEmail);
  const phone = phoneOf(submission.payload);
  if (phone) formRow('Phone', phone);
  formRow('Source', SOURCE_CHANNEL_LABELS[submission.sourceChannel] ?? submission.sourceChannel);
  formRow('Submitted', formatDate(submission.submittedAt));
  formRow('Submission ID', submission.id, { isLast: true });

  y -= 16;

  // ── SUBMISSION DETAILS section ─────────────────────────────────────
  sectionHeading('SUBMISSION DETAILS');

  const facts = submissionFields(submission, { inDownload: true });
  const answers = quoteSections(submission.payload.productDetails);
  const formRows = (rows: { label: string; value: string }[]) =>
    rows.forEach(({ label, value }, i) => formRow(label, value, { isLast: i === rows.length - 1 }));
  if (facts.length + answers.length === 0) {
    y = ensureSpace(20);
    currentPage.drawText('No submission fields recorded.', {
      x: MARGIN,
      y,
      size: 9,
      font: italicFont,
      color: MUTED,
    });
    y -= 18;
  }
  formRows(facts);
  answers.forEach(({ title, rows }) => {
    subHeading(title);
    formRows(rows);
  });

  // ── INTERNAL NOTES section ─────────────────────────────────────────
  const notesBox = (noteLines: string[]) => {
    const notesH = noteLines.length * 13 + 14;
    y = ensureSpace(notesH + 4);

    // Notes box with left accent bar
    currentPage.drawRectangle({
      x: MARGIN,
      y: y - notesH + 4,
      width: CONTENT_W,
      height: notesH,
      color: NOTES_BG,
    });
    currentPage.drawRectangle({
      x: MARGIN,
      y: y - notesH + 4,
      width: 3,
      height: notesH,
      color: PURPLE,
    });
    // Border
    currentPage.drawLine({
      start: { x: MARGIN, y: y + 4 },
      end: { x: MARGIN + CONTENT_W, y: y + 4 },
      thickness: 0.5,
      color: TABLE_BORDER,
    });
    currentPage.drawLine({
      start: { x: MARGIN, y: y - notesH + 4 },
      end: { x: MARGIN + CONTENT_W, y: y - notesH + 4 },
      thickness: 0.5,
      color: TABLE_BORDER,
    });
    currentPage.drawLine({
      start: { x: MARGIN + CONTENT_W, y: y + 4 },
      end: { x: MARGIN + CONTENT_W, y: y - notesH + 4 },
      thickness: 0.5,
      color: TABLE_BORDER,
    });

    noteLines.forEach((line, i) => {
      currentPage.drawText(line, {
        x: MARGIN + 14,
        y: y - 6 - i * 13,
        size: 8.5,
        font,
        color: TEXT_COLOR,
      });
    });
    y -= notesH;
  };
  if (submission.notes) {
    y -= 16;
    sectionHeading('INTERNAL NOTES');
    const lines = wrapText(submission.notes, 8.5, font, CONTENT_W - 30);
    for (let from = 0; from < lines.length; from += PAGE_LINES) {
      notesBox(lines.slice(from, from + PAGE_LINES));
    }
  }

  // ── ACTION REQUIRED BANNER ─────────────────────────────────────────
  y -= 16;
  const bannerH = 28;
  y = ensureSpace(bannerH + 8);

  currentPage.drawRectangle({
    x: MARGIN,
    y: y - bannerH + 4,
    width: CONTENT_W,
    height: bannerH,
    color: AMBER_BG,
    borderColor: AMBER_BORDER,
    borderWidth: 0.5,
  });
  currentPage.drawText('Action Required: Please respond to this enquiry within 24 hours.', {
    x: MARGIN + 14,
    y: y - bannerH + 14,
    size: 8.5,
    font: boldFont,
    color: AMBER_TEXT,
  });

  // ── Draw footers on all pages ──────────────────────────────────────
  const totalPages = pages.length;
  pages.forEach((page, idx) => {
    drawFooter(page, idx + 1, totalPages);
  });

  // ── Save and trigger download ──────────────────────────────────────
  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeSubmitter = (submission.submitterName || 'Unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeType = typeCfg.shortLabel;
  a.download = `Navigate_Wealth_${safeType}_${safeSubmitter}_${new Date().toISOString().slice(0, 10)}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
