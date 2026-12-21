/**
 * How a block carries on over the next page.
 *
 * A table, a tick list, a details grid, a repeater or a run of text that
 * reaches the foot of a page is not moved on whole, leaving a gap: the rows
 * that fit stay, and the rest continue on the next page under the table's
 * heading row again. A row, a paragraph and a list item are never cut.
 *
 * The page is laid out from the units found here: the rows of a block's one
 * table, or the paragraphs, headings and list items of its text. The measurer
 * (`FormPdfLayout.tsx`) finds them in the laid-out block, and the renderers
 * draw the same units in the same order, a window of them at a time.
 */

/** How each block that can run over a page is cut: by its text's units, or its table's rows. */
export const SPLIT_KIND: Readonly<Record<string, 'text' | 'rows'>> = {
  text: 'text',
  field_grid: 'rows',
  table: 'rows',
  checkbox_table: 'rows',
  repeater: 'rows',
};

/** The rows of a block that sit on one page: `from` up to, not including, `to`. */
export interface RowWindow {
  from: number;
  to: number;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/**
 * The units text is cut into: each paragraph, heading or other element at
 * the top, and each item of a list. Null when text sits loose at the top,
 * outside any element: such text is never cut.
 */
export function htmlUnits(root: Element): Element[] | null {
  const units: Element[] = [];
  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === TEXT_NODE) {
      if (node.textContent?.trim()) return null;
      continue;
    }
    if (node.nodeType !== ELEMENT_NODE) continue;
    const element = node as Element;
    const isList = element.tagName === 'UL' || element.tagName === 'OL';
    const items = Array.from(element.children);
    if (isList && items.length > 0 && items.every((item) => item.tagName === 'LI')) {
      units.push(...items);
    } else {
      units.push(element);
    }
  }
  return units;
}

/** The units of a laid-out block: its text's, or its one table's body rows. */
export function splitUnits(wrapper: Element, kind: 'text' | 'rows'): Element[] | null {
  if (kind === 'text') {
    const text = wrapper.querySelector('.nwf-text');
    return text ? htmlUnits(text) : null;
  }
  const tables = wrapper.querySelectorAll('table');
  if (tables.length !== 1) return null;
  const body = (tables[0] as HTMLTableElement).tBodies[0];
  return body ? Array.from(body.rows) : null;
}

/**
 * A unit that must not end a page: a heading, a short line set wholly in bold
 * that heads what follows it, or a table row of headings only (the label over
 * a long answer's box).
 */
export function isHeadingUnit(unit: Element): boolean {
  if (/^H[1-6]$/.test(unit.tagName)) return true;
  if (unit.tagName === 'TR') {
    const cells = Array.from((unit as HTMLTableRowElement).cells);
    return cells.length > 0 && cells.every((cell) => cell.tagName === 'TH');
  }
  if (unit.tagName !== 'P') return false;
  const text = unit.textContent?.trim() ?? '';
  if (!text || text.length > 120) return false;
  const bold = Array.from(unit.querySelectorAll('strong, b'))
    .filter((el) => !el.parentElement?.closest('strong, b'))
    .map((el) => el.textContent ?? '')
    .join('')
    .trim();
  return bold === text;
}

/**
 * Units `from` up to `to` of some text, as HTML. Items of one list stay in one
 * list, and a numbered list carries on from the number it reached.
 */
export function sliceHtml(html: string, from: number, to: number): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const units = htmlUnits(doc.body);
  if (!units) return html;
  const out = doc.createElement('div');
  let list: Element | null = null;
  let source: Element | null = null;
  for (const unit of units.slice(from, to)) {
    const parent = unit.parentElement;
    if (unit.tagName === 'LI' && parent && parent !== doc.body) {
      if (parent !== source || !list) {
        list = parent.cloneNode(false) as Element;
        const index = Array.from(parent.children).indexOf(unit);
        if (parent.tagName === 'OL' && index > 0) {
          const start = Number(parent.getAttribute('start') || 1);
          list.setAttribute('start', String(start + index));
        }
        out.appendChild(list);
        source = parent;
      }
      list.appendChild(unit.cloneNode(true));
    } else {
      source = null;
      list = null;
      out.appendChild(unit.cloneNode(true));
    }
  }
  return out.innerHTML;
}

/** Items `from` up to `to`, each with its place in the whole list. */
export function windowed<T>(items: readonly T[], window?: RowWindow): Array<[T, number]> {
  const indexed = items.map((item, index): [T, number] => [item, index]);
  return window ? indexed.slice(window.from, window.to) : indexed;
}
