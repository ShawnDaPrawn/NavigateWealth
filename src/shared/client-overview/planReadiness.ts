/**
 * Whether a client's figures have loaded far enough to issue a PDF from them:
 * the portfolio schedule on the client's Policies page, the report on their
 * Home, and the overview an adviser downloads from the client's file.
 */

/** What `planReadiness` reads, of an overview that has finished loading. */
export interface PlanLoadState {
  fnaStatuses: ReadonlyArray<{ status?: string }>;
  /** Set when the profile, the policies, their fields or the analyses could not be read. */
  loadError?: unknown;
}

/**
 * Whether everything a file states could be read. Without the policies it
 * would state no cover, no savings and no premiums; without a needs analysis,
 * "Not reviewed" for an area that is.
 */
export function planReadiness(overview: PlanLoadState): 'ready' | 'failed' {
  // One analysis that could not be read arrives as `status: 'error'` inside a
  // successful answer, so it is no load error.
  const unread = overview.fnaStatuses.some((f) => f.status === 'error');
  return overview.loadError || unread ? 'failed' : 'ready';
}
