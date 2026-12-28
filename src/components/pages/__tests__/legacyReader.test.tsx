import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_ORIGIN } from '../../../utils/siteOrigin';
import { ResourcesPage } from '../ResourcesPage';
import { LinktreePage } from '../LinktreePage';

vi.mock('../../../site/design', () => ({ SITE_DESIGN: 'legacy' }));
vi.mock('../../../utils/supabase/info', () => ({ projectId: 'test', publicAnonKey: 'test-key' }));
const hooks = vi.hoisted(() => ({
  useArticles: vi.fn(),
  useCategories: vi.fn(),
  useMarketNews: vi.fn(),
  usePublishedNewsletters: vi.fn(),
}));
vi.mock('../resources/useNewsletters', () => ({
  usePublishedNewsletters: hooks.usePublishedNewsletters,
}));
vi.mock('../../admin/modules/publications', async () => ({
  ...hooks,
  ...(await import('../../admin/modules/publications/components/InsightsTab')),
  ...(await import('../../admin/modules/publications/components/MarketNewsTab')),
  MarketWatchTab: () => <div>Market data</div>,
  CATEGORY_ICON_MAP: { retirement: 'PiggyBank' },
  formatDate: (value: string) => value.slice(0, 10),
}));

const request = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', request));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.useRealTimers();
});

const categories = [
  { id: 'c1', name: 'Investing', slug: 'invest', icon: 'TrendingUp', description: 'Build wealth' },
  { id: 'c2', name: 'Retirement', slug: 'retirement' },
  { id: 'c3', name: 'Other', slug: 'other', icon: 'unknown' },
];
const articles = [
  { id: 'a1', title: 'Rand outlook', slug: 'rand', category_id: 'c1', excerpt: 'Investing' },
  { id: 'a2', title: 'Pension options', category_name: 'Retirement', excerpt: 'Volatile rand' },
  {
    id: 'a3',
    title: 'Funds',
    category: { name: 'Investing' },
    category_id: 'c1',
    author_name: 'Test editor',
  },
  { id: 'a4', title: 'Unclassified guide', category_slug: 'gone', category_name: 'Uncategorized' },
];
const economic = {
  title: 'Rand firms',
  pubDate: '2026-06-01',
  link: 'https://news.test/rand',
  description: 'Currency markets',
  author: 'Test wire',
};
const news = {
  economicNews: [economic],
  stockMarket: [],
  investingIdeas: [],
  forexNews: [{ ...economic, title: 'Dollar rates', link: 'https://news.test/usd' }],
};

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{pathname + search}</output>;
}
const address = () => screen.getByTestId('address').textContent;
const hero = () => within(screen.getByRole('region', { name: 'Hero' }));
const input = () => hero().getByRole<HTMLInputElement>('textbox');
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const tick = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

function resources(query = '') {
  return render(
    <MemoryRouter initialEntries={['/resources' + query]}>
      <Address />
      <ResourcesPage />
    </MemoryRouter>,
  );
}

