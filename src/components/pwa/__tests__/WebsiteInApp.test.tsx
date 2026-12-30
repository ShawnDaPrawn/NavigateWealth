import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { WebsiteInApp } from '../WebsiteInApp';

const app = vi.hoisted(() => ({
  installed: true,
  onlyFromItsIcon: false,
  loading: false,
  user: null as null | { role: string; accountStatus: string },
  browser: null as string | null,
}));
vi.mock('../../../utils/pwa/displayMode', () => ({
  isStandaloneDisplay: () => app.installed,
  startsOnlyFromItsIcon: () => app.onlyFromItsIcon,
}));
vi.mock('../../auth/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: Boolean(app.user),
    isLoading: app.loading,
    user: app.user,
  }),
}));
const browserAddress = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/pwa/browserAddress', () => ({ browserAddress }));
const copy = vi.hoisted(() => vi.fn());
vi.mock('@/utils/clipboard', () => ({ copyToClipboard: copy }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const CLIENT = { role: 'client', accountStatus: 'approved' };

beforeEach(() => {
  Object.assign(app, { installed: true, onlyFromItsIcon: false, loading: false, user: null });
  app.browser = null;
  browserAddress.mockImplementation(async (page: string) => app.browser && app.browser + page);
  copy.mockResolvedValue(undefined);
});
afterEach(() => vi.clearAllMocks());

/** Opens the app at an address; every step after it is a press inside the app. */
async function open(...addresses: string[]) {
  const router = createMemoryRouter([{ path: '*', element: <WebsiteInApp /> }], {
    initialEntries: addresses.slice(0, 1),
  });
  await act(async () => {
    render(<RouterProvider router={router} />);
  });
  for (const address of addresses.slice(1)) await act(() => router.navigate(address));
  return router;
}
const shown = (router: Awaited<ReturnType<typeof open>>) => {
  const { pathname, search, hash } = router.state.location;
  return pathname + search + hash;
};
const bar = () => screen.queryByRole('complementary', { name: 'Navigate Wealth app' });

describe('a link that opened the installed app', () => {
  const named = [
    '/?utm=mail#top',
    '/services?utm=mail#risk',
    '/contact?via=mail',
    '/get-quote?service=life',
    '/resources?type=guide#latest',
    '/legal/privacy#cookies',
    '/resources/article/tax-year-end?nt=1#steps',
  ];

  it.each(named)('shows %s, with a way to Log in', async (address) => {
    const router = await open(address);
    expect(await screen.findByRole('button', { name: 'Go to Log in' })).toBeDefined();
    expect(shown(router)).toBe(address);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Go to Log in' })));
    expect(shown(router)).toBe('/login');
    expect(bar()).toBeNull();
  });

  it.each(named)('shows %s to a signed-in client, with a way to the portal', async (address) => {
    app.user = CLIENT;
    const router = await open(address);
    const portal = await screen.findByRole('button', { name: 'Go to my portal' });
    expect(shown(router)).toBe(address);
    await act(async () => fireEvent.click(portal));
    expect(shown(router)).toBe('/dashboard');
    // The page that was read is still there with Back.
    await act(() => router.navigate(-1));
    expect(shown(router)).toBe(address);
  });

  it('says nothing about the portal before it is known who is signed in', async () => {
    app.loading = true;
    await open('/services');
    expect(bar()).toBeNull();
    expect(browserAddress).not.toHaveBeenCalled();
  });
});

describe('"home" in the installed app', () => {
  it.each([
    ['Log in', null, '/login'],
    ['the portal', CLIENT, '/dashboard'],
  ])('leads from a page of the app to %s', async (_, user, portal) => {
    app.user = user;
    const router = await open('/profile', '/');
    await waitFor(() => expect(shown(router)).toBe(portal));
    // Nothing of the detour is left behind.
    await act(() => router.navigate(-1));
    expect(shown(router)).toBe('/profile');
  });

  it('is the first page for somebody who is reading the website', async () => {
    const router = await open('/services', '/');
    expect(shown(router)).toBe('/');
  });

  it('is the first page again with Back', async () => {
    const router = await open('/', '/login');
    await act(() => router.navigate(-1));
    expect(shown(router)).toBe('/');
  });

  it('is Log in where the app opens only from its icon', async () => {
    app.onlyFromItsIcon = true;
    const router = await open('/');
    await waitFor(() => expect(shown(router)).toBe('/login'));
  });
});

describe('the way out to the browser', () => {
  it('is a link to the same page', async () => {
    app.browser = 'https://browser.test';
    const router = await open('/services?utm=mail#risk');
    const link = await screen.findByRole('link', { name: 'Open in browser' });
    expect(link.getAttribute('href')).toBe('https://browser.test/services?utm=mail#risk');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();

    await act(() => router.navigate('/contact'));
    expect(link.getAttribute('href')).toBe('https://browser.test/contact');
  });

  it('is the address to paste where the browser cannot be opened from here', async () => {
    await open('/services?utm=mail#risk');
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Link copied. Paste it in your browser.'),
    );
    expect(copy).toHaveBeenCalledWith('https://www.navigatewealth.co/services?utm=mail#risk');
  });
});

it.each([
  ['the browser', '/services', false],
  ['a page of the portal', '/dashboard', true],
  ['a document to sign', '/sign?token=abc', true],
])('adds nothing to %s', async (_, address, installed) => {
  app.installed = installed;
  const router = await open(address);
  expect(bar()).toBeNull();
  expect(shown(router)).toBe(address);
});

it('leaves the first page of the website to a browser', async () => {
  app.installed = false;
  const router = await open('/dashboard', '/');
  expect(shown(router)).toBe('/');
});
