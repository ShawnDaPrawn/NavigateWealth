/**
 * Tests for runtimeIssueReporter.
 * Covers runtimeIssueFromUnknown (pure) and reportRuntimeClientIssue (async, fetch-based).
 */

import { describe, expect, it, vi, beforeAll, beforeEach, afterEach } from 'vitest';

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

// The reporter asks the connectivity monitor whether the backend is reachable
// before it files a network failure. The answer is the test's to give.
const connectivity = vi.hoisted(() => ({ checkNow: vi.fn<() => Promise<boolean>>() }));

vi.mock('../../network/connectivity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../network/connectivity')>()),
  checkConnectivityNow: () => connectivity.checkNow(),
}));

// ── Import after mocks ────────────────────────────────────────────────────────

import {
  __resetRuntimeIssueReporterForTests,
  addBreadcrumb,
  getRecentFailedRequestIds,
  installRuntimeIssueCapture,
  markErrorReported,
  reportHandledError,
  reportRuntimeClientIssue,
  runtimeIssueFromUnknown,
} from '../runtimeIssueReporter';
import { logger } from '../../logger';
import { setRetriedByCaller } from '../fetchRetryOwnership';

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

  it('skips expected failures: aborts and expired sessions', async () => {
    reportHandledError('aborted', Object.assign(new Error('x'), { name: 'AbortError' }));
    reportHandledError('expired', Object.assign(new Error('y'), { statusCode: 401 }));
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

// ── Global capture ────────────────────────────────────────────────────────────

describe('installRuntimeIssueCapture', () => {
  // Installed once for the file: it wraps window.fetch and console.error.
  const upstream = vi.fn<typeof fetch>();
  let reports: Array<Record<string, unknown>>;

  beforeAll(() => {
    window.fetch = ((...args: Parameters<typeof fetch>) => upstream(...args)) as typeof fetch;
    installRuntimeIssueCapture();
  });

  beforeEach(() => {
    __resetRuntimeIssueReporterForTests();
    reports = [];
    mockGetSession.mockResolvedValue({ data: { session: { access_token: 'tok123' } } });
    connectivity.checkNow.mockReset();
    connectivity.checkNow.mockResolvedValue(true);
    setVisibility('visible');
    upstream.mockReset();
    upstream.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : (input as Request).url;
      if (url.includes('/quality-issues/runtime-client')) {
        reports.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 200 });
    });
  });

  const API = 'https://project.supabase.co/functions/v1/make-server-91ed8379';

  function setVisibility(state: 'visible' | 'hidden') {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  }
  function changeVisibility(state: 'visible' | 'hidden') {
    setVisibility(state);
    document.dispatchEvent(new Event('visibilitychange'));
  }
  const failToFetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  describe('network failures', () => {
    it('files one once the page is visible and the backend is reachable', async () => {
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow('Failed to fetch');

      await vi.waitFor(() => expect(reports).toHaveLength(1));
      expect(reports[0]).toMatchObject({
        kind: 'api-failure',
        method: 'GET',
        path: '/clients',
        message: 'Failed to fetch',
        reporterVersion: 2,
      });
      expect(reports[0].statusCode).toBeUndefined();
    });

    it('stays quiet when the backend is unreachable: that is the connection', async () => {
      connectivity.checkNow.mockResolvedValue(false);
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);
    });

    it('stays quiet when the tab is in the background', async () => {
      changeVisibility('hidden');
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);
      expect(connectivity.checkNow).not.toHaveBeenCalled();
    });

    it('stays quiet for a request that was in flight when the tab went away', async () => {
      upstream.mockImplementationOnce(async () => {
        // The phone was locked and woken while the request was out.
        changeVisibility('hidden');
        changeVisibility('visible');
        throw new TypeError('Failed to fetch');
      });
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);
    });

    it('stays quiet for a request sent the moment the tab came back', async () => {
      changeVisibility('hidden');
      changeVisibility('visible');
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);
    });

    it('stays quiet when the page is on its way out', async () => {
      window.dispatchEvent(new Event('beforeunload'));
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);
    });

    it('stays quiet when the page starts leaving while the probe is out', async () => {
      connectivity.checkNow.mockImplementation(async () => {
        window.dispatchEvent(new Event('pagehide'));
        return true;
      });
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);
      window.dispatchEvent(new Event('pageshow'));
    });

    it('leaves an attempt the caller will retry, and judges the last one', async () => {
      const init: RequestInit = { method: 'GET' };

      setRetriedByCaller(init, true);
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`, init)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);

      setRetriedByCaller(init, false);
      upstream.mockImplementationOnce(failToFetch);
      await expect(window.fetch(`${API}/clients`, init)).rejects.toThrow();
      await vi.waitFor(() => expect(reports).toHaveLength(1));
    });

    it('judges a marked attempt that failed in a way the caller does not retry', async () => {
      const init: RequestInit = { method: 'GET' };
      setRetriedByCaller(init, true);
      upstream.mockImplementationOnce(async () => {
        throw new Error('socket closed');
      });
      await expect(window.fetch(`${API}/clients`, init)).rejects.toThrow();
      await vi.waitFor(() => expect(reports).toHaveLength(1));
    });

    it('does not file the same failure again when the caller logs it', async () => {
      connectivity.checkNow.mockResolvedValue(false);
      upstream.mockImplementationOnce(failToFetch);
      const error = await window.fetch(`${API}/clients`).catch((e: unknown) => e);
      console.error('Sign out error:', error);
      await settle();
      expect(reports).toHaveLength(0);
    });

    it('never reports an aborted request', async () => {
      upstream.mockImplementationOnce(async () => {
        throw Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });
      });
      await expect(window.fetch(`${API}/clients`)).rejects.toThrow();
      await settle();
      expect(reports).toHaveLength(0);
    });
  });

  it('reports a gateway 5xx the function never saw (no x-request-id)', async () => {
    upstream.mockImplementationOnce(async () => new Response('upstream timeout', { status: 504 }));
    const res = await window.fetch(`${API}/clients/12/policies?x=1`);
    expect(res.status).toBe(504);

    await vi.waitFor(() => expect(reports).toHaveLength(1));
    expect(reports[0]).toMatchObject({
      kind: 'api-failure',
      method: 'GET',
      path: '/clients/12/policies',
      statusCode: 504,
    });
  });

  it('leaves 5xx answers from our own function to the server-side recorder', async () => {
    upstream.mockImplementationOnce(
      async () => new Response('{}', { status: 500, headers: { 'x-request-id': 'abc12345' } }),
    );
    await window.fetch(`${API}/tasks`);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(reports).toHaveLength(0);
  });

  it('records API calls as breadcrumbs without their query strings', async () => {
    await window.fetch(`${API}/esign/verify?token=secret-token-value`);
    upstream.mockImplementationOnce(async () => new Response('', { status: 502 }));
    await window.fetch(`${API}/boom`);

    await vi.waitFor(() => expect(reports).toHaveLength(1));
    const crumbs = (reports[0].breadcrumbs as string[]).join('\n');
    expect(crumbs).toContain('api GET /esign/verify → 200');
    expect(crumbs).not.toContain('secret-token-value');
  });

  describe('release and failed requests', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('names the build the bundle came from', async () => {
      vi.stubEnv('VITE_NW_BUILD_ID', '8f78319c9f13e0d137304dd2df458ccf328a1987');
      logger.error('Failed to save note', new Error('constraint violated'));
      await vi.waitFor(() => expect(reports).toHaveLength(1));
      expect(reports[0].release).toBe('8f78319c9f13e0d137304dd2df458ccf328a1987');
    });

    it('says when that build was committed, so releases can be put in order', async () => {
      vi.stubEnv('VITE_NW_BUILD_ID', '8f78319c9f13e0d137304dd2df458ccf328a1987');
      vi.stubEnv('VITE_NW_BUILD_TIME', '2026-12-06T10:15:00.000Z');
      logger.error('Failed to save note', new Error('constraint violated'));
      await vi.waitFor(() => expect(reports).toHaveLength(1));
      expect(reports[0].releasedAt).toBe('2026-12-06T10:15:00.000Z');
    });

    it('names no build outside a deploy', async () => {
      vi.stubEnv('VITE_NW_BUILD_ID', 'local');
      logger.error('Failed to save note', new Error('constraint violated'));
      await vi.waitFor(() => expect(reports).toHaveLength(1));
      expect(reports[0].release).toBeUndefined();
      expect(reports[0].releasedAt).toBeUndefined();
    });

    it('sends the id of the server request that just failed', async () => {
      upstream.mockImplementationOnce(
        async () =>
          new Response('{"error":"boom"}', {
            status: 500,
            headers: { 'x-request-id': 'req-abc-12345678' },
          }),
      );
      await window.fetch(`${API}/clients`);
      // The server files its own issue for that 500. The browser's report is
      // the screen failing a moment later, and it names the request.
      logger.error('Failed to load clients', new Error('Request failed with status 500'));

      await vi.waitFor(() => expect(reports).toHaveLength(1));
      expect(reports[0].kind).toBe('handled-error');
      expect(reports[0].requestIds).toEqual(['req-abc-12345678']);
      expect(getRecentFailedRequestIds()).toEqual(['req-abc-12345678']);
    });

    it('does not send the id of a request that succeeded', async () => {
      upstream.mockImplementationOnce(
        async () =>
          new Response('{}', { status: 200, headers: { 'x-request-id': 'req-fine-1234' } }),
      );
      await window.fetch(`${API}/clients`);
      logger.error('Failed to save note', new Error('constraint violated'));

      await vi.waitFor(() => expect(reports).toHaveLength(1));
      expect(reports[0].requestIds).toEqual([]);
    });

    it('forgets a failed request after half a minute, and keeps only the last five', async () => {
      const failWith = (id: string) =>
        upstream.mockImplementationOnce(
          async () => new Response('', { status: 503, headers: { 'x-request-id': id } }),
        );
      for (let i = 1; i <= 7; i += 1) {
        failWith(`req-number-${i}`);
        await window.fetch(`${API}/thing-${i}`);
      }
      expect(getRecentFailedRequestIds()).toEqual([3, 4, 5, 6, 7].map((i) => `req-number-${i}`));

      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 31_000);
      expect(getRecentFailedRequestIds()).toEqual([]);
      clock.mockRestore();
    });
  });

  it('forwards logger.error to the dashboard', async () => {
    logger.error('Failed to save note', new Error('constraint violated'));
    await vi.waitFor(() => expect(reports).toHaveLength(1));
    expect(reports[0]).toMatchObject({
      kind: 'handled-error',
      context: 'Failed to save note',
      message: 'constraint violated',
    });
  });

  it('captures an Error passed to console.error, with its description', async () => {
    console.error('Error loading documents:', new TypeError('docs.map is not a function'));
    await vi.waitFor(() => expect(reports).toHaveLength(1));
    expect(reports[0]).toMatchObject({
      kind: 'handled-error',
      context: 'Error loading documents',
      message: 'docs.map is not a function',
    });
  });
});
