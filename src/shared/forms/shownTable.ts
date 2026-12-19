/**
 * What a form's tables show on screen, where a client or an adviser fills the
 * form in: a form's page in the admin (InteractiveFormRenderer) and the page a
 * client opens from a link (RequestCompletionBlocks). Both draw the same
 * words; the printed form draws its own (renderBlockBasics.tsx).
 */

/** A table of the author's own, as text to read: its headings and its rows. */
export interface ShownTable {
  /** The heading row, with an empty first cell over the row headings; null when it has none. */
  columnHeaders: string[] | null;
  rows: Array<{ header: string | null; cells: string[] }>;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * A table block's words. A cell that takes an answer shows nothing: a table's
 * cells are not asked on screen, and no answer to one is kept. A `{{key}}`
 * placeholder, filled in only on the printed form, shows nothing either.
 */
export function shownTable(data: Record<string, unknown>): ShownTable {
  const rowHeaders = data.hasRowHeaders === true ? list(data.rowHeaders).map(words) : null;
  const columnHeaders =
    data.hasColumnHeaders === true
      ? [...(rowHeaders ? [''] : []), ...list(data.columnHeaders).map(words)]
      : null;
  const rows = list(data.rows).map((row, index) => {
    const cells = list((row as { cells?: unknown } | null)?.cells).map((cell) => {
      const { type, value } = (cell ?? {}) as { type?: unknown; value?: unknown };
      return type === 'static' ? words(value).replace(/\{\{\s*[a-zA-Z0-9_.]+\s*\}\}/g, '') : '';
    });
    return { header: rowHeaders ? (rowHeaders[index] ?? '') : null, cells };
  });
  return { columnHeaders, rows };
}

/** The heading over a tick list's items: the author's own, or "Item". */
export function tickItemHeader(data: Record<string, unknown>): string {
  return words(data.itemHeader).trim() || 'Item';
}
