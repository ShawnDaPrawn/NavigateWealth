/**
 * Whether a client's plan has loaded far enough to issue a PDF from it: the
 * portfolio schedule on Policies, the report on Home.
 */

/** What `planReadiness` reads: the overview's needs analyses. */
export interface PlanLoadState {
  fnaStatuses: ReadonlyArray<{ loading?: boolean }>;
  fnaFailed?: boolean;
}

/**
 * Whether the needs analyses a file states have loaded. They load apart from
 * the profile and policies; a file made before they arrive would say "Not
 * reviewed" for a reviewed client.
 */
export function planReadiness(overview: PlanLoadState): 'ready' | 'loading' | 'failed' {
  if (overview.fnaFailed) return 'failed';
  return overview.fnaStatuses.some((f) => f.loading) ? 'loading' : 'ready';
}
