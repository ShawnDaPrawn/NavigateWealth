/**
 * Browser runtime issue reporter
 * ==============================
 *
 * A deliberately small, in-house take on what Sentry's browser SDK does. It
 * reports to the quality-issues pipeline (admin → Issues) and captures:
 *
 *   - uncaught errors and unhandled promise rejections (wired in App.tsx);
 *   - React render crashes (ErrorBoundary);
 *   - HANDLED errors — anything passed to `logger.error(...)`, and any Error
 *     object passed to `console.error(...)`. Most failures in this app are
 *     caught, logged and turned into a toast; before this they never reached
 *     the dashboard even though the user saw them fail;
 *   - API failures the server cannot report itself: gateway 5xx responses
 *     (function crashed, timed out or out of memory) — recognisable because
 *     they lack our `x-request-id` header — and CONFIRMED network failures
 *     (see "Network failures" below). 5xx answers our own function produced
 *     are recorded server-side, not here;
 *   - errors raised while SIGNED OUT (public site, login, e-sign signer),
 *     through a rate-limited public ingest route.
 *
 * Every report carries breadcrumbs — the last navigations, clicks and API
 * calls — so an issue says what the user was doing, not only what threw.
 *
 * Rule zero: reporting must never create a second failure. Everything here is
 * wrapped, rate-limited, and silent on error.
 */

import { supabaseUrl } from '../supabase/info';
import { createClient } from '../supabase/client';
import { setLoggerErrorSink } from '../logger';
import { refusesAccount } from '../auth/accountRefused';
import { isAutomatedUserAgent } from '../../shared/quality/automatedUserAgent';
import { RUNTIME_REPORTER_VERSION, runtimeReportNoise } from '../../shared/quality/runtimeNoise';
import { checkConnectivityNow, isNetworkFailure } from '../network/connectivity';
import { isRetriedByCaller } from './fetchRetryOwnership';

const API_BASE = `${supabaseUrl}/functions/v1/make-server-91ed8379`;
const REPORT_ENDPOINT = `${API_BASE}/quality-issues/runtime-client`;
const PUBLIC_REPORT_ENDPOINT = `${REPORT_ENDPOINT}/public`;
const MAX_FIELD_LENGTH = 1600;
const SEND_DEBOUNCE_MS = 10000;
/** Hard ceiling per page load, so a render loop cannot flood the endpoint. */
const MAX_REPORTS_PER_MINUTE = 20;
const MAX_BREADCRUMBS = 20;

export type RuntimeIssueKind =
  'window-error' | 'unhandled-rejection' | 'react-error-boundary' | 'handled-error' | 'api-failure';

export interface RuntimeClientIssueInput {
  kind: RuntimeIssueKind;
  /** Error class name ("TypeError"). Kept as `title` for backwards compatibility. */
  title?: string;
  message: string;
  /** The developer's description, e.g. the first argument to logger.error. */
  context?: string;
  severity?: 'error' | 'warning';
  stack?: string;
  componentStack?: string;
  filePath?: string;
  line?: number;
  column?: number;
  /** For api-failure: the request that failed. */
  method?: string;
  path?: string;
  statusCode?: number;
}

// ----------------------------------------------------------------------------
// Dedupe and rate limit
// ----------------------------------------------------------------------------

/** The un-instrumented fetch, so reports never feed back into the capture. */
let nativeFetch: typeof fetch = (...args) => fetch(...args);

const recentlySent = new Map<string, number>();
let windowStartedAt = 0;
let sentInWindow = 0;

/** Errors already reported by one capture path, so another does not repeat them. */
const reportedErrors = new WeakSet<object>();

export function markErrorReported(error: unknown): void {
  if (error && typeof error === 'object') reportedErrors.add(error);
}

function wasErrorReported(error: unknown): boolean {
  return !!error && typeof error === 'object' && reportedErrors.has(error);
}

function truncate(value: string | undefined, maxLength = MAX_FIELD_LENGTH): string | undefined {
  if (!value) return undefined;
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
}

