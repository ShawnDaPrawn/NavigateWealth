/**
 * Big monitors draw the public pages larger (navigator.css, "Big monitors").
 * The page frame asks for that only in a browser that reports an element's
 * place on the screen the standard way inside an enlarged page; any other
 * browser would open the menus and pop-ups in the wrong place, so it keeps the
 * usual size.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('../design', () => ({ SITE_DESIGN: 'navigator', resolveSiteDesign: () => 'navigator' }));
vi.mock('../../components/auth/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false, user: null }),
}));
vi.mock('../../hooks/useIsStandalone', () => ({ useIsStandalone: () => false }));
vi.mock('../../hooks/useIsArticleBrowserEscape', () => ({
  useIsArticleBrowserEscape: () => false,
}));
vi.mock('../../components/pwa/StandaloneRedirect', () => ({ StandaloneRedirect: () => null }));
vi.mock('../../components/pwa/InstallAppPrompt', () => ({ InstallAppPrompt: () => null }));
vi.mock('../layout/NavigatorChrome', () => ({
  NavigatorHeader: () => <header>Website header</header>,
  NavigatorFooter: () => <footer>Website footer</footer>,
}));

/** The public page's frame, as a browser with or without the feature gets it. */
async function pageFrame(): Promise<HTMLElement> {
  const { MainLayout } = await import('../../components/layout/MainLayout');
  render(
    <MemoryRouter>
      <MainLayout>Page content</MainLayout>
    </MemoryRouter>,
  );
  expect(await screen.findByText('Website header')).toBeTruthy();
  return screen.getByRole('main').parentElement as HTMLElement;
}

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(Element.prototype, 'currentCSSZoom');
});

it('enlarges the page where the browser supports it', async () => {
  Object.defineProperty(Element.prototype, 'currentCSSZoom', { configurable: true, value: 1.4 });
  const frame = await pageFrame();
  expect(frame.classList.contains('nw-frame')).toBe(true);
  expect(frame.hasAttribute('data-scales')).toBe(true);
  const { pageScale } = await import('../layout/pageScale');
  expect(pageScale(frame)).toBe(1.4);
});

it('keeps the usual size, still at full width, in an older browser', async () => {
  const frame = await pageFrame();
  expect(frame.classList.contains('nw-frame')).toBe(true);
  expect(frame.hasAttribute('data-scales')).toBe(false);
  const { pageScale } = await import('../layout/pageScale');
  expect(pageScale(frame)).toBe(1);
});
