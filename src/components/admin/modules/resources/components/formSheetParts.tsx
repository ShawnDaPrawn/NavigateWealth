/**
 * The pieces a printed form is built from (styles in `templates/formSheet.ts`).
 *
 * `SheetGrid` is the form's grid: each question sits in a shaded label cell
 * and its answer in a white cell beside it, in rows of one to four pairs.
 */
import type { ReactNode } from 'react';
import { windowed, type RowWindow } from '../templates/formSplit';

/** How a block is being drawn: on the issued form, or on the builder's page. */
export interface RenderOptions {
  /** The builder's page: an answer that will be pre-filled shows where it comes from. */
  design?: boolean;
  /** The form as a client completed it: a question its show-when rule hides is left out. */
  answered?: boolean;
  /** The form to fill in by hand: a conditional section prints whatever its condition. */
  blank?: boolean;
  /** Only these rows of the block: the part of it on one page (`templates/formSplit.ts`). */
  rows?: RowWindow;
}

export interface SheetCell {
  kind: 'label' | 'answer';
  content?: ReactNode;
  /** Columns the cell spans; a pair is two columns. */
  span?: number;
  className?: string;
  /** The cell's height on paper, as a CSS length, for an answer written at length. */
  height?: string;
}

/** The share of each pair, in per cent, that the label cell takes. */
const LABEL_SHARE: Record<number, number> = { 1: 30, 2: 19, 3: 13, 4: 10 };

function pairWidths(pairs: number): number[] {
  const label = LABEL_SHARE[pairs] ?? 19;
  const answer = 100 / pairs - label;
  return Array.from({ length: pairs }, () => [label, answer]).flat();
}

export function SheetGrid({
  rows,
  pairs = 2,
  widths,
  part,
}: {
  rows: SheetCell[][];
  pairs?: number;
  /** Column widths in per cent, in place of label and answer pairs. */
  widths?: number[];
  /** Only these rows: the part of the grid on one page. */
  part?: RowWindow;
}) {
  const columns = widths ?? pairWidths(pairs);
  return (
    <table className="nwf-grid">
      <colgroup>
        {columns.map((width, i) => (
          <col key={i} style={{ width: `${width}%` }} />
        ))}
      </colgroup>
      <tbody>
        {windowed(rows, part).map(([row, r]) => (
          <tr key={r}>
            {row.map((cell, c) =>
              cell.kind === 'label' ? (
                <th key={c} scope="row" colSpan={cell.span} className={cell.className}>
                  {cell.content}
                </th>
              ) : (
                <td
                  key={c}
                  colSpan={cell.span}
                  className={cell.className}
                  style={cell.height ? { height: cell.height } : undefined}
                >
                  {cell.content}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TickBox({ ticked = false }: { ticked?: boolean }) {
  return (
    <span className="nwf-box" aria-hidden="true">
      {ticked && (
        <svg viewBox="0 0 10 10">
          <path d="M2 5.2l2 2L8 3" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      )}
    </span>
  );
}

/** Options with a box each, side by side, wrapping when they run out of room. */
export function TickOptions({
  options,
  isTicked,
}: {
  options: readonly string[];
  isTicked?: (option: string, index: number) => boolean;
}) {
  return (
    <span className="nwf-ticks">
      {options.map((option, i) => (
        <span className="nwf-tick" key={`${option}-${i}`}>
          <TickBox ticked={isTicked?.(option, i) ?? false} />
          {option}
        </span>
      ))}
    </span>
  );
}
