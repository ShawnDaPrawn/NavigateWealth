import type { ReactNode } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../App';

const io = vi.hoisted(() => ({
  refresh: vi.fn(),
  report: vi.fn(),
  mark: vi.fn(),
  reload: vi.fn(),
  removeManifest: vi.fn(),
  info: vi.fn(),
  native: false,
  article: false,
  path: '/admin',
}));
let client: QueryClient;
vi.mock('../AppRoutes', () => ({
  AppRoutes: () => {
    client = useQueryClient();
    return <main>Ready</main>;
  },
}));
vi.mock('../router/createAppRouter', async () => {
  const { createMemoryRouter } = await import('react-router');
  return {
    createAppRouter: (element: ReactNode) =>
      createMemoryRouter([{ path: '*', element }], { initialEntries: [io.path] }),
  };
});
vi.mock('../../utils/supabase/client', () => ({
  createClient: () => ({ auth: { refreshSession: io.refresh } }),
}));
vi.mock('../../components/auth/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({ isAuthenticated: true }),
}));
vi.mock('../../components/providers/AdminDataPrefetch', () => ({ AdminDataPrefetch: () => null }));
vi.mock('../../components/providers/QueryCachePersistence', () => ({
  QueryCachePersistence: () => null,
}));
vi.mock('../../components/shared/OfflineScreen', () => ({ OfflineScreen: () => null }));
vi.mock('../../components/shared/ImageOptimization', () => ({ ImageOptimization: () => null }));
vi.mock('../../components/shared/ScrollToTop', () => ({ ScrollToTop: () => null }));
vi.mock('../../components/auth/InactivityManager', () => ({ InactivityManager: () => null }));
vi.mock('../../components/ui/sonner', () => ({
  Toaster: ({ position }: { position: string }) => <aside>{position}</aside>,
}));
vi.mock('@vercel/speed-insights/react', () => ({ SpeedInsights: () => null }));
vi.mock('@vercel/analytics/react', () => ({ Analytics: () => null }));
vi.mock('../../utils/logger', () => ({ logger: { info: io.info, debug: vi.fn() } }));
vi.mock('../../config/env', () => ({ validateEnv: vi.fn(), logEnvironmentInfo: vi.fn() }));
vi.mock('../../utils/pwa/escapeHost', () => ({
  isArticleEscapeHost: () => io.article,
  removeManifestLinkOnEscapeHost: io.removeManifest,
}));
vi.mock('../../utils/platform/nativeApp', () => ({ isNativeApp: () => io.native }));
vi.mock('../../utils/quality/runtimeIssueReporter', () => ({
  markErrorReported: io.mark,
  reportRuntimeClientIssue: io.report,
  runtimeIssueFromUnknown: (kind: string, reason: unknown) => ({ kind, reason }),
}));
vi.mock('../../utils/staleChunkRecovery', async (original) => ({
  ...(await original<typeof import('../../utils/staleChunkRecovery')>()),
  reloadOnceForStaleChunk: io.reload,
}));

const lang = document.documentElement.lang;
const viewport = document.querySelector('meta[name=viewport]');
const register = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  io.native = io.article = false;
  io.path = '/admin';
  register.mockReset().mockResolvedValue({ scope: '/' });
  vi.stubGlobal('dataLayer', []);
  vi.stubGlobal('gtag', undefined);
  vi.stubGlobal('navigator', Object.create(navigator, { serviceWorker: { value: { register } } }));
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  client?.clear();
  if (!viewport) document.querySelector('meta[name=viewport]')?.remove();
  document.documentElement.lang = lang;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['native', 'article'] as const)(
  'skips service worker registration on the %s surface',
  (surface) => {
    io[surface] = true;
    io.path = '/news';
    render(<App />);
    expect(screen.getByText('top-right')).toBeTruthy();
    expect(register).not.toHaveBeenCalled();
    expect(io.removeManifest).toHaveBeenCalledTimes(surface === 'article' ? 1 : 0);
  },
);

it('defers registration until load and keeps the admin screen usable if registration fails', async () => {
  vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  register.mockRejectedValueOnce(new Error('permission denied'));
  const add = vi.spyOn(window, 'addEventListener');
  render(<App />);
  expect(register).not.toHaveBeenCalled();
  const load = add.mock.calls.find(([type]) => type === 'load')![1] as EventListener;
  window.removeEventListener('load', load);
  load(new Event('load'));
  expect(register).toHaveBeenCalledExactlyOnceWith('/service-worker.js');
  await waitFor(() =>
    expect(io.info).toHaveBeenCalledWith('SW registration failed', expect.anything()),
  );
  expect(screen.getByText('bottom-right')).toBeTruthy();
  expect(screen.getByRole('main').textContent).toBe('Ready');
});

// An error here is outside every error screen: until January 2027 it left a blank page.
it.each([
  ['has nothing behind the name', { value: undefined }],
  [
    'refuses it',
    {
      get: () => {
        throw new DOMException('Service worker is disabled', 'SecurityError');
      },
    },
  ],
])('opens in a browser that knows service workers but %s', async (_, serviceWorker) => {
  vi.stubGlobal('navigator', Object.create(navigator, { serviceWorker }));
  render(<App />);
  expect(screen.getByRole('main').textContent).toBe('Ready');
  await waitFor(() =>
    expect(io.info).toHaveBeenCalledWith('SW registration failed', expect.anything()),
  );
});

