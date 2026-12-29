/**
 * Text on a page, for the documents that write their own PDF.
 *
 * pdf-lib and jsPDF both draw a line of text where they are told to, and leave
 * the rest to the caller: which words fit on a line when some of them are bold,
 * where a point of a list goes on, how wide a table's columns are. That is
 * worked out here once, in the unit of the caller's page.
 *
 * No imports from outside this folder: the server's documents use it too.
 */
import type { MarkdownBlock, Span } from './markdown.ts';

/**
 * How wide a text is drawn: sign by sign. Both libraries take off kerning when
 * they measure a whole text, and do not apply it when they draw one, so what
 * follows on the same line would start too early.
 */
export const drawnWidth = (text: string, widthOf: (sign: string) => number): number =>
  [...text].reduce((sum, sign) => sum + widthOf(sign), 0);

/**
 * Lines of text in more than one look, none wider than `width`. A word stays
 * whole, also where its look changes ("**Fund**:"), unless it is longer than a
 * line. A "\n" ends a line.
 */
export function wrapRuns<Run extends { text: string }>(
  runs: readonly Run[],
  width: number,
  measure: (run: Run) => number,
): Run[][] {
  const words: Array<{ space?: Run; pieces: Run[]; ends?: boolean }> = [{ pieces: [] }];
  for (const run of runs) {
    for (const part of run.text.split(/(\n|[^\S\n]+)/)) {
      if (!part) continue;
      const piece = { ...run, text: part };
      if (part === '\n') {
        words[words.length - 1].ends = true;
        words.push({ pieces: [] });
      } else if (/^\s/.test(part)) words.push({ space: { ...run, text: ' ' }, pieces: [] });
      else words[words.length - 1].pieces.push(piece);
    }
  }

  const lines: Run[][] = [[]];
  let used = 0;
  const sameLook = (a: Run, b: Run) =>
    (Object.keys({ ...a, ...b }) as Array<keyof Run>).every(
      (key) => key === 'text' || a[key] === b[key],
    );
  const put = (piece: Run) => {
    const line = lines[lines.length - 1];
    const last = line[line.length - 1];
    if (last && sameLook(last, piece)) last.text += piece.text;
    else line.push({ ...piece });
    used += measure(piece);
  };
  const newLine = () => {
    lines.push([]);
    used = 0;
  };

  for (const { space, pieces, ends } of words) {
    const wide = pieces.reduce((sum, piece) => sum + measure(piece), 0);
    if (wide > 0) {
      const apart = space && used > 0 ? measure(space) : 0;
      if (used > 0 && used + apart + wide > width && wide <= width) newLine();
      else if (apart > 0 && space) put(space);
      for (const piece of pieces) {
        if (wide <= width) {
          put(piece);
          continue;
        }
        // Longer than a line by itself: an address, a reference number.
        let part = '';
        for (const sign of piece.text) {
          const longer = { ...piece, text: part + sign };
          if (used + measure(longer) > width && used + part.length > 0) {
            if (part) put({ ...piece, text: part });
            newLine();
            part = '';
          }
          part += sign;
        }
        put({ ...piece, text: part });
      }
    }
    if (ends) newLine();
  }
  for (const line of lines) {
    const last = line[line.length - 1];
    if (last) last.text = last.text.trimEnd();
  }
  return lines;
}

// ── What a model wrote, line by line on a page ───────────────────────────────

export interface Look {
  size: number;
  bold?: boolean;
  italic?: boolean;
}

export interface PageText extends Look {
  text: string;
  /** From the left edge of the text. */
  x: number;
}

export interface PageLine {
  texts: PageText[];
  /** Free space above the line; none at the top of a page. */
  above: number;
  /** From this line to the next. */
  height: number;
  heading?: boolean;
  /** A thin line under it, from `x` on. */
  rule?: { x: number; width: number };
  /** Must not be the last on a page: a heading, the names of a table's columns. */
  leads?: boolean;
}

export interface PageSetup {
  width: number;
  /** The size of ordinary text. */
  size: number;
  /** From one line to the next, for text of a size. */
  lineHeight: (size: number) => number;
  headingSize: (level: number) => number;
  /** The level of the headings that stand over a line of their own, if any. */
  underlined?: number;
  measure: (text: string, look: Look) => number;
}

/** The width each column gets: the one it wants, as far as the room goes; the widest give way. */
export function shareOut(wanted: readonly number[], room: number): number[] {
  const widths = [...wanted];
  let left = room;
  const narrowestFirst = wanted.map((_, i) => i).sort((a, b) => wanted[a] - wanted[b]);
  narrowestFirst.forEach((column, i) => {
    widths[column] = Math.min(wanted[column], left / (wanted.length - i));
    left -= widths[column];
  });
  return widths;
}

/** A line to sign on has room above it for a hand. */
const TO_SIGN_ON = /^_{6,}/;

