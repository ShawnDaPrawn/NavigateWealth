/**
 * The details that a block's words name, such as `{{profile_first_name}}`: put
 * in with "Insert Variable" in the form builder, or typed.
 *
 * Whatever shows these words to a reader fills them in here first: the printed
 * form, a letter and its Word file, and the pages where a form is filled in.
 * Until 2026-12 most of them showed the code, so that a letter began with
 * "Dear {{profile_first_name}}". Only the builder's page shows the code now.
 */
import { escapeHtmlText } from '@/utils/pdfPrintTitle';

interface Block {
  type: string;
  data: Record<string, unknown>;
}

/** What is known under a name; anything that is no text or number counts as not known. */
export type Known = (key: string) => unknown;

/** What stands for a detail that is not known: room to write it. */
export const TO_WRITE_IN = '_'.repeat(20);

/** An editor stores a space at the edge of a tag as `&nbsp;`. */
const NAMED = /\{\{(?:\s|&nbsp;)*([\w.]+)(?:\s|&nbsp;)*\}\}/g;

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

/** The details a text names, each once. */
export function detailsNamedIn(text: unknown): string[] {
  return [...new Set([...words(text).matchAll(NAMED)].map((found) => found[1]))];
}

/** A line of plain words with its details filled in: a letter's subject, a table's cell. */
export function fillDetails(text: string, known: Known): string {
  return text.replace(NAMED, (_, key: string) => words(known(key)) || TO_WRITE_IN);
}

/** The same for HTML. A detail that is filled in no longer looks like a tag. */
function fillHtml(html: string, known: Known): string {
  return fillDetails(html, (key) => escapeHtmlText(words(known(key)))).replace(
    / class="variable-tag"/g,
    '',
  );
}

/** A clause may hold a value of its own for a detail, and names one as `{key}` too. */
function clauseWords(data: Record<string, unknown>, known: Known): string {
  const own = new Map(
    listOf(data.variables).map((variable) => {
      const { key, defaultValue } = variable as { key?: string; defaultValue?: string };
      return [key, defaultValue];
    }),
  );
  const value: Known = (key) => words(known(key)) || own.get(key);
  return fillHtml(
    words(data.content).replace(/\{?\{([\w.]+)\}/g, (whole, key: string) =>
      whole.startsWith('{{') || !words(value(key)) ? whole : `{{${key}}}`,
    ),
    value,
  );
}

function tableRows(rows: unknown, known: Known): unknown[] {
  return listOf(rows).map((row) => {
    const { cells } = row as { cells?: unknown };
    if (!Array.isArray(cells)) return row;
    return {
      ...(row as object),
      cells: cells.map((cell: { type?: string; value?: string }) =>
        cell.type === 'static' && cell.value
          ? { ...cell, value: fillDetails(cell.value, known) }
          : cell,
      ),
    };
  });
}

/** A block with the details that its words name filled in. */
export function withDetails<B extends Block>(block: B, known: Known): B {
  const data = block.data ?? {};
  switch (block.type) {
    case 'text':
    case 'fine_print':
      return { ...block, data: { ...data, content: fillHtml(words(data.content), known) } };
    case 'smart_clause':
      return { ...block, data: { ...data, content: clauseWords(data, known) } };
    case 'table':
      return { ...block, data: { ...data, rows: tableRows(data.rows, known) } };
    default:
      return block;
  }
}
