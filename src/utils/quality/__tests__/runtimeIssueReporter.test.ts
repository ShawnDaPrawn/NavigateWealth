// @vitest-environment jsdom
/**
 * Tests for runtimeIssueReporter.
 * Covers runtimeIssueFromUnknown (pure) and reportRuntimeClientIssue (async, fetch-based).
 * The global capture is in runtimeIssueCapture.test.ts: installing it wraps
 * fetch for good, and reports would then go past these tests' fetch spy.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

// ── Mocks ──────────────────────────────────────────────────────────────────────

const mockGetSession = vi.fn();

vi.mock('../../supabase/client', () => ({
  createClient: () => ({
    auth: { getSession: (...args: unknown[]) => mockGetSession(...args) },
  }),
}));

vi.mock('../../supabase/info', () => ({
  supabaseUrl: 'https://project.supabase.co',
}));

// ── Import after mocks ────────────────────────────────────────────────────────

import {
  __resetRuntimeIssueReporterForTests,
  addBreadcrumb,
  markErrorReported,
  reportHandledError,
  reportRuntimeClientIssue,
  runtimeIssueFromUnknown,
} from '../runtimeIssueReporter';

// ── runtimeIssueFromUnknown ───────────────────────────────────────────────────

describe('runtimeIssueFromUnknown', () => {
  it('extracts message from Error', () => {
    const result = runtimeIssueFromUnknown('window-error', new Error('something broke'));
    expect(result.message).toBe('something broke');
  });

  it('extracts name from Error', () => {
    const err = new TypeError('type mismatch');
    const result = runtimeIssueFromUnknown('window-error', err);
    expect(result.title).toBe('TypeError');
  });

  it('extracts stack from Error', () => {
    const err = new Error('with stack');
    const result = runtimeIssueFromUnknown('unhandled-rejection', err);
    expect(result.stack).toContain('Error');
  });

  it('preserves the kind for Error input', () => {
    const result = runtimeIssueFromUnknown('react-error-boundary', new Error('oops'));
    expect(result.kind).toBe('react-error-boundary');
  });

  it('handles string reason', () => {
    const result = runtimeIssueFromUnknown('window-error', 'script error');
    expect(result.message).toBe('script error');
    expect(result.title).toBe('Runtime error');
  });

  it('handles object reason via JSON.stringify', () => {
    const result = runtimeIssueFromUnknown('window-error', { code: 42 });
    expect(result.message).toContain('42');
  });

  it('handles null reason gracefully', () => {
    const result = runtimeIssueFromUnknown('window-error', null);
    expect(result.message).toBeDefined();
  });

  it('uses fallback title when Error.name is empty', () => {
    const err = new Error('msg');
    Object.defineProperty(err, 'name', { value: '' });
    const result = runtimeIssueFromUnknown('window-error', err);
    expect(result.title).toBe('Runtime error');
  });
});

// ── reportRuntimeClientIssue ──────────────────────────────────────────────────

describe('reportRuntimeClientIssue', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    __resetRuntimeIssueReporterForTests();
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 200 }));
    mockGetSession.mockResolvedValue({ data: { session: { access_token: 'tok123' } } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports through the public endpoint when nobody is signed in', async () => {
    // Signed-out errors (login page, public site, signer flow) used to be
    // dropped here. They now go to the rate-limited public ingest.
    mockGetSession.mockResolvedValue({ data: { session: null } });
    await reportRuntimeClientIssue({ kind: 'window-error', message: 'signed-out-test' });
    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, opts] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/quality-issues\/runtime-client\/public$/);
    expect((opts.headers as Record<string, string>)['Authorization']).toBeUndefined();
  });

  it('sends the breadcrumbs collected so far', async () => {
    addBreadcrumb('click button "Save"');
    await reportRuntimeClientIssue({ kind: 'window-error', message: 'breadcrumb-test' });
    const body = JSON.parse((fetchSpy.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.breadcrumbs.at(-1)).toContain('click button "Save"');
  });

  it('calls fetch with POST when session is valid', async () => {
    await reportRuntimeClientIssue({
      kind: 'window-error',
      message: 'unique-post-test',
      title: 'Error',
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('quality-issues/runtime-client'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('includes Authorization header with access token', async () => {
    await reportRuntimeClientIssue({ kind: 'window-error', message: 'unique-auth-test' });
    expect(fetchSpy).toHaveBeenCalledOnce();
    const callArgs = fetchSpy.mock.calls[0] as [string, RequestInit];
    const opts = callArgs[1];
    expect((opts.headers as Record<string, string>)['Authorization']).toBe('Bearer tok123');
  });

  it('does not throw when fetch fails', async () => {
    fetchSpy.mockRejectedValue(new Error('network error'));
    await expect(
      reportRuntimeClientIssue({ kind: 'window-error', message: 'unique-fail-test' }),
    ).resolves.toBeUndefined();
  });

  it('stays quiet inside a search-engine crawler', async () => {
    // Googlebot's renderer refusing our API call was the Issue Manager's most
    // repeated "Network request failed" finding.
    mockGetSession.mockResolvedValue({ data: { session: null } });
    const agent = vi
      .spyOn(window.navigator, 'userAgent', 'get')
      .mockReturnValue(
        'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/153.0.8010.36 Safari/537.36',
      );
    await reportRuntimeClientIssue({
      kind: 'api-failure',
      message: 'Failed to fetch',
      method: 'GET',
      path: '/publications/articles',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    agent.mockRestore();
  });
});

// ── Handled errors ────────────────────────────────────────────────────────────

describe('reportHandledError', () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    __resetRuntimeIssueReporterForTests();
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 200 }));
    mockGetSession.mockResolvedValue({ data: { session: { access_token: 'tok123' } } });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sentBodies = async () => {
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    return fetchSpy.mock.calls.map((call: unknown[]) =>
      JSON.parse(((call as unknown as [string, RequestInit])[1].body as string) || '{}'),
    );
  };

  it('sends a warning headlined by the developer’s description', async () => {
    reportHandledError('Failed to load client policies', new Error('Server returned 500'));
    const [body] = await sentBodies();
    expect(body).toMatchObject({
      kind: 'handled-error',
      context: 'Failed to load client policies',
      message: 'Server returned 500',
      severity: 'warning',
    });
  });

  it('reads the message out of a plain Supabase error object', async () => {
    reportHandledError('Failed to save client', {
      message: 'duplicate key value violates unique constraint "clients_email_key"',
      code: '23505',
      details: 'Key (email) already exists.',
    });
    const [body] = await sentBodies();
    expect(body.title).toBe('Error 23505');
    expect(body.message).toBe(
      'duplicate key value violates unique constraint "clients_email_key": Key (email) already exists.',
    );
  });

  it('does not report the same error object twice', async () => {
    const error = new Error('once');
    markErrorReported(error);
    reportHandledError('ctx', error);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports a module's own error only when the one it was made from was not dealt with", async () => {
    const made = (details: unknown) => Object.assign(new Error('Could not load'), { details });
    const reported = new Error('once');
    markErrorReported(reported);
    reportHandledError('React Query error', made(reported));
    reportHandledError(
      'React Query error',
      made(Object.assign(new Error('expired'), { statusCode: 401 })),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchSpy).not.toHaveBeenCalled();

    reportHandledError('React Query error', made(new Error('new')));
    const [body] = await sentBodies();
    expect(body.message).toContain('Could not load');
  });

  it('skips expected failures: aborts and expired sessions', async () => {
    reportHandledError('aborted', Object.assign(new Error('x'), { name: 'AbortError' }));
    reportHandledError('expired', Object.assign(new Error('y'), { statusCode: 401 }));
    for (const code of ['TWO_FACTOR_REQUIRED', 'ACCOUNT_SUSPENDED', 'ACCOUNT_DELETED'])
      reportHandledError('refused', Object.assign(new Error(code), { statusCode: 403, code }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // The fetch wrapper has already judged the request under this error; the
  // API client's wrapped copy is the same failure a second time.
  it("skips the API client's network error", async () => {
    reportHandledError(
      'React Query error',
      Object.assign(new Error('Network error. Please check your connection.'), {
        code: 'NETWORK_ERROR',
        statusCode: 0,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // React logs a render error its boundary caught, and that log is a handled
  // error to this reporter. For a stale chunk it was the path every report
  // took, because the boundary itself had deliberately stayed quiet.
  it('stays quiet for a stale chunk, like the crash paths do', async () => {
    reportHandledError(
      'Error handled by React Router default ErrorBoundary',
      new TypeError("Cannot read properties of undefined (reading 'NavigatorHeader')"),
    );
    reportHandledError(undefined, new Error('Unable to preload CSS for /assets/navigator-C.css'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('stays quiet for a script an in-app browser injected', async () => {
    await reportRuntimeClientIssue({
      kind: 'window-error',
      message: 'Error invoking postMessage: Java object is gone',
      stack: 'Error\n at sendDataToNative (iabjs://navigation_performance_logger_android:1:1)',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