function shouldSend(issue: RuntimeClientIssueInput): boolean {
  const key = [
    issue.kind,
    issue.context,
    issue.message,
    issue.filePath || window.location.pathname,
    issue.line,
    issue.column,
  ].join(':');
  const now = Date.now();
  const lastSentAt = recentlySent.get(key) || 0;

  if (now - lastSentAt < SEND_DEBOUNCE_MS) {
    return false;
  }

  if (now - windowStartedAt > 60000) {
    windowStartedAt = now;
    sentInWindow = 0;
  }
  if (sentInWindow >= MAX_REPORTS_PER_MINUTE) {
    return false;
  }

  sentInWindow += 1;
  recentlySent.set(key, now);
  return true;
}

// ----------------------------------------------------------------------------
// Breadcrumbs
// ----------------------------------------------------------------------------

const breadcrumbs: string[] = [];

/** Path plus the params that name a screen; never the rest of the query. */
function screenPath(href: string): string {
  try {
    const url = new URL(href, window.location.origin);
    const module = url.searchParams.get('module');
    return `${url.pathname}${module ? `?module=${module}` : ''}`;
  } catch {
    return href.split(/[?#]/)[0];
  }
}

export function addBreadcrumb(entry: string): void {
  const time = new Date().toISOString().slice(11, 19);
  breadcrumbs.push(`${time} ${entry}`.slice(0, 200));
  if (breadcrumbs.length > MAX_BREADCRUMBS) breadcrumbs.shift();
}

export function getBreadcrumbs(): string[] {
  return [...breadcrumbs];
}

// ----------------------------------------------------------------------------
// Failed requests
// ----------------------------------------------------------------------------

/**
 * The server stamps every response with `x-request-id` and files its own issue
 * for a 5xx under that id. The browser usually fails a moment later for the
 * same reason ("could not load clients"). Sending the ids of the requests that
 * just failed lets the Issues screen put the two side by side.
 */
const FAILED_REQUEST_WINDOW_MS = 30_000;
const MAX_FAILED_REQUESTS = 5;
const failedRequests: Array<{ id: string; at: number }> = [];

function noteFailedRequest(requestId: string | null): void {
  if (!requestId) return;
  failedRequests.push({ id: requestId.slice(0, 80), at: Date.now() });
  if (failedRequests.length > MAX_FAILED_REQUESTS) failedRequests.shift();
}

/** Ids of the requests that failed in the last half minute, oldest first. */
export function getRecentFailedRequestIds(): string[] {
  const cutoff = Date.now() - FAILED_REQUEST_WINDOW_MS;
  return failedRequests.filter((entry) => entry.at >= cutoff).map((entry) => entry.id);
}

/** The build this bundle came from; 'local' outside a deploy. */
function currentRelease(): string | undefined {
  const buildId = import.meta.env.VITE_NW_BUILD_ID;
  return typeof buildId === 'string' && buildId && buildId !== 'local' ? buildId : undefined;
}

/** When that build's commit was made, so the server can order releases. */
function currentReleaseTime(): string | undefined {
  const builtAt = import.meta.env.VITE_NW_BUILD_TIME;
  return currentRelease() && typeof builtAt === 'string' && builtAt ? builtAt : undefined;
}

/** Test seam. */
export function __resetRuntimeIssueReporterForTests(): void {
  breadcrumbs.length = 0;
  failedRequests.length = 0;
  recentlySent.clear();
  windowStartedAt = 0;
  sentInWindow = 0;
  pageHidden = false;
  lastHiddenAt = 0;
  lastResumedAt = 0;
  leavingSince = 0;
}

// ----------------------------------------------------------------------------
// Sending
// ----------------------------------------------------------------------------

function stringifyUnknown(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  try {
    return JSON.stringify(value, Object.getOwnPropertyNames(value || {}));
  } catch {
    return String(value);
  }
}

async function getAccessToken(): Promise<string | null> {
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    return session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function reportRuntimeClientIssue(issue: RuntimeClientIssueInput): Promise<void> {
  if (typeof window === 'undefined') {
    return;
  }
  // Crawler renderers routinely refuse our cross-origin API calls; what they
  // index comes from the prerendered HTML. See automatedUserAgent.ts.
  if (isAutomatedUserAgent(window.navigator?.userAgent)) {
    return;
  }
  // Stale chunks and scripts an in-app browser injected, whichever capture
  // path they arrive by. The crash paths filter these themselves; a caught
  // error that React or a caller logged used to slip past. A network failure
  // is not judged here: `reportConfirmedNetworkFailure` has already done it.
  if (
    runtimeReportNoise({
      kind: issue.kind,
      message: issue.message,
      stack: issue.stack,
      statusCode: issue.statusCode,
      reporterVersion: RUNTIME_REPORTER_VERSION,
    })
  ) {
    return;
  }
  if (!shouldSend(issue)) {
    return;
  }

  try {
    const accessToken = await getAccessToken();
    const endpoint = accessToken ? REPORT_ENDPOINT : PUBLIC_REPORT_ENDPOINT;

    await nativeFetch(endpoint, {
      method: 'POST',
      // Signed out: no bearer at all. The public route is unauthenticated by
      // design, and the anon key is not a credential (see the anon-key ratchet).
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({
        kind: issue.kind,
        title: truncate(issue.title, 240),
        errorName: truncate(issue.title, 120),
        message: truncate(issue.message),
        context: truncate(issue.context, 240),
        severity: issue.severity,
        stack: truncate(issue.stack, 3000),
        componentStack: truncate(issue.componentStack, 3000),
        filePath: truncate(issue.filePath || window.location.pathname, 240),
        line: issue.line,
        column: issue.column,
        method: issue.method,
        path: truncate(issue.path, 400),
        statusCode: issue.statusCode,
        href: truncate(window.location.href, 500),
        userAgent: truncate(window.navigator.userAgent, 500),
        breadcrumbs: getBreadcrumbs(),
        release: currentRelease(),
        releasedAt: currentReleaseTime(),
        requestIds: getRecentFailedRequestIds(),
        reporterVersion: RUNTIME_REPORTER_VERSION,
      }),
      keepalive: true,
    });
  } catch {
    // Runtime reporting must never create a second user-facing failure.
  }
}

export function runtimeIssueFromUnknown(
  kind: RuntimeIssueKind,
  reason: unknown,
): RuntimeClientIssueInput {
  if (reason instanceof Error) {
    markErrorReported(reason);
    return {
      kind,
      title: reason.name || 'Runtime error',
      message: reason.message || 'Unhandled runtime error',
      stack: reason.stack,
    };
  }

  const message = stringifyUnknown(reason);

  return {
    kind,
    title: 'Runtime error',
    message: message || 'Unhandled runtime error',
  };
}

// ----------------------------------------------------------------------------
// Handled errors (logger.error / console.error)
// ----------------------------------------------------------------------------

/** Errors that are expected in normal use and not worth an issue. */
function isExpectedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { name, statusCode, status } = error as {
    name?: string;
    statusCode?: number;
    status?: number;
  };
  if (name === 'AbortError') return true;
  // The API client's "Network error. Please check your connection.", thrown
  // once its retries are spent. The fetch wrapper has already judged the
  // request underneath it (see "Network failures"), so the wrapped copy a
  // caller logs is the same failure a second time.
  if ((error as { code?: unknown }).code === 'NETWORK_ERROR') return true;
  // Session expiry is handled by the auth layer and self-heals on re-login.
  if (statusCode === 401 || status === 401) return true;
  // So is a suspended or closed account, and a code that has to be entered again.
  return refusesAccount(statusCode ?? status ?? 0, (error as { code?: string }).code);
}

function describeContext(parts: unknown[]): string | undefined {
  const text = parts
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .replace(/%[sdoOc]/g, '')
    .replace(/[:\s]+$/, '')
    .trim();
  return text ? text.slice(0, 200) : undefined;
}

/**
 * Report a caught error. `context` is the developer's own description and
 * becomes the issue's headline, which is why it matters so much for labels.
 */
export function reportHandledError(context: string | undefined, error: unknown): void {
  // A module's own error (TaskApiError, NotesApiError) keeps the one it was made
  // from in `details`, and is the same failure a second time.
  const madeFrom = error instanceof Error && (error as { details?: unknown }).details;
  const known = [error, madeFrom instanceof Error ? madeFrom : undefined];
  if (known.some((each) => wasErrorReported(each) || isExpectedError(each))) return;
  if (!(error instanceof Error) && !context) return;
  markErrorReported(error);

  // Supabase/PostgREST errors are plain objects ({ message, code, details }),
  // not Error instances; read their message rather than dumping JSON.
  const plain =
    error && typeof error === 'object' && !(error instanceof Error)
      ? (error as { message?: unknown; code?: unknown; details?: unknown; name?: unknown })
      : null;
  const plainMessage =
    plain && typeof plain.message === 'string' && plain.message
      ? [plain.message, typeof plain.details === 'string' ? plain.details : '']
          .filter(Boolean)
          .join(': ')
      : undefined;
  const base =
    error instanceof Error
      ? runtimeIssueFromUnknown('handled-error', error)
      : {
          kind: 'handled-error' as const,
          title:
            typeof plain?.name === 'string'
              ? plain.name
              : typeof plain?.code === 'string'
                ? `Error ${plain.code}`
                : 'Handled error',
          message:
            plainMessage ??
            (error === undefined ? context || 'Handled error' : stringifyUnknown(error)),
        };
  const statusCode =
    error && typeof error === 'object'
      ? ((error as { statusCode?: unknown }).statusCode as number | undefined)
      : undefined;

  void reportRuntimeClientIssue({
    ...base,
    kind: 'handled-error',
    context,
    severity: 'warning',
    statusCode: typeof statusCode === 'number' ? statusCode : undefined,
  });
}

// ----------------------------------------------------------------------------
// Installation
// ----------------------------------------------------------------------------

let installed = false;

function describeClickTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const element = target.closest(
    'button, a, [role="button"], [role="tab"], [role="menuitem"], [role="option"]',
  );
  if (!element) return null;
  const label =
    element.getAttribute('aria-label') ||
    element.getAttribute('title') ||
    (element.textContent || '').replace(/\s+/g, ' ').trim();
  const role = element.getAttribute('role') || element.tagName.toLowerCase();
  return `click ${role} "${label.slice(0, 40)}"`;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  return (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
}

/** Our function, Supabase REST, or Supabase Storage — the backends we own. */
function backendPath(url: string): string | null {
  if (url.startsWith(API_BASE)) return url.slice(API_BASE.length).split(/[?#]/)[0] || '/';
  if (url.startsWith(supabaseUrl)) {
    const path = url.slice(supabaseUrl.length).split(/[?#]/)[0];
    if (/^\/(rest|storage)\/v1\//.test(path)) return path;
  }
  return null;
}

function instrumentFetch(): void {
  const original = window.fetch.bind(window);
  nativeFetch = original;

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    if (url.startsWith(REPORT_ENDPOINT)) return original(input, init);
    const path = backendPath(url);
    if (!path) return original(input, init);

    const method = requestMethod(input, init);
    const startedAt = Date.now();
    try {
      const response = await original(input, init);
      addBreadcrumb(`api ${method} ${path} → ${response.status}`);
      // A 5xx WITHOUT our request id was produced by the platform in front of
      // the function (crash, timeout, out of memory) — the server never saw it.
      const requestId = response.headers.get('x-request-id');
      const fromOurFunction = requestId !== null;
      if (response.status >= 500) noteFailedRequest(requestId);
      if (response.status >= 500 && !fromOurFunction) {
        void reportRuntimeClientIssue({
          kind: 'api-failure',
          title: `HTTP ${response.status}`,
          message: `${method} ${path} returned ${response.status} ${response.statusText}`.trim(),
          method,
          path,
          statusCode: response.status,
        });
      }
      return response;
    } catch (error) {
      addBreadcrumb(`api ${method} ${path} → network error`);
      const aborted = error instanceof Error && error.name === 'AbortError';
      if (!aborted) {
        // This wrapper decides whether the failure is worth an issue. Marked
        // either way, so the same TypeError does not come back as a handled
        // error when the caller logs it.
        markErrorReported(error);
        // The caller retries only a network-level TypeError, so its mark
        // counts only for one; any other rejection is the last word.
        const retried =
          isRetriedByCaller(init) && error instanceof TypeError && isNetworkFailure(error);
        if (!retried) {
          void reportConfirmedNetworkFailure({ method, path, error, startedAt });
        }
      }
      throw error;
    }
  };
}

// ----------------------------------------------------------------------------
// Network failures
// ----------------------------------------------------------------------------
//
// fetch() rejects with the same TypeError ("Failed to fetch") whether the
// backend is down or the tab simply stopped waiting: a reload, a navigation, a
// closed tab and a phone going to sleep all cancel the requests in flight, and
// each one used to be filed as an API failure. Between October and December
// 2026 that was every network-failure issue on the Issues screen; the edge logs
// showed the requests had never arrived.
//
// So a network failure is filed only when the page can vouch for it: the tab
// was visible and staying for the whole request, and a probe straight
// afterwards shows the backend host is reachable. What is left is the case
// worth knowing about — the host answers, and our request still got nothing
// (a CORS break, or the gateway dropping the connection).

/** A tab back from the background needs a moment before its network is up. */
const RESUME_GRACE_MS = 5000;
/** How long after `beforeunload` a failure is put down to the page leaving. */
const LEAVING_WINDOW_MS = 10000;

let pageHidden = false;
let lastHiddenAt = 0;
let lastResumedAt = 0;
let leavingSince = 0;

function trackPageLifecycle(): void {
  const hidden = () => {
    pageHidden = true;
    lastHiddenAt = Date.now();
  };
  const resumed = () => {
    pageHidden = false;
    lastResumedAt = Date.now();
    leavingSince = 0;
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hidden();
    else resumed();
  });
  window.addEventListener('pagehide', hidden);
  window.addEventListener('pageshow', resumed);
  // A prompt can still cancel the unload, so this one expires by itself.
  window.addEventListener('beforeunload', () => {
    leavingSince = Date.now();
  });
}

/** False when the tab was leaving, hidden or just back at any point of the request. */
function pageCanVouchFor(startedAt: number): boolean {
  if (navigator.onLine === false) return false;
  if (pageHidden || document.visibilityState === 'hidden') return false;
  if (leavingSince && Date.now() - leavingSince < LEAVING_WINDOW_MS) return false;
  if (lastHiddenAt >= startedAt) return false;
  if (lastResumedAt && startedAt - lastResumedAt < RESUME_GRACE_MS) return false;
  return true;
}

async function reportConfirmedNetworkFailure(failure: {
  method: string;
  path: string;
  error: unknown;
  startedAt: number;
}): Promise<void> {
  try {
    if (!pageCanVouchFor(failure.startedAt)) return;
    const reachable = await checkConnectivityNow();
    // Asked again: the probe took time, and a page on its way out says so late.
    if (!reachable || !pageCanVouchFor(failure.startedAt)) return;
    await reportRuntimeClientIssue({
      kind: 'api-failure',
      title: failure.error instanceof Error ? failure.error.name : 'NetworkError',
      message: failure.error instanceof Error ? failure.error.message : 'Network request failed',
      method: failure.method,
      path: failure.path,
    });
  } catch {
    // Reporting must never create a second failure.
  }
}

function instrumentNavigation(): void {
  const record = () => addBreadcrumb(`navigate ${screenPath(window.location.href)}`);
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (...args: Parameters<History['pushState']>) => {
      const result = original(...args);
      try {
        record();
      } catch {
        // never break navigation
      }
      return result;
    };
  }
  window.addEventListener('popstate', record);
  record();
}

function instrumentConsole(): void {
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    original(...args);
    try {
      const error = args.find((arg) => arg instanceof Error);
      if (!error) {
        // logger.ts prints JSON lines in production; keep only their message.
        const first = typeof args[0] === 'string' ? args[0] : '';
        if (first.startsWith('{"timestamp"')) {
          const parsed = JSON.parse(first) as { message?: string };
          if (parsed.message) addBreadcrumb(`log.error ${parsed.message.slice(0, 120)}`);
          return;
        }
        const text = describeContext(args);
        if (text) addBreadcrumb(`console.error ${text.slice(0, 120)}`);
        return;
      }
      const context = describeContext(args.filter((arg) => arg !== error));
      // Deferred one tick: React logs a caught render error BEFORE the error
      // boundary's componentDidCatch runs, and the boundary is the better
      // reporter (it has the component stack). By the next tick it has marked
      // the error, and this path skips it.
      setTimeout(() => reportHandledError(context, error), 0);
    } catch {
      // never break console.error
    }
  };
}

/**
 * Install the global capture. Idempotent; call once at app start. Window
 * error/rejection listeners stay in App.tsx, which owns the stale-chunk and
 * third-party filtering.
 */
export function installRuntimeIssueCapture(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  try {
    instrumentFetch();
    trackPageLifecycle();
    instrumentNavigation();
    instrumentConsole();
    document.addEventListener(
      'click',
      (event) => {
        const label = describeClickTarget(event.target);
        if (label) addBreadcrumb(label);
      },
      { capture: true, passive: true },
    );
    setLoggerErrorSink((message, error) => reportHandledError(message, error));
  } catch {
    // Capture is best effort; the app must start regardless.
  }
}
