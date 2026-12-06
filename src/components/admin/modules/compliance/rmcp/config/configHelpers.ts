/** Small pure helpers shared by the RMCP configuration screens. */
import {
  RISK_BANDS,
  RISK_BAND_LABELS,
  type RiskBand,
  type RmcpFramework,
} from '../../../../../../shared/compliance';

let counter = 0;
/** An id for a new factor, question, requirement or rule. */
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}${counter}`;
}

/** A whole number inside a range; the lowest allowed value when the field is empty. */
export function wholeNumber(value: number | undefined, min: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Swap an item with its neighbour. Returns the same array when it cannot move. */
export function move<T>(items: T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= items.length) return items;
  const next = [...items];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export const BAND_OPTIONS = RISK_BANDS.map((band) => ({
  value: band,
  label: RISK_BAND_LABELS[band],
}));

/** The scores a band covers: "25–49". */
export function bandRange(fw: RmcpFramework, band: RiskBand): string {
  if (band === 'low') return `0–${fw.mediumFrom - 1}`;
  if (band === 'medium') return `${fw.mediumFrom}–${fw.highFrom - 1}`;
  return `${fw.highFrom}–100`;
}
