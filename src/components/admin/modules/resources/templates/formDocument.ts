/**
 * The printed form: its logo, page margins and where pages break.
 *
 * The builder canvas, the on-screen preview and the print window all read the
 * same values from here, so what is built is what is printed.
 */

import { BRAND_LOGO } from '@/shared/brand/brandLogo';

/** The primary logo: the True North compass and wordmark, for light paper. */
export const DOCUMENT_LOGO_SRC = BRAND_LOGO.svg.light;

/**
 * The logo's address in full. The print window is a blank document, so a
 * path on its own would depend on the browser passing our address on to it.
 */
export function documentLogoUrl(): string {
  if (typeof window === 'undefined' || !window.location?.origin) return DOCUMENT_LOGO_SRC;
  if (!/^https?:/.test(window.location.origin)) return DOCUMENT_LOGO_SRC;
  return window.location.origin + DOCUMENT_LOGO_SRC;
}

/** A4 margins of a built form, in millimetres. */
export const FORM_PAGE_MM = {
  /** Left and right. */
  side: 12,
  top: 10,
  /** From the bottom edge of the paper to the bottom of the footer. */
  bottom: 6,
  footer: 13,
  /** Bottom edge of the paper to the end of the content: bottom + footer + a 2mm gap. */
  contentBottom: 21,
  /**
   * Logo height on a letter's first page, and in the running head of later
   * pages. The horizontal logo is about 8.2 times as wide as it is high.
   */
  logo: 7,
  runningLogo: 4.2,
  /** Logo height in a form's masthead: about 82mm wide. */
  masthead: 10,
} as const;

/**
 * Styles for a built form's pages, on top of BASE_PDF_CSS. Everything hangs
 * off `.nw-form-page` (the page itself), so a page keeps its margins when the
 * print window or the PDF export lifts it out of the preview.
 */
export const FORM_DOC_CSS = `
    .nw-form-page {
      --margin-top: ${FORM_PAGE_MM.top}mm;
      --margin-left: ${FORM_PAGE_MM.side}mm;
      --margin-right: ${FORM_PAGE_MM.side}mm;
      --margin-bottom: ${FORM_PAGE_MM.bottom}mm;
      --footer-height: ${FORM_PAGE_MM.footer}mm;
      --margin-bottom-with-footer: ${FORM_PAGE_MM.contentBottom}mm;
    }

    .nw-form-page .nw-doc-logo {
      display: block;
      height: ${FORM_PAGE_MM.masthead}mm;
      width: auto;
      max-width: none;
    }

    /* Later pages: a quiet running head so a loose page still says whose it is. */
    .nw-form-page .nw-running-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8mm;
      padding-bottom: 2.5mm;
      margin-bottom: 5mm;
      border-bottom: 1px solid var(--border);
      font-size: 8.5px;
      color: var(--muted);
    }

    .nw-form-page .nw-running-head .nw-doc-logo {
      height: ${FORM_PAGE_MM.runningLogo}mm;
    }

    .nw-form-page .nw-running-title {
      text-align: right;
      font-weight: 600;
      color: #374151;
    }

    /* A field, table, signature or clause is never cut in two, and a heading
       stays with what it introduces. */
    .nw-form-page .nw-form-block {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .nw-form-page .nw-form-block.section,
    .nw-form-page .section-head {
      break-after: avoid;
      page-break-after: avoid;
    }

    .nw-form-page table { break-inside: auto; }
    .nw-form-page tr { break-inside: avoid; page-break-inside: avoid; }

    /* Off-screen copy of the blocks, measured to decide where pages break. */
    .nw-form-measure {
      position: absolute;
      left: -100000px;
      top: 0;
      visibility: hidden;
      pointer-events: none;
    }

    .nw-form-measure .nw-form-page {
      width: var(--a4-w);
      background: #ffffff;
    }

    .nw-form-measure .pdf-content {
      height: auto;
      padding-bottom: 0;
    }

    @media print {
      .nw-form-measure { display: none !important; }
    }
`;

export interface MeasuredBlock {
  id: string;
  type: string;
  /** Height on the page in pixels, including the space above it. 0 when not measured yet. */
  height: number;
}

/**
 * Decide which blocks go on which page.
 *
 * A "page break" block always starts a new page, as it always has. Beyond
 * that, a block that does not fit in what is left of the page moves to the
 * next one whole (blocks are never split), and a section heading left alone at
 * the bottom of a page moves with it. A block taller than a page gets a page
 * to itself.
 *
 * With no measurements (capacity 0) only the explicit breaks apply.
 *
 * @param firstCapacity room for blocks on page one, under the letterhead
 * @param restCapacity room on every later page, under the running head
 * @returns the block ids on each page, in order
 */
export function paginateBlocks(
  blocks: readonly MeasuredBlock[],
  firstCapacity: number,
  restCapacity: number,
): string[][] {
  const pages: MeasuredBlock[][] = [];
  let current: MeasuredBlock[] = [];
  let used = 0;

  for (const block of blocks) {
    if (block.type === 'page_break') {
      pages.push(current);
      current = [];
      used = 0;
      continue;
    }
    const capacity = pages.length === 0 ? firstCapacity : restCapacity;
    if (current.length > 0 && capacity > 0 && used + block.height > capacity) {
      const carried: MeasuredBlock[] = [];
      while (current.length > 1 && current[current.length - 1].type === 'section_header') {
        carried.unshift(current.pop() as MeasuredBlock);
      }
      pages.push(current);
      current = carried;
      used = carried.reduce((sum, b) => sum + b.height, 0);
    }
    current.push(block);
    used += block.height;
  }
  if (current.length > 0) pages.push(current);

  return pages.map((page) => page.map((b) => b.id));
}
