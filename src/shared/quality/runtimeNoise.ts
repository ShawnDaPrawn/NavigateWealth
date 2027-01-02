/**
 * Browser reports that can never lead to a fix
 * ============================================
 *
 * One list, read by both ends of the runtime-issue pipeline: the browser
 * reporter (`utils/quality/runtimeIssueReporter.ts`) uses it to stay quiet, and
 * the ingest routes (`quality-issues-routes.ts`) use it to refuse the same
 * report from a bundle cached before the reporter learned to. Without the
 * server half, a tab that was open across a deploy keeps filing the old noise
 * and reopens issues that were closed for good reason.
 *
 * Three kinds of report are named here. Each one filled the Issues screen for
 * weeks (see docs/INCIDENTS.md, 2026-12-06):
 *
 *   stale chunk   the page asked for a file of a build that has been replaced.
 *                 The app reloads once and the visitor carries on. The crash and
 *                 unhandled-rejection paths already dropped these; a caught
 *                 error that React or a caller logged did not, and that was the
 *                 path most of them arrived by.
 *   injected      a script an in-app browser puts into the page (a social
 *                 app's WebView, a reader mode) threw. Nothing here calls it.
 *   unconfirmed   a request "failed to fetch" and nothing checked why. A tab
 *                 that is closing, reloading or asleep cancels its own requests,
 *                 and the browser reports each as a network failure. The
 *                 reporter now confirms before it files one, and says so with
 *                 `reporterVersion`; a report without it is from an old bundle.
 */

/**
 * Suffixes of this codebase's lazy-loaded named exports, the
 * `.then((m) => ({ default: m.<Name> }))` idiom. `utils/staleChunkRecovery.ts`
 * explains how the list is derived, and its test fails when a new lazy export
 * uses a suffix that is not here.
 */
export const LAZY_EXPORT_SUFFIXES = [
  'Accuracy',
  'Builder',
  'Dashboard',
  'Dialog',
  'Drawer',
  'Footer',
  'Form',
  'Full',
  'Gathering',
  'Generator',
  'Handoff',
  'Header',
  'History',
  'Insights',
  'Inspector',
  'Interface',
  'Library',
  'Manager',
  'Modal',
  'Module',
  'Page',
  'Panel',
  'Picker',
  'Preview',
  'Queue',
  'Refresher',
  'Renderer',
  'Repository',
  'Route',
  'Section',
  'Selection',
  'Step',
  'Studio',
  'Subscribers',
  'Tab',
  'Tool',
  'View',
  'Viewer',
  'Wizard',
];

// These can only mean a file of a replaced build: safe to reload on, and safe
// to leave unreported.
const DEFINITIVE_STALE_CHUNK_PATTERNS = [
  // The same failure in Chrome's, Firefox's and Safari's words.
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /chunkloaderror/i,
  // Vite's own preload helper, when a chunk's stylesheet is gone.
  /unable to preload css for/i,
  new RegExp(
    `[Cc]annot read propert(?:y|ies) of undefined \\(reading ["'](?:default|[A-Z][A-Za-z0-9]*(?:${LAZY_EXPORT_SUFFIXES.join('|')}))["']\\)`,
  ),
];

// Minified React errors #283 and #306: a lazy promise resolved to something
// that is not a component. Usually a stale chunk, but a miswired lazy() throws
// the same thing, so it reloads and is still reported.
const AMBIGUOUS_LAZY_INVARIANT_PATTERN = /minified react error #(?:283|306)\b/i;

/** A stale-chunk shape that cannot be anything else. */
export function isDefinitiveStaleChunkText(text: string): boolean {
  return DEFINITIVE_STALE_CHUNK_PATTERNS.some((pattern) => pattern.test(text));
}

/** A definitive or an ambiguous stale-chunk shape: enough to reload once. */
export function isStaleChunkText(text: string): boolean {
  return isDefinitiveStaleChunkText(text) || AMBIGUOUS_LAZY_INVARIANT_PATTERN.test(text);
}

const INJECTED_SCRIPT_PATTERNS = [
  // "Object Not Found Matching Id:1, MethodName:update, ParamCount:4"
  /object not found matching id:\s*\d+,\s*methodname:\s*\w+,\s*paramcount:\s*\d+/i,
  // An Android WebView bridge whose native side has gone away.
  /java object is gone/i,
];

/** Stack frames from a script an in-app browser injected (`iabjs://…`). */
const INJECTED_SCRIPT_STACK_PATTERN = /\biabjs:\/\//i;

/**
 * Chrome's notice that a ResizeObserver callback could not finish in one
 * frame. It is delivered as a window error but nothing threw, and the
 * observers are retried on the next frame.
 */
const BENIGN_BROWSER_NOTICE_PATTERN =
  /^resizeobserver loop (?:limit exceeded|completed with undelivered notifications)/i;

/** A script someone else put in the page, or a browser notice that is not an error. */
export function isThirdPartyRuntimeNoise(message: string, stack = ''): boolean {
  return (
    INJECTED_SCRIPT_PATTERNS.some((pattern) => pattern.test(message)) ||
    INJECTED_SCRIPT_STACK_PATTERN.test(stack) ||
    BENIGN_BROWSER_NOTICE_PATTERN.test(message.trim())
  );
}

/**
 * The reporter's wire version. Version 2 files a network failure only once the
 * tab is known to be visible, staying, and able to reach the backend.
 */
export const RUNTIME_REPORTER_VERSION = 2;

export type RuntimeReportNoise = 'stale-chunk' | 'third-party-script' | 'unconfirmed-network';

/**
 * Why a browser report should not be stored, or `null` when it should.
 *
 * `statusCode` is what tells a network failure from a gateway error: a request
 * that got any HTTP answer carries one, and those are never dropped here.
 */
export function runtimeReportNoise(report: {
  kind?: unknown;
  message?: unknown;
  stack?: unknown;
  statusCode?: unknown;
  reporterVersion?: unknown;
}): RuntimeReportNoise | null {
  const message = typeof report.message === 'string' ? report.message : '';
  const stack = typeof report.stack === 'string' ? report.stack : '';
  if (isDefinitiveStaleChunkText(message)) return 'stale-chunk';
  if (isThirdPartyRuntimeNoise(message, stack)) return 'third-party-script';
  const confirmed =
    typeof report.reporterVersion === 'number' &&
    report.reporterVersion >= RUNTIME_REPORTER_VERSION;
  if (report.kind === 'api-failure' && typeof report.statusCode !== 'number' && !confirmed) {
    return 'unconfirmed-network';
  }
  return null;
}
