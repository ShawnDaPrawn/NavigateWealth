import { act, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';

const hooks = vi.hoisted(() => ({
  region: vi.fn(),
  capture: vi.fn(),
  network: vi.fn(),
  analytics: vi.fn(),
  speed: vi.fn(),
  mount: vi.fn(),
}));
vi.mock('../../utils/api/functionRegion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/api/functionRegion')>()),
  installFunctionRegionInterceptor: hooks.region,
}));
vi.mock('../../utils/quality/runtimeIssueReporter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/quality/runtimeIssueReporter')>()),
  installRuntimeIssueCapture: hooks.capture,
}));
vi.mock('../../utils/network/connectivity', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/network/connectivity')>()),
  installConnectivityMonitor: hooks.network,
}));
vi.mock('@vercel/analytics/react', () => ({ Analytics: hooks.analytics }));
vi.mock('@vercel/speed-insights/react', () => ({ SpeedInsights: hooks.speed }));
vi.mock('../../components/auth/AuthContext', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({ isAuthenticated: false, isLoading: false, user: null }),
}));
vi.mock('../../components/providers/AdminDataPrefetch', () => ({ AdminDataPrefetch: () => null }));
vi.mock('../../components/providers/QueryCachePersistence', () => ({
  QueryCachePersistence: () => null,
}));
vi.mock('../../components/esign-signer/SignerLandingPage', () => ({
  default: () => <h1>Sign document</h1>,
}));
vi.mock('react-dom/client', async (importOriginal) => {
  const react = await importOriginal<typeof import('react-dom/client')>();
  return {
    ...react,
    createRoot: (element: HTMLElement) => {
      const root = react.createRoot(element);
      hooks.mount(element, root);
      return root;
    },
  };
});

it('boots the signer deep link after network setup and strips private parameters from every analytics client', async () => {
  const host = document.createElement('div');
  host.id = 'root';
  document.body.appendChild(host);
  const path = location.href;
  const layer = window.dataLayer;
  const gtag = window.gtag;
  const lang = document.documentElement.lang;
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  vi.stubGlobal('scrollTo', vi.fn());
  try {
    history.replaceState(
      null,
      '',
      '/sign?token=private-example&clientId=private-id&utm_source=mail#access_token=private-session',
    );
    await act(async () => {
      await import('../../main');
    });
    expect(hooks.region).toHaveBeenCalledBefore(hooks.capture);
    expect(hooks.capture).toHaveBeenCalledBefore(hooks.network);
    expect(hooks.network).toHaveBeenCalledBefore(hooks.mount);
    expect(hooks.mount.mock.calls[0][0]).toBe(host);
    expect(await screen.findByRole('heading', { name: 'Sign document' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByText('Skip to main content').getAttribute('href')).toBe('#main-content');
    const sent = [hooks.analytics, hooks.speed].map(
      (client) => client.mock.calls[0][0].beforeSend({ url: location.href }).url,
    );
    const config = window.dataLayer?.find((entry) => entry[0] === 'config')?.[2] as {
      page_location: string;
    };
    for (const locationSent of [config.page_location, ...sent]) {
      expect(locationSent).not.toContain('private-');
      expect(locationSent).toContain('utm_source=mail');
    }
    expect(location.search).toContain('token=private-example');
  } finally {
    act(() => {
      hooks.mount.mock.calls[0]?.[1].unmount();
    });
    host.remove();
    document.documentElement.lang = lang;
    window.dataLayer = layer;
    window.gtag = gtag;
    history.replaceState(null, '', path);
    vi.unstubAllGlobals();
  }
}, 30000);
