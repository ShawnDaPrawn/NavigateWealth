/**
 * MessageRenderer — what an AI model answered, on the screen.
 *
 * `readMarkdown` reads the answer; this draws its headings, lists, tables,
 * quotes and code. Data in an answer (JSON) is drawn as a table too. Nothing
 * becomes a link or HTML.
 *
 * Used by: Vasco (website, portal and team), the will interview, the will it
 * writes, and the Advice Engine. The .markdown-content wrapper class
 * (globals.css) provides base list styles.
 */

import { Fragment, type ReactNode } from 'react';
import { readMarkdown, type MarkdownBlock, type Span } from '@/shared/formatting/markdown';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';

interface MessageRendererProps {
  content: string;
  role?: 'user' | 'assistant';
}

type Point = Extract<MarkdownBlock, { kind: 'item' }>;
type Aligned = Extract<MarkdownBlock, { kind: 'table' }>['align'][number];

function Words({ spans }: { spans: readonly Span[] }) {
  return spans.map((span, i) => {
    let words: ReactNode = span.text
      .split('\n')
      .map((line, n) => <Fragment key={n}>{n > 0 ? [<br key="br" />, line] : line}</Fragment>);
    if (span.code) {
      words = (
        <code className="bg-slate-100 rounded px-1 py-0.5 text-[0.8em] font-mono">{words}</code>
      );
    }
    if (span.italic) words = <em>{words}</em>;
    if (span.bold) words = <strong className="font-semibold">{words}</strong>;
    return <Fragment key={i}>{words}</Fragment>;
  });
}

/** Neighbouring points of one kind, each with the points set in under it. */
function listsOf(points: readonly Point[]): Array<Array<{ point: Point; under: Point[] }>> {
  const lists: Array<Array<{ point: Point; under: Point[] }>> = [];
  for (const point of points) {
    const list = lists[lists.length - 1];
    const before = list?.[list.length - 1];
    if (before && point.depth > list[0].point.depth) before.under.push(point);
    else if (before && (before.point.number === undefined) === (point.number === undefined)) {
      list.push({ point, under: [] });
    } else lists.push([{ point, under: [] }]);
  }
  return lists;
}

function Points({ points }: { points: readonly Point[] }) {
  return listsOf(points).map((list, i) => {
    const drawn = list.map(({ point, under }, n) => (
      <li
        key={n}
        // A list goes on after a paragraph with its own number, not with 1 again.
        value={point.number}
        className="leading-relaxed"
        style={point.done === undefined ? undefined : { listStyleType: 'none' }}
      >
        {point.done === undefined ? null : point.done ? '☑ ' : '☐ '}
        <Words spans={point.spans} />
        <Points points={under} />
      </li>
    ));
    const start = list[0].point.number;
    return start === undefined ? (
      <ul key={i} className="list-disc pl-5 my-1 space-y-0.5">
        {drawn}
      </ul>
    ) : (
      <ol key={i} start={start} className="list-decimal pl-5 my-1 space-y-0.5">
        {drawn}
      </ol>
    );
  });
}

/** A cell with more signs than this breaks its lines, in a column wide enough to read. */
const SHORT = 28;

