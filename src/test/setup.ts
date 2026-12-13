/**
 * Global Vitest setup for the SPA test suite (Phase 4).
 *
 * Wired via `setupFiles` in vitest.config.ts so it runs before every test file.
 * Keep this minimal and side-effect-safe — it applies to the whole suite.
 *
 * It guarantees the jsdom DOM is unmounted between tests. React Testing Library
 * already auto-cleans when an `afterEach` global exists (it does under Vitest's
 * `globals: true`), but registering it explicitly makes the guarantee
 * independent of that detection and is harmless where it already runs —
 * `cleanup()` is idempotent.
 */
import { afterAll, afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

// Both Vitest suites load this before test imports. A mocked API client does
// not intercept background fetches such as an unload save. Reject network
// requests here, and fail even if a best-effort caller swallows the rejection.
// Keep URLs, headers and bodies out of the failure report.
const localFetch = globalThis.fetch;
let unexpectedFetch: Error | undefined;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : 'url' in input ? input.url : input.href;
  if (/^(data|blob):/i.test(url)) return localFetch(input, init);
  const failure = new TypeError('Unexpected network fetch in Vitest. Mock it in the test.');
  unexpectedFetch ??= failure;
  throw failure;
};
afterAll(() => {
  if (unexpectedFetch) throw unexpectedFetch;
});

// findBy*/waitFor give up after 1s by default. The public pages load their
// Navigator design lazily, and the first test in each suite pays for that
// import: under coverage instrumentation, or on a busy machine, it can take
// just over a second (1109ms observed), which failed "has one H1" tests while
// the page was rendering correctly. Each test already has 15s
// (vitest.config.ts), so waiting up to 5s for an element costs nothing when the
// element arrives and only slows a test that was going to fail anyway.
configure({ asyncUtilTimeout: 5000 });

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!globalThis.ResizeObserver) {
  globalThis.ResizeObserver = ResizeObserverMock;
}

afterEach(() => {
  cleanup();
});