// Deliver events to just the app listeners. Global dispatch would also reach the test runner.
it('reloads missing bundles, reports ambiguous React errors and ignores injected script failures', () => {
  const add = vi.spyOn(window, 'addEventListener');
  const remove = vi.spyOn(window, 'removeEventListener');
  const { unmount } = render(<App />);
  const listener = (type: string) =>
    add.mock.calls.find(([name]) => name === type)![1] as EventListener;
  const onError = listener('error'),
    onReject = listener('unhandledrejection');
  const preload = listener('vite:preloadError');
  function error(message: string, error?: unknown) {
    const event = new ErrorEvent('error', {
      message,
      error,
      cancelable: true,
      lineno: 9,
      colno: 7,
      filename: 'app.js',
    });
    onError(event);
    return event.defaultPrevented;
  }
  function reject(reason: unknown) {
    const event = Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason });
    onReject(event);
    return event.defaultPrevented;
  }
  const injected = 'Object Not Found Matching Id:1, MethodName:update, ParamCount:4';
  const missing = 'Failed to fetch dynamically imported module';
  const lazy = 'Minified React error #306';
  expect(error(injected)).toBe(true);
  expect(error('', new Error(injected))).toBe(true);
  expect(error('contentWindow is unavailable')).toBe(true);
  expect(error('Cannot listen to the event from the provided iframe')).toBe(true);
  expect(reject({ name: 'AbortError', message: 'Lock broken by another request with steal' })).toBe(
    true,
  );
  expect(reject(injected)).toBe(true);
  expect(io.reload).not.toHaveBeenCalled();
  expect(error(missing)).toBe(true);
  expect(error('', new Error(missing))).toBe(true);
  expect(reject(new Error(missing))).toBe(true);
  expect(reject({ toString: () => missing })).toBe(true);
  const preloadFailure = (message: string) => {
    const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), {
      payload: new TypeError(message),
    });
    preload(event);
    return event.defaultPrevented;
  };
  // Vite resolves a prevented import to `undefined`. The screen then failed with
  // whatever that browser says about reading a property of it, and only Chrome's
  // words were recognised as a replaced build.
  expect(preloadFailure(missing)).toBe(false);
  // A screen without its stylesheet still works until the reload.
  expect(preloadFailure('Unable to preload CSS for /assets/page.css')).toBe(true);
  expect(io.reload).toHaveBeenCalledTimes(6);
  expect(io.report).not.toHaveBeenCalled();

  expect(error(lazy)).toBe(true);
  expect(reject(lazy)).toBe(true);
  expect(io.reload).toHaveBeenCalledTimes(8);
  expect(io.report).toHaveBeenCalledWith({ kind: 'unhandled-rejection', reason: lazy });
  expect(io.report).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Window error', message: lazy }),
  );
  const cause = new TypeError('Invalid record');
  expect(error('', cause)).toBe(false);
  expect(io.mark).toHaveBeenCalledWith(cause);
  expect(io.report).toHaveBeenLastCalledWith({
    kind: 'window-error',
    title: 'TypeError',
    message: 'Unhandled window error',
    stack: cause.stack,
    filePath: 'app.js',
    line: 9,
    column: 7,
  });
  expect(reject(null)).toBe(false);
  expect(io.report).toHaveBeenLastCalledWith({ kind: 'unhandled-rejection', reason: null });
  unmount();
  for (const fn of [onError, onReject, preload])
    expect(remove.mock.calls.some((call) => call[1] === fn)).toBe(true);
});

it.each([401, 403, 503])(
  'handles a %i query without replaying unauthorized requests',
  async (statusCode) => {
    render(<App />);
    const error = Object.assign(new Error('API failed'), { statusCode });
    const queryFn = vi.fn().mockRejectedValue(error);
    io.refresh.mockResolvedValue({ data: { session: { user: { id: 'staff' } } }, error: null });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await expect(client.fetchQuery({ queryKey: ['lookup'], queryFn, retryDelay: 0 })).rejects.toBe(
      error,
    );
    expect(queryFn).toHaveBeenCalledTimes(statusCode === 503 ? 2 : 1);
    expect(io.refresh).toHaveBeenCalledTimes(statusCode === 401 ? 1 : 0);
    expect(invalidate).toHaveBeenCalledTimes(statusCode === 401 ? 1 : 0);
  },
);

it.each(['Auth session missing', 'Provider unavailable'])(
  'does not invalidate the cache after %s',
  async (message) => {
    render(<App />);
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    io.refresh.mockResolvedValue({ data: { session: null }, error: { message } });
    const error = Object.assign(new Error('Expired'), { statusCode: 401 });
    await expect(
      client.fetchQuery({
        queryKey: ['private'],
        queryFn: async () => {
          throw error;
        },
      }),
    ).rejects.toBe(error);
    expect(io.refresh).toHaveBeenCalledOnce();
    expect(invalidate).not.toHaveBeenCalled();
    const recoveryFailure = expect.stringContaining('Global session recovery failed');
    if (message === 'Auth session missing') {
      expect(console.error).not.toHaveBeenCalledWith(recoveryFailure);
    } else {
      expect(console.error).toHaveBeenCalledWith(recoveryFailure);
    }
  },
);
