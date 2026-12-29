/**
 * What a model writes, read in one place.
 *
 * Vasco, the will interview and the Record of Advice answer in Markdown. The
 * chat, the will's PDF and the advice document each read it in a way of their
 * own: one showed a table as its raw signs, one printed "**", and two took the
 * line a client signs on for the marks around bold text and left it out.
 *
 * This reads the part of Markdown that models use, and differs from the
 * standard on purpose:
 * - underscores in a row are a line to write on ("Signed at ________ on this
 *   ____ day"), never emphasis;
 * - every line of the text is a line on the page;
 * - nothing becomes a link or markup: a link is written out, a tag stays text.
 *
 * No imports, and no lookbehind (a syntax error in Safari before 16.4): the
 * website and the server read with it too.
 */

/** Text in one look. A "\n" in it starts a new line. */
export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

export type MarkdownBlock =
  | { kind: 'heading'; level: number; spans: Span[] }
  | { kind: 'text'; spans: Span[] }
  /** A point of a list: numbered, with a box to tick, or neither. */
  | { kind: 'item'; depth: number; number?: number; done?: boolean; spans: Span[] }
  | { kind: 'quote'; blocks: MarkdownBlock[] }
  | { kind: 'table'; head: Span[][]; rows: Span[][][]; align: Array<'left' | 'center' | 'right'> }
  /** Text to be shown as it is: fenced, or data in the middle of an answer. */
  | { kind: 'code'; text: string }
  | { kind: 'rule' }
  /** One blank line or more. */
  | { kind: 'gap' };

type Look = Omit<Span, 'text'>;

// ── Within a line ────────────────────────────────────────────────────────────

const LETTER = /[\p{L}\p{N}]/u;
const LETTER_OR_STAR = /[\p{L}\p{N}*]/u;

const ESCAPED = /^\\([\\`*_{}[\]()#+\-.!|<>~])/;
const CODE = /^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/;
const IMAGE = /^!\[([^\]]*)\]\([^()]*\)/;
/** Only what names an address: in "Discovery [life](LIFE-0001)" the brackets are the writer's. */
const LINK =
  /^\[((?:[^[\]]|\[[^[\]]*\])+)\]\(\s*<?((?:https?:\/\/|mailto:|tel:|www\.|[/#])(?:[^()\s<>]|\([^()\s]*\))*)>?(?:\s+["'][^"']*["'])?\s*\)/i;
const ADDRESS = /^<((?:https?:\/\/|mailto:)[^\s<>]+|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/i;
const LINE_BREAK = /^<br\s*\/?>/i;
const BOLD_ITALIC = /^\*\*\*(?=[^\s*])([^*]*[^\s*])\*\*\*(?!\*)/;
const BOLD = /^\*\*(?=\S)([\s\S]*?\S)\*\*(?!\*)/;
const ITALIC = /^\*(?=[^\s*])((?:[^*]|\*\*[^*]+\*\*)*?[^\s*])\*(?![\p{L}\p{N}*])/u;
/** With underscores only around words: `____` and `__/__` are there to be filled in. */
const BOLD_UNDERSCORES = /^__((?=[\p{L}\p{N}"“'‘(])[\s\S]*?[^\s_])__(?![\p{L}\p{N}_])/u;
const ITALIC_UNDERSCORES = /^_((?=[\p{L}\p{N}"“'‘(])[^_]*?[^\s_])_(?![\p{L}\p{N}_])/u;

/** A link in words: what it is called, and its address where that says more. */
function addressBeside(label: string, address: string): string {
  // A page of our own ("/contact") says nothing outside the address bar.
  if (/^[/#]/.test(address)) return '';
  const shown = address.replace(/^(mailto|tel):/i, '');
  const bare = (value: string) =>
    value
      .replace(/^https?:\/\//i, '')
      .replace(/\/$/, '')
      .trim();
  return bare(label) === bare(shown) ? '' : ` (${shown})`;
}

const textOf = (spans: readonly Span[]) => spans.map((span) => span.text).join('');

const sameLook = (a: Span, b: Span) =>
  a.bold === b.bold && a.italic === b.italic && a.code === b.code;

function readSpans(text: string, look: Look = {}): Span[] {
  const spans: Span[] = [];
  const add = (more: readonly Span[]) => {
    for (const span of more) {
      const last = spans[spans.length - 1];
      if (last && sameLook(last, span)) last.text += span.text;
      else if (span.text) spans.push({ ...span });
    }
  };
  const say = (words: string) => add([{ text: words, ...look }]);

  let at = 0;
  while (at < text.length) {
    const signs = /[\\`*_[!<]/g;
    signs.lastIndex = at;
    const next = signs.exec(text)?.index ?? text.length;
    if (next > at) say(text.slice(at, next));
    if (next === text.length) break;

    const rest = text.slice(next);
    const before = text.charAt(next - 1);
    let read: RegExpMatchArray | null;
    let used: number;
    if ((read = rest.match(ESCAPED))) {
      say(read[1]);
      used = read[0].length;
    } else if ((read = rest.match(CODE))) {
      add([{ text: read[2], ...look, code: true }]);
      used = read[0].length;
    } else if ((read = rest.match(LINE_BREAK))) {
      say('\n');
      used = read[0].length;
    } else if ((read = rest.match(ADDRESS))) {
      say(read[1].replace(/^mailto:/i, ''));
      used = read[0].length;
    } else if ((read = rest.match(IMAGE))) {
      say(read[1]);
      used = read[0].length;
    } else if ((read = rest.match(LINK))) {
      const label = readSpans(read[1], look);
      add(label);
      say(addressBeside(textOf(label), read[2]));
      used = read[0].length;
    } else if ((read = rest.match(BOLD_ITALIC))) {
      add(readSpans(read[1], { ...look, bold: true, italic: true }));
      used = read[0].length;
    } else if (
      (read = rest.match(BOLD)) ||
      (!LETTER.test(before) && (read = rest.match(BOLD_UNDERSCORES)))
    ) {
      add(readSpans(read[1], { ...look, bold: true }));
      used = read[0].length;
    } else if (
      // A star behind a letter or digit ("R1m*") marks a note, not italics.
      (!LETTER_OR_STAR.test(before) && (read = rest.match(ITALIC))) ||
      (!LETTER.test(before) && (read = rest.match(ITALIC_UNDERSCORES)))
    ) {
      add(readSpans(read[1], { ...look, italic: true }));
      used = read[0].length;
    } else {
      // An ordinary sign. A row of stars or underscores stays together.
      const row = rest.match(/^(\*+|_+)/)?.[0] ?? rest.charAt(0);
      say(row);
      used = row.length;
    }
    at = next + used;
  }
  return spans;
}

