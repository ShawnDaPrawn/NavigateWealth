/**
 * What goes in the printed form's cells: label text, answers, the number on a
 * section bar. The grid itself is in `formSheetParts.tsx`.
 */
import type { RenderOptions } from './formSheetParts';

/** Pairs to a row: one to four. */
export function clampPairs(value: unknown, fallback = 2): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(4, Math.max(1, Math.round(n)));
}

/** A label with the required mark the form uses. */
export function labelText(label: string | undefined, required?: boolean): string {
  const text = (label ?? '').trim();
  return required ? `${text} *` : text;
}

/**
 * What goes in an answer cell: the client's answer when there is one; on the
 * builder's page, where a pre-filled answer comes from; otherwise nothing.
 */
export function answerFor(value: unknown, key: string | undefined, options?: RenderOptions) {
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim();
    if (text) return text;
  }
  if (options?.design && key) {
    return <span className="nwf-chip">{key.replace(/^\{\{\s*|\s*\}\}$/g, '')}</span>;
  }
  return null;
}

/** "1." and "1" both print as "1" on the section bar. */
export function sectionNumber(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/\.$/, '');
}