export function layOutMarkdown(blocks: readonly MarkdownBlock[], page: PageSetup): PageLine[] {
  const { size, measure } = page;
  const height = page.lineHeight(size);
  const lines: PageLine[] = [];
  let above = 0;

  const add = (line: Omit<PageLine, 'above'>) => {
    lines.push({ ...line, above: lines.length > 0 ? above : 0 });
    above = 0;
  };
  const apart = (space: number) => {
    above = Math.max(above, space);
  };

  /** The spans of a line of a block, wrapped, each at its place from the left. */
  const wrapped = (spans: readonly Span[], width: number, look: Look) =>
    wrapRuns(
      spans.map(({ text, bold, italic }) => ({
        text,
        size: look.size,
        bold: Boolean(bold || look.bold),
        italic: Boolean(italic || look.italic),
      })),
      width,
      (run) => measure(run.text, run),
    );
  const placed = (runs: ReadonlyArray<Look & { text: string }>, x: number): PageText[] => {
    let at = x;
    return runs.map((run) => {
      const text = { ...run, x: at };
      at += measure(run.text, run);
      return text;
    });
  };

  const drawTable = (block: Extract<MarkdownBlock, { kind: 'table' }>, x: number) => {
    const between = height * 0.9;
    const room = page.width - x - between * (block.head.length - 1);
    const rows = [block.head, ...block.rows];
    const look = (row: number): Look => ({ size, bold: row === 0 });
    const widest = (column: number) =>
      Math.max(
        ...rows.map((row, i) =>
          Math.max(
            ...wrapped(row[column], Infinity, look(i)).map((runs) =>
              runs.reduce((sum, run) => sum + measure(run.text, run), 0),
            ),
          ),
        ),
      );
    const widths = shareOut(
      block.head.map((_, column) => widest(column)),
      room,
    );
    const tableWidth = widths.reduce((sum, width) => sum + width, between * (widths.length - 1));

    apart(height * 0.5);
    rows.forEach((row, i) => {
      const cells = row.map((cell, column) => wrapped(cell, widths[column] + 0.01, look(i)));
      const deep = Math.max(...cells.map((cell) => cell.length));
      for (let n = 0; n < deep; n += 1) {
        let left = x;
        const texts = cells.flatMap((cell, column) => {
          const runs = cell[n] ?? [];
          const wide = runs.reduce((sum, run) => sum + measure(run.text, run), 0);
          const over = { left: 0, center: 0.5, right: 1 }[block.align[column]];
          const cellTexts = placed(runs, left + (widths[column] - wide) * over);
          left += widths[column] + between;
          return cellTexts;
        });
        const lastOfRow = n === deep - 1;
        add({
          texts,
          height,
          leads: i === 0,
          ...(lastOfRow && { rule: { x, width: tableWidth } }),
        });
      }
      apart(height * 0.15);
    });
    apart(height * 0.5);
  };

  const draw = (shown: readonly MarkdownBlock[], x: number) => {
    for (const block of shown) {
      switch (block.kind) {
        case 'heading': {
          const look = { size: page.headingSize(block.level), bold: true };
          const rows = wrapped(block.spans, page.width - x, look);
          const rule = block.level === page.underlined && { rule: { x, width: page.width - x } };
          apart(height * (rule ? 1 : 0.5));
          rows.forEach((runs, n) =>
            add({
              texts: placed(runs, x),
              height: page.lineHeight(look.size),
              heading: true,
              leads: true,
              ...(n === rows.length - 1 && rule),
            }),
          );
          if (rule) apart(height * 0.3);
          break;
        }
        case 'text':
          if (TO_SIGN_ON.test(block.spans[0]?.text ?? '')) apart(height);
          for (const runs of wrapped(block.spans, page.width - x, { size })) {
            add({ texts: placed(runs, x), height });
          }
          break;
        case 'item': {
          const mark =
            block.done !== undefined
              ? block.done
                ? '☑'
                : '☐'
              : block.number !== undefined
                ? `${block.number}.`
                : '•';
          const step = measure('00. ', { size });
          const left = x + block.depth * step;
          const inset = Math.max(step, measure(`${mark} `, { size }));
          if (TO_SIGN_ON.test(block.spans[0]?.text ?? '')) apart(height);
          wrapped(block.spans, page.width - left - inset, { size }).forEach((runs, n) => {
            add({
              texts: [
                ...(n === 0 ? [{ text: mark, x: left, size }] : []),
                ...placed(runs, left + inset),
              ],
              height,
            });
          });
          break;
        }
        case 'quote':
          draw(block.blocks, x + height);
          break;
        case 'table':
          drawTable(block, x);
          break;
        case 'code':
          for (const text of block.text.split('\n')) {
            for (const runs of wrapped([{ text }], page.width - x - height, { size })) {
              add({ texts: placed(runs, x + height), height });
            }
          }
          break;
        case 'rule':
          // Half way between the text above it and the text below.
          above = 0;
          add({ texts: [], height: 0, rule: { x, width: page.width - x } });
          apart(height * 1.3);
          break;
        case 'gap':
          apart(height * 0.5);
          break;
      }
    }
  };
  draw(blocks, 0);
  return lines;
}

/** How far under the line at `at` the last line stands that must be on the same page. */
export function reachOf(lines: readonly PageLine[], at: number): number {
  let reach = 0;
  // A long run of headings is a list, not the title of what follows.
  for (let i = at; i < at + 8 && lines[i]?.leads && i + 1 < lines.length; i += 1) {
    reach += lines[i].height + lines[i + 1].above;
  }
  return reach;
}
