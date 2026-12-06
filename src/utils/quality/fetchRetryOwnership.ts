/**
 * Which requests will be tried again by the code that made them.
 *
 * The API client retries a request that failed at the network level up to
 * three times. The fetch wrapper in runtimeIssueReporter.ts sees every attempt,
 * and used to file each failed one as an issue, including the ones the next
 * attempt recovered from. The client marks the `RequestInit` of an attempt it
 * will retry; the wrapper leaves those alone and judges only the last attempt,
 * the one whose failure the user is left with.
 *
 * A WeakSet on the init object, not a header or a property on it: a header
 * would have to pass CORS, and a property would travel into `fetch()`.
 */

const willRetry = new WeakSet<object>();

/** Mark (or unmark) one attempt's `RequestInit` as "the caller retries this". */
export function setRetriedByCaller(init: RequestInit, retried: boolean): void {
  if (retried) willRetry.add(init);
  else willRetry.delete(init);
}

export function isRetriedByCaller(init: RequestInit | undefined): boolean {
  return !!init && willRetry.has(init);
}
