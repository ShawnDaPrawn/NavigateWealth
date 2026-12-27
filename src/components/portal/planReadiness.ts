/**
 * Whether a client's plan has loaded far enough to issue a PDF from it: the
 * portfolio schedule on Policies, the report on Home.
 */

/** What `planReadiness` reads: whether the overview and its needs analyses loaded. */
export interface PlanLoadState {
  fnaStatuses: ReadonlyArray<{ loading?: boolean; status?: string }>;
  fnaFailed?: boolean;
  /** Set when the profile, the policies or their fields could not be read. */
  loadError?: unknown;
}

/**
 * Whether the needs analyses a file states have loaded. They load apart from
 * the profile and policies; a file made before they arrive would say "Not
 * reviewed" for a reviewed client.
 */
export function planReadiness(overview: PlanLoadState): 'ready' | 'loading' | 'failed' {
  // Without the policies a file would state no cover, no savings and no premiums.
  if (overview.loadError) return 'failed';
  // The batch answers one analysis it could not read as `status: 'error'`
  // inside a successful response, so the query itself does not fail.
  if (overview.fnaFailed || overview.fnaStatuses.some((f) => f.status === 'error')) {
    return 'failed';
  }
  return overview.fnaStatuses.some((f) => f.loading) ? 'loading' : 'ready';
}