// ── Line by line ─────────────────────────────────────────────────────────────

const FENCE = /^\s*(```+|~~~+)/;
const RULE = /^\s*(?:([-*])(?:\s*\1){2,}|___)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})(\s*)([^\s#].*?)(?:\s+#+)?\s*$/;
const ITEM = /^(\s*)(?:[-*+•]|(\d{1,3})[.)])(?:\s+(?:\[([ xX])\]\s+)?(.*))$/;
const QUOTE = /^\s{0,3}>\s?/;
const TABLE_LINE = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/** Stands for a sign that belongs to a cell while the line is cut at the others. */
const WITHIN = '\uE000';

/** The cells of one line of a table; `\|` is a sign within a cell. */
const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(^|[^\\])\|$/, '$1')
    .replace(/\\\|/g, WITHIN)
    .split('|')
    .map((cell) => cell.split(WITHIN).join('|').trim());

/** Data that stands in the text: `[{…}]` or `{"…": …}`, up to where it closes. */
function dataAt(text: string): { start: number; end: number } | null {
  const start = text.search(/\[\s*\{|\{\s*"/);
  if (start < 0) return null;
  let depth = 0;
  let quoted = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text.charAt(i);
    if (quoted) {
      if (char === '\\') i += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === '[' || char === '{') depth += 1;
    else if (char === ']' || char === '}') {
      depth -= 1;
      if (depth > 0) continue;
      try {
        JSON.parse(text.slice(start, i + 1));
        return { start, end: i + 1 };
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** A blank line, or a point with nothing behind its mark. */
const NOTHING = /^\s*[-*+•]?\s*$/;

export function readMarkdown(content: string): MarkdownBlock[] {
  const lines = content.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  const blocks: MarkdownBlock[] = [];
  /** How far in the points around this line stand, from the outermost. */
  let indents: number[] = [];
  let gap = false;

  const last = () => blocks[blocks.length - 1];
  const add = (block: MarkdownBlock) => {
    const goesOn = block.kind === 'item' && last()?.kind === 'item';
    if (gap && blocks.length > 0 && !goesOn) blocks.push({ kind: 'gap' });
    gap = false;
    if (block.kind !== 'item') indents = [];
    blocks.push(block);
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (NOTHING.test(line)) {
      gap = true;
      continue;
    }

    const fence = line.match(FENCE);
    if (fence) {
      const closes = lines.findIndex((other, n) => n > i && other.trim().startsWith(fence[1]));
      const end = closes < 0 ? lines.length : closes; // still being written
      add({ kind: 'code', text: lines.slice(i + 1, end).join('\n') });
      i = end;
      continue;
    }

    const rest = /[[{]/.test(line) ? lines.slice(i).join('\n') : '';
    const data = dataAt(rest);
    if (data && data.start < line.length) {
      if (line.slice(0, data.start).trim()) {
        add({ kind: 'text', spans: readSpans(line.slice(0, data.start).trim()) });
      }
      add({ kind: 'code', text: rest.slice(data.start, data.end) });
      const after = rest.slice(data.end).split('\n');
      if (!after[0].trim()) after.shift();
      lines.splice(i + 1, lines.length, ...after);
      continue;
    }

    const head = line.includes('|') ? cellsOf(line) : [];
    if (
      head.length > 0 &&
      TABLE_LINE.test(lines[i + 1] ?? '') &&
      cellsOf(lines[i + 1]).length === head.length
    ) {
      const align = cellsOf(lines[i + 1]).map((cell) =>
        !cell.endsWith(':') ? 'left' : cell.startsWith(':') ? 'center' : 'right',
      );
      const rows: Span[][][] = [];
      i += 1;
      while (lines[i + 1]?.includes('|')) {
        const cells = cellsOf(lines[i + 1]);
        rows.push(head.map((_, n) => readSpans(cells[n] ?? '')));
        i += 1;
      }
      add({ kind: 'table', head: head.map((cell) => readSpans(cell)), rows, align });
      continue;
    }

    if (RULE.test(line)) {
      add({ kind: 'rule' });
      continue;
    }

    const heading = line.match(HEADING);
    // "#1 on the list" is no heading; "##Costs", without its space, is one.
    if (heading && (heading[2] || heading[1].length > 1)) {
      add({ kind: 'heading', level: heading[1].length, spans: readSpans(heading[3]) });
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted = [line.replace(QUOTE, '')];
      while (QUOTE.test(lines[i + 1] ?? '')) {
        i += 1;
        quoted.push(lines[i].replace(QUOTE, ''));
      }
      add({ kind: 'quote', blocks: readMarkdown(quoted.join('\n')) });
      continue;
    }

    const item = line.match(ITEM);
    if (item) {
      const [, before, number, box, text] = item;
      while (indents.length > 0 && indents[indents.length - 1] > before.length) indents.pop();
      const deepest = indents[indents.length - 1];
      // One space more or less is a slip of the pen, not a level.
      if (deepest === undefined || before.length > deepest + 1) indents.push(before.length);
      add({
        kind: 'item',
        depth: indents.length - 1,
        ...(number !== undefined && { number: Number(number) }),
        ...(box !== undefined && { done: box !== ' ' }),
        spans: readSpans(text),
      });
      continue;
    }

    // A line set in under a point belongs to that point.
    const point = last();
    if (point?.kind === 'item' && /^\s{2}/.test(line)) {
      point.spans = [...point.spans, { text: '\n' }, ...readSpans(line.trim())];
      gap = false;
      continue;
    }
    add({ kind: 'text', spans: readSpans(line.trim()) });
  }

  return countPoints(blocks);
}

/** "1." in front of every point of a list counts up, as it does on a page. */
function countPoints(blocks: MarkdownBlock[]): MarkdownBlock[] {
  let counts: number[] = [];
  for (const block of blocks) {
    if (block.kind !== 'item') {
      counts = [];
      continue;
    }
    counts.length = Math.min(counts.length, block.depth + 1);
    if (block.number === undefined) {
      counts[block.depth] = 0;
      continue;
    }
    const before = counts[block.depth] ?? 0;
    if (block.number <= before) block.number = before + 1;
    counts[block.depth] = block.number;
  }
  return blocks;
}

/**
 * A text in one running line, for a summary of it: its points and the rows of
 * its tables parted by semicolons, its titles left out.
 */
export function runningText(content: string): string {
  let line = '';
  let before: 'text' | 'item' | 'gap' = 'gap';
  const say = (kind: 'text' | 'item', spans: readonly Span[]) => {
    const words = textOf(spans).replace(/\s+/g, ' ').trim();
    if (!words) return;
    if (line && !/[.!?:;,…]$/.test(line)) {
      if (kind === 'item') line += before === 'item' ? ';' : ':';
      else if (before !== 'text') line += '.';
    }
    line += (line && ' ') + words;
    before = kind;
  };
  const add = (blocks: readonly MarkdownBlock[]) => {
    for (const block of blocks) {
      if (block.kind === 'text' || block.kind === 'item') {
        say(block.kind, block.spans);
      } else if (block.kind === 'table') {
        for (const row of block.rows) {
          const cells = row.map(textOf).filter((cell) => cell.trim());
          say('item', [{ text: cells.join(', ') }]);
        }
      } else if (block.kind === 'quote') {
        add(block.blocks);
      } else if (before === 'text') {
        before = 'gap';
      }
    }
  };
  add(readMarkdown(content));
  return line;
}
