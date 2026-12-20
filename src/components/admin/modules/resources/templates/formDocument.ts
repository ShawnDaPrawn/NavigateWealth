/**
 * The printed form: its logo, page margins and where pages break.
 *
 * The builder canvas, the on-screen preview and the print window all read the
 * same values from here, so what is built is what is printed.
 */

import { BRAND_LOGO } from '@/shared/brand/brandLogo';
import type { RowWindow } from './formSplit';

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
      /* The page's own colours: on screen the admin theme sets these names on
         the document for its components (--muted is a background there). */
      --text: #111827;
      --muted: #6b7280;
      --border: #e5e7eb;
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

    /* A row, a field, a signature or a clause is never cut in two, and a
       heading stays with what it introduces. Where a table or text runs over
       a page is decided before printing (paginateBlocks). */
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

/** Where a block that can run over a page may be cut (see `formSplit.ts`). */
export interface BlockSplit {
  /** Height above the first row: a table's heading row, drawn again on each page it continues on. */
  head: number;
  /** Each row's height, in order; they and `head` add up to the block's height. */
  rows: number[];
  /** Rows that must not end a page: a heading in text goes on with what it heads. */
  keepWithNext?: boolean[];
  /**
   * A long tick list set two to a row, whose rows pair other items once it is
   * cut (`renderTwoUpList`): each item's own height, what a row adds to its
   * taller item, and the space under the last row.
   */
  pairs?: { items: number[]; chrome: number; tail: number };
}

export interface MeasuredBlock {
  id: string;
  type: string;
  /** Height on the page in pixels, including the space above it. 0 when not measured yet. */
  height: number;
  /** Present when the block can carry on over the next page. */
  split?: BlockSplit;
}

/** A block, or the rows of it, on one page. */
export interface PagePiece {
  id: string;
  /** Rows `from` up to `to` of a block that runs over a page; absent for the whole block. */
  rows?: RowWindow;
}

interface Placed {
  piece: PagePiece;
  type: string;
  height: number;
}

/** The height of rows `from` up to `to` of a block, under its heading row. */
function partHeight(split: BlockSplit, from: number, to: number): number {
  if (!split.pairs) {
    return split.head + split.rows.slice(from, to).reduce((sum, row) => sum + row, 0);
  }
  // Rows from..to hold items from twice `from`, read down the left side first.
  const { items, chrome, tail } = split.pairs;
  const first = from * 2;
  const last = Math.min(to * 2, items.length);
  const half = Math.ceil((last - first) / 2);
  let height = split.head + (to >= split.rows.length ? tail : 0);
  for (let r = 0; r < half; r += 1) {
    const right = first + r + half;
    height += chrome + Math.max(items[first + r] ?? 0, right < last ? (items[right] ?? 0) : 0);
  }
  return height;
}

/** How many rows, from `from`, fit with the heading row in `room`. */
function rowsThatFit(split: BlockSplit, from: number, room: number): number {
  let count = 0;
  while (from + count < split.rows.length && partHeight(split, from, from + count + 1) <= room) {
    count += 1;
  }
  return count;
}

/**
 * Decide what goes on which page.
 *
 * A "page break" block always starts a new page. Beyond that, a block that
 * does not fit in what is left of a page:
 * - runs over to the next page if it can (a table, tick list, details grid,
 *   repeater or text: see `formSplit.ts`): the rows that fit stay, at least
 *   two of a table's or one paragraph of text, and the rest carry on under
 *   the heading row again; a table's single row is never left to start a page
 *   alone, and a heading in text goes with what follows it;
 * - otherwise moves to the next page whole, and a section heading left alone
 *   at the bottom of the page moves with it. A block taller than a page gets
 *   a page to itself.
 *
 * With no measurements (capacity 0) only the explicit breaks apply.
 *
 * @param firstCapacity room for blocks on page one, under the letterhead
 * @param restCapacity room on every later page, under the running head
 * @returns what is on each page, in order
 */
export function paginateBlocks(
  blocks: readonly MeasuredBlock[],
  firstCapacity: number,
  restCapacity: number,
): PagePiece[][] {
  const pages: PagePiece[][] = [];
  let current: Placed[] = [];
  let used = 0;
  const capacity = () => (pages.length === 0 ? firstCapacity : restCapacity);
  const place = (piece: PagePiece, type: string, height: number) => {
    current.push({ piece, type, height });
    used += height;
  };
  const nextPage = (carryHeadings: boolean) => {
    const carried: Placed[] = [];
    while (
      carryHeadings &&
      current.length > 1 &&
      current[current.length - 1].type === 'section_header'
    ) {
      carried.unshift(current.pop() as Placed);
    }
    pages.push(current.map((placed) => placed.piece));
    current = carried;
    used = carried.reduce((sum, placed) => sum + placed.height, 0);
  };

  const runOver = (block: MeasuredBlock, split: BlockSplit) => {
    const total = split.rows.length;
    // A paragraph may stand alone on a page; a table keeps at least two rows together.
    const isText = block.type === 'text';
    const least = isText ? 1 : 2;
    let from = 0;
    let freshPage = false;
    while (from < total) {
      const left = total - from;
      const fit = rowsThatFit(split, from, capacity() - used);
      if (fit >= left) {
        const rows = from === 0 ? undefined : { from, to: total };
        place(
          { id: block.id, rows },
          block.type,
          from === 0 ? block.height : partHeight(split, from, total),
        );
        return;
      }
      let take = fit;
      // A table leaves at least two rows to carry on; when that would leave
      // fewer than two here, none stay and it moves on whole.
      if (left - take < least) take = left - least < least ? 0 : left - least;
      while (take > 0 && split.keepWithNext?.[from + take - 1]) take -= 1;
      if (take < Math.min(least, left) && !freshPage && current.length > 0) {
        nextPage(true);
        freshPage = true;
        continue;
      }
      if (take < 1) take = Math.max(1, fit);
      place(
        { id: block.id, rows: { from, to: from + take } },
        block.type,
        partHeight(split, from, from + take),
      );
      from += take;
      nextPage(false);
      freshPage = true;
    }
  };

  for (const block of blocks) {
    if (block.type === 'page_break') {
      nextPage(false);
      continue;
    }
    const room = capacity();
    if (room <= 0 || used + block.height <= room) {
      place({ id: block.id }, block.type, block.height);
      continue;
    }
    if (block.split && block.split.rows.length >= 2) {
      runOver(block, block.split);
      continue;
    }
    if (current.length > 0) nextPage(true);
    place({ id: block.id }, block.type, block.height);
  }
  if (current.length > 0) pages.push(current.map((placed) => placed.piece));

  return pages;
}