function Grid({
  head,
  rows,
  align = [],
  isUser,
}: {
  head: Span[][];
  rows: Span[][][];
  align?: readonly Aligned[];
  isUser: boolean;
}) {
  const wordy = head.map((_, column) =>
    [head, ...rows].some(
      (row) => row[column].reduce((signs, span) => signs + span.text.length, 0) > SHORT,
    ),
  );
  const look = (column: number, more: string) => ({
    className: `text-gray-900 ${more} ${
      wordy[column] ? 'min-w-44 whitespace-normal [overflow-wrap:normal]' : ''
    }`,
    // Not as a class: the print sheet's own rule for a table's head would win.
    style: { textAlign: align[column] ?? ('left' as const) },
  });
  return (
    <div
      className={`my-3 overflow-x-auto rounded-lg border ${
        isUser ? 'border-purple-400 bg-white/95' : 'border-gray-300 bg-white'
      }`}
    >
      <Table>
        <TableHeader>
          <TableRow className={isUser ? 'bg-purple-100' : 'bg-gray-100'}>
            {head.map((cell, column) => (
              <TableHead key={column} {...look(column, 'h-auto py-2')}>
                <Words spans={cell} />
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, i) => (
            <TableRow key={i} className={isUser ? 'hover:bg-purple-50' : 'hover:bg-gray-50'}>
              {row.map((cell, column) => (
                <TableCell key={column} {...look(column, 'align-top')}>
                  <Words spans={cell} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const asCell = (value: unknown): Span[] => [
  { text: typeof value === 'object' && value ? JSON.stringify(value) : String(value ?? '-') },
];

/** The table of a list of records, or of one record; `null` for anything else. */
function tableOf(json: string): { head: Span[][]; rows: Span[][][] } | null {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  if (isRecord(data) && Object.keys(data).length > 0) {
    return {
      head: ['Property', 'Value'].map(asCell),
      rows: Object.entries(data).map((entry) => entry.map(asCell)),
    };
  }
  const records = Array.isArray(data) ? data.filter(isRecord) : [];
  if (records.length === 0) return null;
  const names = Object.keys(records[0]);
  return {
    head: names.map(asCell),
    rows: records.map((record) => names.map((name) => asCell(record[name]))),
  };
}

function Block({ block, isUser }: { block: Exclude<MarkdownBlock, Point>; isUser: boolean }) {
  switch (block.kind) {
    case 'heading':
      // No h1 to h4 and no p: the site's and the print sheet's own rules for those would win.
      return (
        <div
          className={`font-semibold mt-3 mb-1 ${
            block.level === 1
              ? 'text-base'
              : block.level === 2
                ? 'text-sm'
                : 'text-sm text-gray-700'
          }`}
        >
          <Words spans={block.spans} />
        </div>
      );
    case 'text':
      return (
        <span className="block leading-relaxed">
          <Words spans={block.spans} />
        </span>
      );
    case 'quote':
      return (
        <blockquote className="my-2 border-l-2 border-gray-300 pl-3">
          <Blocks blocks={block.blocks} isUser={isUser} />
        </blockquote>
      );
    case 'table':
      return <Grid head={block.head} rows={block.rows} align={block.align} isUser={isUser} />;
    case 'code': {
      const table = tableOf(block.text);
      if (table) return <Grid {...table} isUser={isUser} />;
      return (
        <pre
          className={`my-2 p-3 rounded-lg overflow-x-auto text-xs ${
            isUser ? 'bg-purple-900/90 text-purple-50' : 'bg-gray-800 text-gray-100'
          }`}
        >
          <code>{block.text}</code>
        </pre>
      );
    }
    case 'rule':
      return <hr className="my-3 border-gray-200" />;
    case 'gap':
      return <br />;
  }
}

/** These keep their distance themselves; a blank line beside them would double it. */
const hasOwnSpace = (block: MarkdownBlock | undefined) =>
  block?.kind === 'heading' || block?.kind === 'table' || block?.kind === 'rule';

function Blocks({ blocks, isUser }: { blocks: readonly MarkdownBlock[]; isUser: boolean }) {
  const drawn: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.kind === 'item') {
      const points = [block];
      for (let next = blocks[i + 1]; next?.kind === 'item'; next = blocks[i + 1]) {
        points.push(next);
        i += 1;
      }
      drawn.push(<Points key={i} points={points} />);
    } else if (
      block.kind !== 'gap' ||
      !(hasOwnSpace(blocks[i - 1]) || hasOwnSpace(blocks[i + 1]))
    ) {
      drawn.push(<Block key={i} block={block} isUser={isUser} />);
    }
  }
  return drawn;
}

export function MessageRenderer({ content, role = 'assistant' }: MessageRendererProps) {
  return (
    <div className="message-content text-sm">
      <Blocks blocks={readMarkdown(content)} isUser={role === 'user'} />
    </div>
  );
}
