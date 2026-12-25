import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { MainLayout } from '../MainLayout';

const state = vi.hoisted(() => ({ accountStatus: '', articleEscape: false }));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { accountStatus: state.accountStatus, applicationStatus: 'approved' },
  }),
}));
vi.mock('../../../site/design', () => ({ SITE_DESIGN: 'legacy' }));
vi.mock('../../../hooks/useIsStandalone', () => ({ useIsStandalone: () => false }));
vi.mock('../../../hooks/useIsArticleBrowserEscape', () => ({
  useIsArticleBrowserEscape: () => state.articleEscape,
}));
vi.mock('../../pwa/StandaloneRedirect', () => ({ StandaloneRedirect: () => null }));
vi.mock('../../pwa/InstallAppPrompt', () => ({ InstallAppPrompt: () => null }));
vi.mock('../../pwa/WebPushRefresher', () => ({ WebPushRefresher: () => null }));
vi.mock('../../pwa/ArticleBrowserRedirect', () => ({
  ArticleBrowserRedirect: () => <p>Open in browser</p>,
}));
vi.mock('../../portal/shell/PortalShell', () => ({
  PortalShell: ({ children }: { children: ReactNode }) => (
    <section aria-label="Portal">{children}</section>
  ),
}));
vi.mock('../Navigation', () => ({
  Navigation: ({ forcePublic }: { forcePublic: boolean }) => (
    <nav>{forcePublic ? 'Public' : 'Signed in'}</nav>
  ),
}));
vi.mock('../Footer', () => ({ Footer: () => <footer>Public footer</footer> }));
vi.mock('../DashboardFooter', () => ({ DashboardFooter: () => <footer>Client footer</footer> }));

const initialUrl = location.href;
afterEach(() => {
  history.replaceState(null, '', initialUrl);
  vi.unstubAllGlobals();
  state.articleEscape = false;
});

function show(path: string, status: string, forcePublic = false) {
  history.replaceState(null, '', path);
  state.accountStatus = status;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MainLayout forcePublicLayout={forcePublic}>Page content</MainLayout>
    </MemoryRouter>,
  );
}

it.each([
  ['/dashboard', 'application_in_progress', true, false],
  ['/application/personal-client', 'application_in_progress', false, false],
  ['/account-type', 'application_in_progress', true, true],
  ['/dashboard', 'submitted_for_review', false, false],
  ['/dashboard', 'declined', false, false],
  ['/admin', 'approved', false, false],
] as const)('shows the correct actions at %s for %s', (path, status, resume, footer) => {
  show(path, status);
  expect(screen.getByRole('main').textContent).toBe('Page content');
  expect(screen.getByRole('navigation').textContent).toBe('Signed in');
  expect(Boolean(screen.queryByText('Resume Application'))).toBe(resume);
  expect(Boolean(screen.queryByText('Client footer'))).toBe(footer);
  expect(screen.queryByText('Public footer')).toBeNull();
});

it.each([false, true])(
  'uses the older approval field in the portal with article handoff %s',
  async (escape) => {
    state.articleEscape = escape;
    await act(async () => {
      show('/dashboard', '');
    });
    const portal = screen.getByRole('region', { name: 'Portal' });
    expect(portal.textContent).toBe(escape ? 'Open in browser' : 'Page content');
    expect(screen.queryByRole('navigation')).toBeNull();
  },
);

it('keeps public navigation for signed-in visitors and avoids flicker between scroll thresholds', () => {
  const frames = vi.fn<(callback: FrameRequestCallback) => number>(() => 1);
  vi.stubGlobal('requestAnimationFrame', frames);
  show('/services', 'approved', true);
  expect(screen.getByRole('navigation').textContent).toBe('Public');
  expect(screen.getByRole('contentinfo').textContent).toBe('Public footer');
  const contactBar = screen.getByText('Get Quote').closest('.max-h-12')!;
  for (const [y, collapsed] of [
    [60, false],
    [61, true],
    [20, true],
    [19, false],
  ] as const) {
    frames.mockClear();
    vi.stubGlobal('scrollY', y);
    fireEvent.scroll(window);
    fireEvent.scroll(window);
    expect(frames).toHaveBeenCalledOnce();
    act(() => frames.mock.calls[0][0](0));
    expect(contactBar.classList.contains(collapsed ? 'max-h-0' : 'max-h-12')).toBe(true);
  }
});
