/** What the boxes and the tables of the report's PDF share. */
import type { CellHookData } from 'jspdf-autotable';
import { TONE_COLOUR, type CheckTone } from './reportModel';

/** A row of boxes is as high as the value with the most lines needs. */
export const mostLines = (boxes: Array<{ lines: string[] }>) =>
  Math.max(1, ...boxes.map((box) => box.lines.length));

/** Colour one column's text by the row's tone. */
export const toneColumn =
  (column: number, tones: CheckTone[]) =>
  (data: CellHookData): void => {
    if (data.section !== 'body' || data.column.index !== column) return;
    const tone = tones[data.row.index];
    if (!tone) return;
    data.cell.styles.textColor = TONE_COLOUR[tone];
    data.cell.styles.fontStyle = 'bold';
  };
