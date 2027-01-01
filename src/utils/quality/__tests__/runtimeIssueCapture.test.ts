// @vitest-environment jsdom
/**
 * Tests for runtimeIssueReporter's global capture: the fetch wrapper, the
 * console and logger sinks, and when a network failure is worth filing.
 *
 * In a file of its own: `installRuntimeIssueCapture` wraps `window.fetch` once
 * and for good, so the reporter's own requests would no longer reach the fetch
 * spy the other reporter tests use (runtimeIssueReporter.test.ts).
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
  getRecentFailedRequestIds,
  installRuntimeIssueCapture,
} from '../runtimeIssueReporter';
import { logger } from '../../logger';
import { setRetriedByCaller } from '../fetchRetryOwnership';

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
