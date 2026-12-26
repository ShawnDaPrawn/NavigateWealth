import type { QuotePdfField } from './types.ts';

// Conservative widths in points for the two 10pt Helvetica faces used in
// the attachment. Keep space for wide letters even in an unbroken answer.
function width(char: string): number {
  if (' ilI.,:;!'.includes(char)) return 3.5;
  if ('fjrt-()/'.includes(char)) return 4;
  if (/[a-z0-9]/.test(char) && !'mw'.includes(char)) return 6.2;
  if (/[A-Z]/.test(char) && !'MW'.includes(char)) return 8;
  return 10.5;
}

function wrap(text: string, limit: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = '';
    let used = 0;
    for (const word of paragraph.trim().split(/\s+/)) {
      const wordWidth = Array.from(word).reduce((sum, char) => sum + width(char), 0);
      if (line && used + width(' ') + wordWidth > limit) {
        lines.push(line);
        line = '';
        used = 0;
      }
      if (line) {
        line += ' ';
        used += width(' ');
      }
      for (const char of word) {
        if (used + width(char) > limit) {
          lines.push(line);
          line = '';
          used = 0;
        }
        line += char;
        used += width(char);
      }
    }
    lines.push(line);
  }
  return lines;
}

/** The heading repeats the name and service printed in full in the table.
 * Leave room for the table on every page, even for exceptionally long names. */
export function quoteTitleLines(title: string, contentWidth: number): string[] {
  const lines = wrap(title.replace(/[–—]/g, '-'), (contentWidth * 10) / 16);
  return lines.length <= 3 ? lines : ['Quote Request'];
}

interface QuotePage {
  lines: { label: string; value: string; offset: number }[];
  height: number;
}

export const QUOTE_VALUE_OFFSET = 190;

/** Keep a question and its answer on one page where possible. A single long
 * answer can continue onto subsequent pages without losing its final line. */
export function quotePages(
  fields: QuotePdfField[],
  available: number,
  contentWidth: number,
): QuotePage[] {
  const pages: QuotePage[] = [];
  function nextPage(): QuotePage {
    const page: QuotePage = { lines: [], height: 0 };
    pages.push(page);
    return page;
  }
  let page = nextPage();
  const leading = 14;
  const gap = 7;
  for (const field of fields) {
    const labels = wrap(field.label + ':', QUOTE_VALUE_OFFSET - 20);
    const values = wrap(field.value, contentWidth - QUOTE_VALUE_OFFSET - 10);
    const count = Math.max(labels.length, values.length);
    const height = count * leading + gap;
    if (page.lines.length && height <= available && page.height + height > available)
      page = nextPage();
    for (let i = 0; i < count; i++) {
      if (page.height + leading > available) page = nextPage();
      page.lines.push({ label: labels[i] ?? '', value: values[i] ?? '', offset: page.height });
      page.height += leading;
    }
    page.height += gap;
  }
  return pages;
}
