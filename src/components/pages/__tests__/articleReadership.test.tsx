import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { toast } from 'sonner';
import { ArticleDetailPage } from '../ArticleDetailPage';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../../utils/supabase/info', () => ({ projectId: 'test', publicAnonKey: 'anon' }));
vi.mock('../../../utils/api/config', () => ({ API_CONFIG: { BASE_URL: 'https://api.test' } }));

const article = {
  id: 'guide',
  slug: 'rates',
  title: 'Rates & returns?',
  content: '<p onclick="ignored()">Welcome</p><p>Risk Warning: Returns vary.</p>',
  excerpt: 'How rates affect savings',
  published_at: '2026-02-15T12:00:00Z',
  updated_at: '2026-03-07T12:00:00',
  type: { name: 'Guide' },
  category: { name: 'Investing' },
  tags: ['Tax year'],
  thumbnail_image_url: '/rates.jpg',
  is_featured: true,
  view_count: 1,
  seo_canonical_url: 'https://example.org/original',
};
const path = '/resources/article/rates';
const cleanLink = location.origin + path + '?via=email#intro';
const originalUrl = location.href;
const report = vi.fn();
const open = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('open', open);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, '', originalUrl);
  sessionStorage.removeItem('nw:article-email-read:recipient');
  sessionStorage.removeItem('nw:article-email-open:recipient');
});

async function visit(overrides = {}, search = '?nt=recipient&via=email#intro') {
  history.replaceState(null, '', path + search);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes('/email-engagement/')) return report(url, init);
      return { ok: true, json: async () => ({ data: { ...article, ...overrides } }) };
    }),
  );
  const view = render(
    <MemoryRouter initialEntries={[path + search]}>
      <Routes>
        <Route path="/resources/article/:slug" element={<ArticleDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
  await advance(0);
  expect(screen.getByRole('heading', { name: article.title })).toBeTruthy();
  return view;
}

async function advance(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

function expectReport(n: number, event: string) {
  expect(report).toHaveBeenNthCalledWith(
    n,
    'https://api.test/publications/email-engagement/' + event,
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ token: 'recipient' }) }),
  );
}

it('counts focused time only and waits for reading depth before recording a read', async () => {
  await visit();
  const body = screen.getByText('Welcome').parentElement!;
  const height = window.innerHeight;
  const rect = vi
    .spyOn(body, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 500, height * 3));
  vi.mocked(document.hasFocus).mockReturnValue(false);
  await advance(50000);
  expect(report).not.toHaveBeenCalled();
  vi.mocked(document.hasFocus).mockReturnValue(true);
  await advance(3999);
  expect(report).not.toHaveBeenCalled();
  await advance(1);
  expectReport(1, 'open');
  await advance(41000);
  expect(report).toHaveBeenCalledTimes(1);
  rect.mockReturnValue(new DOMRect(0, -height * 1.6, 500, height * 3));
  fireEvent.scroll(window);
  await advance(100);
  expectReport(2, 'read');
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('80');
  fireEvent.resize(window);
  expect(report).toHaveBeenCalledTimes(2);
});

it('tracks interaction immediately, keeps reading possible offline and deduplicates a reopened link', async () => {
  report.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
  const view = await visit();
  fireEvent.keyDown(window, { key: 'ArrowDown' });
  expectReport(1, 'open');
  await advance(44999);
  expect(report).toHaveBeenCalledTimes(1);
  await advance(1);
  expectReport(2, 'read');
  expect(screen.getByText('Welcome')).toBeTruthy();
  view.unmount();
  await visit();
  fireEvent.pointerDown(window);
  await advance(46000);
  expect(report).toHaveBeenCalledTimes(2);
});

it('stops tracking on unmount and leaves direct visits untracked', async () => {
  const view = await visit();
  view.unmount();
  await visit({ content: undefined, view_count: 4 }, '');
  expect(screen.getByText('4 views')).toBeTruthy();
  fireEvent.touchStart(window);
  await advance(50000);
  expect(report).not.toHaveBeenCalled();
});

it('preserves metadata, sanitises the printable body and points duplicate editions at the original', async () => {
  await visit();
  for (const text of [
    'Investing',
    'Guide',
    'Tax year',
    'Featured',
    '1 view',
    'Updated March 7, 2026',
  ]) {
    expect(screen.getByText(text)).toBeTruthy();
  }
  expect(screen.getByAltText(article.title).getAttribute('src')).toBe('/rates.jpg');
  expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
    article.seo_canonical_url,
  );
  expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe(
    'noindex, follow',
  );
  const popup = { document: { write: vi.fn(), close: vi.fn() }, onload: vi.fn(), print: vi.fn() };
  open.mockReturnValueOnce(popup);
  fireEvent.click(screen.getByText('Print'));
  const html = popup.document.write.mock.calls[0][0];
  expect(html).toContain('article-callout-warning');
  expect(html).toContain('1 view');
  expect(html).toContain(article.excerpt);
  expect(html).not.toContain('onclick');
  expect(popup.print).not.toHaveBeenCalled();
  popup.onload();
  expect(popup.print).toHaveBeenCalledTimes(1);
});

it('can print without a lead paragraph and reports a blocked print window', async () => {
  await visit({ excerpt: undefined });
  open.mockReturnValueOnce(null);
  fireEvent.click(screen.getByText('Print'));
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Pop-up blocked'));
});

it.each([
  ['LinkedIn', 'www.linkedin.com', { url: cleanLink }],
  ['Facebook', 'www.facebook.com', { u: cleanLink }],
  ['Twitter', 'twitter.com', { url: cleanLink, text: article.title }],
  ['WhatsApp', 'wa.me', { text: article.title + ' — ' + cleanLink }],
] as const)('shares a link without the recipient token on %s', async (name, host, params) => {
  await visit();
  fireEvent.click(screen.getByText('Share'));
  fireEvent.click(screen.getByText('Share on ' + name));
  const target = new URL(open.mock.calls[0][0]);
  expect(target.origin).toBe('https://' + host);
  expect(Object.fromEntries(target.searchParams)).toEqual(params);
  expect(screen.queryByText('Copy Link')).toBeNull();
});

it('dismisses the menu on outside clicks and reports clipboard results for a clean URL', async () => {
  await visit();
  const writeText = vi
    .fn()
    .mockRejectedValueOnce(new Error('Denied'))
    .mockResolvedValueOnce(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  fireEvent.click(screen.getByText('Share'));
  fireEvent.mouseDown(screen.getByText('Copy Link'));
  expect(screen.getByText('Copy Link')).toBeTruthy();
  fireEvent.mouseDown(screen.getByText('Welcome'));
  expect(screen.queryByText('Copy Link')).toBeNull();
  for (const result of [toast.error, toast.success]) {
    fireEvent.click(screen.getByText('Share'));
    fireEvent.click(screen.getByText('Copy Link'));
    await advance(0);
    expect(writeText).toHaveBeenLastCalledWith(cleanLink);
    expect(result).toHaveBeenCalledTimes(1);
  }
});
