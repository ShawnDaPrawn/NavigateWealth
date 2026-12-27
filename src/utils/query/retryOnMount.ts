/** How long a failure stands before opening a screen asks again by itself. */
const FAILURE_STANDS_MS = 5_000;

/**
 * Whether a component that opens may ask again for something that has failed.
 *
 * React Query does so whenever a component that reads the failed query mounts.
 * A screen that shows "Loading" in place of its parts then never stops: it
 * fails, the parts mount, one of them reads the same query, the screen goes
 * back to "Loading" and takes the parts away, and it fails again. The people
 * list in Compliance sent over a hundred requests a second like that, and
 * never said that anything was wrong.
 *
 * So a fresh failure stands. Coming back to the screen later still tries again.
 */
export function retryOnMount(query: { state: { errorUpdatedAt: number } }): boolean {
  return Date.now() - query.state.errorUpdatedAt > FAILURE_STANDS_MS;
}