describe('Legacy resources', () => {
  const refetch = vi.fn();
  beforeEach(() => {
    hooks.useArticles.mockReturnValue({ articles });
    hooks.useCategories.mockReturnValue({ categories });
    const dataUpdatedAt = Date.UTC(2026, 5, 3);
    hooks.useMarketNews.mockReturnValue({ data: news, refetch, dataUpdatedAt });
    hooks.usePublishedNewsletters.mockReturnValue({ data: [] });
  });

  it('groups published articles by current category ID or name, retaining uncategorized items under All', () => {
    resources('?section=unknown');
    expect(hooks.useArticles).toHaveBeenCalledWith({ status: 'published', view: 'cards' });
    expect(hooks.useCategories).toHaveBeenCalledWith({ activeOnly: true });
    const panel = within(screen.getByRole('tabpanel'));
    expect(panel.getByText('4 articles')).toBeTruthy();
    expect(panel.getByText('Unclassified guide')).toBeTruthy();
    fireEvent.click(panel.getAllByLabelText('View Investing')[0]);
    expect(panel.getByText('2 articles')).toBeTruthy();
    expect(panel.getByText('Build wealth')).toBeTruthy();
    expect(panel.queryByText('Pension options')).toBeNull();
    fireEvent.click(panel.getAllByLabelText('View Retirement')[0]);
    expect(panel.getByText('1 article')).toBeTruthy();
    expect(panel.getByText('Pension options')).toBeTruthy();
  });

  it('restores shared search results across titles, excerpts and cached market news', () => {
    resources('?section=market-updates&q=%20RAND%20');
    expect(input().value).toBe('RAND');
    const [article, pension, wire] = hero().getAllByRole('link');
    expect(article.getAttribute('href')).toBe('/resources/article/rand');
    expect(pension.getAttribute('href')).toBe('/resources/article/a2');
    expect(wire.getAttribute('href')).toBe(economic.link);
    expect(wire.getAttribute('target')).toBe('_blank');
    expect(wire.getAttribute('rel')).toBe('noopener noreferrer');
    expect(wire.textContent).toContain('Currency markets');
    fireEvent.click(pension);
    expect(address()).toBe('/resources/article/a2');
    expect(input().value).toBe('');
  });

  it('debounces edits, finds nested category names and clears the search without losing other parameters', () => {
    vi.useFakeTimers();
    resources('?ref=footer');
    type('Rand');
    tick(200);
    type('investing');
    tick(299);
    expect(address()).toBe('/resources?ref=footer');
    tick(1);
    expect(address()).toBe('/resources?ref=footer&q=investing');
    expect(hero().getAllByRole('link')).toHaveLength(2);
    expect(hero().getByText('Test editor')).toBeTruthy();
    type('income');
    fireEvent.click(hero().getByLabelText('Clear search'));
    tick(300);
    expect(address()).toBe('/resources?ref=footer');
    expect(hero().queryByRole('link')).toBeNull();
    type('missing');
    tick(300);
    expect(hero().getByText('No results found')).toBeTruthy();
    type('');
    tick(300);
    expect(address()).toBe('/resources?ref=footer');
  });

  it('caps broad matches at 15 while the categories are still loading', () => {
    hooks.useCategories.mockReturnValue({ categories: [], isLoading: true });
    const guides = Array.from({ length: 21 }, (_, id) => ({
      title: 'Guide ' + id,
      id: String(id),
    }));
    hooks.useArticles.mockReturnValue({ articles: guides });
    hooks.useMarketNews.mockReturnValue({});
    resources('?q=guide');
    expect(screen.getByText('Loading articles…')).toBeTruthy();
    expect(screen.getByText('Loading categories…')).toBeTruthy();
    expect(hero().getAllByRole('link')).toHaveLength(15);
    expect(hero().getByText('Guide 14')).toBeTruthy();
    expect(hero().queryByText('Guide 15')).toBeNull();
  });

  it('cancels pending searches on tab changes and enables only the active feed', () => {
    vi.useFakeTimers();
    resources('?q=rand&ref=bio');
    expect(hooks.useMarketNews).toHaveBeenLastCalledWith(false);
    type('shares');
    tab('Market News');
    tick(301);
    expect(address()).toBe('/resources?ref=bio&section=market-updates');
    expect(input().value).toBe('');
    expect(hooks.useMarketNews).toHaveBeenLastCalledWith(true);
    expect(screen.getByText('Updated 2026-06-03')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('View Forex News'));
    expect(screen.getByText('Dollar rates')).toBeTruthy();
    fireEvent.click(screen.getByText('Refresh'));
    expect(refetch).toHaveBeenCalledOnce();
    tab('Newsletters');
    expect(hooks.useMarketNews).toHaveBeenLastCalledWith(false);
    expect(hooks.usePublishedNewsletters).toHaveBeenLastCalledWith(true);
    expect(screen.getAllByText('No newsletters yet')).toHaveLength(2);
  });

  it('allows retry when market news has no cached data', () => {
    hooks.useMarketNews.mockReturnValue({ refetch });
    resources('?section=market-updates');
    expect(screen.getByText('No updates available')).toBeTruthy();
    fireEvent.click(screen.getByText('Try Again'));
    expect(refetch).toHaveBeenCalledOnce();
  });
});

