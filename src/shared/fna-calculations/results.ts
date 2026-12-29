/**
 * Whether a needs analysis has been calculated.
 *
 * Risk keeps its results in `calculations`, Tax in `finalResults`, the rest in
 * `results`. A draft made from a client's own form has none yet: the screens
 * say so instead of drawing empty results, and the server does not publish it.
 */
const RESULT_FIELDS = ['results', 'calculations', 'finalResults'] as const;

export function hasCalculatedResults(analysis: Record<string, unknown>): boolean {
  return RESULT_FIELDS.some((field) => analysis[field] !== null && analysis[field] !== undefined);
}

/** Why the server refuses to publish one that has not been. */
export const NOT_CALCULATED =
  'This analysis has not been calculated yet, so there is nothing to show the client. Calculate it first.';
