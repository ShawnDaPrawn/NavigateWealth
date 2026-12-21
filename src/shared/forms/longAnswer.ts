/**
 * A details-grid question answered at length: notes, a goal, a reason. It
 * has room for `lines` lines of writing on the printed form and a text box on
 * screen, where a client or an adviser fills the form in. Any other question
 * is a short answer, one line. Pure: no React, no I/O.
 */

/** The most lines one answer box holds: a box this tall fills most of a page. */
export const MAX_ANSWER_LINES = 30;

/** Lines of writing space for a question: 1 for a short answer, up to MAX_ANSWER_LINES. */
export function answerLines(field: { lines?: unknown } | null | undefined): number {
  const lines = Number(field?.lines);
  if (!Number.isFinite(lines) || lines < 2) return 1;
  return Math.min(MAX_ANSWER_LINES, Math.floor(lines));
}

/** Rows for the text box on screen: as many as the paper has, but never a page of them. */
export function screenRows(lines: number): number {
  return Math.min(8, Math.max(3, lines));
}