describe('Legacy public links', () => {
  function load(settings: object, links?: unknown[]) {
    request.mockResolvedValueOnce(Response.json({ success: true, data: { settings, links } }));
    render(<LinktreePage />);
  }

  it.each([
    ['network failure', () => Promise.reject(new Error('offline'))],
    ['unavailable server', () => Response.json({}, { status: 503 })],
    ['unsuccessful response', () => Response.json({ success: false })],
    ['missing settings', () => Response.json({ success: true, data: { links: [] } })],
  ] as const)('offers a safe route home on %s', async (_, response) => {
    request.mockImplementationOnce(response);
    render(<LinktreePage />);
    expect(screen.getByText('Loading links')).toBeTruthy();
    expect(await screen.findByText('Links unavailable')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe(SITE_ORIGIN);
  });

  it('distinguishes an empty directory from an outage and avoids a redundant title', async () => {
    load({ title: '  NAVIGATE WEALTH  ', showBranding: false });
    expect(await screen.findByText('No links available yet.')).toBeTruthy();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByText(/Independent financial advice/)).toBeTruthy();
    expect(screen.queryByText(/Wealthfront/)).toBeNull();
  });

  it('honours profile settings, omits blank entries and preserves the social destinations', async () => {
    load({
      title: '  Adviser resources  ',
      bio: 'Connect with the team',
      avatarUrl: '/avatar.png',
      showBranding: true,
      socialProfiles: {
        linkedin: 'https://linkedin.com/company/example',
        facebook: ' ',
        twitter: 'https://x.com/example',
        podcast: 'https://audio.test/example',
      },
    });
    expect(await screen.findByRole('heading', { name: 'Adviser resources' })).toBeTruthy();
    expect(screen.getByText('Connect with the team')).toBeTruthy();
    expect(screen.getByAltText('').getAttribute('src')).toBe('/avatar.png');
    expect(screen.getByText(/Wealthfront/)).toBeTruthy();
    const labels = screen.getAllByRole('link').map((a) => a.getAttribute('aria-label'));
    expect(labels).toEqual(['LinkedIn', 'X', 'podcast']);
    expect(screen.getByLabelText('podcast').getAttribute('href')).toBe(
      'https://audio.test/example',
    );
  });

  it('keeps web, email and phone destinations in editorial order and strips tracking only from display labels', async () => {
    const urls = [
      'navigatewealth.co.za/contact/?ref=bio#book',
      'https://navigatewealth.co/resources',
      'https://www.navigatewealth.co/services',
      'mailto:editor@example.test',
      'tel:+27000000000',
      'https://goo.gl/maps/example',
      'https://instagram.com/example',
      'https://linkedin.com/example',
      'https://facebook.com/example',
      'https://x.com/example',
      'https://outside.test/offer?ref=bio',
    ];
    const links = urls.map((url, order) => ({
      id: String(order),
      title: 'Link ' + order,
      url,
      order,
    }));
    load({}, links.reverse());
    expect(await screen.findByText('11 destinations')).toBeTruthy();
    const anchors = screen.getAllByRole('link');
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual([
      SITE_ORIGIN + '/contact?ref=bio#book',
      SITE_ORIGIN + '/resources',
      SITE_ORIGIN + '/services',
      ...urls.slice(3),
    ]);
    for (const link of anchors) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    }
    expect(screen.getByText('editor@example.test')).toBeTruthy();
    expect(screen.getByText('+27000000000')).toBeTruthy();
    expect(screen.getByText('outside.test/offer')).toBeTruthy();
  });

  it('keeps the destination usable when asynchronous click tracking fails', async () => {
    const url = 'https://example.test/guide';
    load({}, [{ id: 'guide', url, title: 'Read', description: 'Savings guide', order: 0 }]);
    const link = await screen.findByRole('link', { name: /Savings guide/ });
    expect(request.mock.calls[0][0]).toMatch(/\/linktree\/public$/);
    request.mockRejectedValueOnce(new Error('offline'));
    link.addEventListener('click', (e) => e.preventDefault(), { once: true });
    vi.useFakeTimers();
    const initial = link.className;
    fireEvent.click(link);
    expect(request).toHaveBeenLastCalledWith(
      expect.stringMatching(/\/linktree\/click\/guide$/),
      expect.objectContaining({ method: 'POST', keepalive: true }),
    );
    expect(link.className).not.toBe(initial);
    tick(500);
    expect(link.className).toBe(initial);
    expect(link.getAttribute('href')).toBe(url);
  });
});
