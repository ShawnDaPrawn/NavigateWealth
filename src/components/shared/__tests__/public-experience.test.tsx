import { afterEach, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import Crypto from '../../tradingview/TradingViewCryptoHeatmapWidget';
import Overview from '../../tradingview/TradingViewMarketOverviewWidget';
import Funds from '../../tradingview/TradingViewETFHeatmapWidget';
import Events from '../../tradingview/TradingViewEconomicCalendarWidget';
import Forex from '../../tradingview/TradingViewForexWidget';
import Stocks from '../../tradingview/TradingViewStockHeatmapWidget';
import { ErrorAnnouncer, SkipToContent, LiveRegion } from '../AccessibilityHelpers';
import { ImageOptimization } from '../ImageOptimization';
import { FeaturedInsights } from '../FeaturedInsights';
import { useConnectivity } from '../../../hooks/useConnectivity';
import {
  checkConnectivityNow,
  __resetConnectivityForTests,
} from '../../../utils/network/connectivity';
import { useDebouncedValue } from '../../../shared/hooks/useDebouncedValue';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  __resetConnectivityForTests();
});

it.each([
  ['crypto-coins-heatmap', Crypto, 'Crypto heatmap'],
  ['market-overview', Overview, 'Market overview'],
  ['etf-heatmap', Funds, 'ETF heatmap'],
  ['events', Events, 'Economic calendar'],
  ['forex-cross-rates', Forex, 'Forex data'],
  ['stock-heatmap', Stocks, 'Stock heatmap'],
] as const)(
  'configures %s and replaces a failed embed with a readable fallback',
  (id, Widget, label) => {
    const { container } = render(<Widget />);
    const script = container.querySelector('script')!;
    expect(script.src).toBe(
      'https://s3.tradingview.com/external-embedding/embed-widget-' + id + '.js',
    );
    expect(JSON.parse(script.innerHTML)).toMatchObject({ locale: 'en', colorTheme: 'light' });
    fireEvent.error(script);
    expect(screen.getByText(label + ' temporarily unavailable')).toBeTruthy();
    expect(container.querySelector('.tradingview-widget-container')).toBeNull();
  },
);

it('exposes a skip link and live errors, and expires polite updates', () => {
  vi.useFakeTimers();
  render(
    <>
      <SkipToContent targetId="report" />
      <LiveRegion message="Updated" clearAfterMs={300} />
      <ErrorAnnouncer message="Access denied" />
    </>,
  );
  expect(screen.getByRole('link').getAttribute('href')).toBe('#report');
  expect(screen.getByRole('alert').textContent).toBe('Access denied');
  expect(screen.getByRole('status').textContent).toBe('Updated');
  act(() => {
    vi.advanceTimersByTime(300);
  });
  expect(screen.getByRole('status').textContent).toBe('');
});

it('optimises external photographs while leaving local artwork unchanged', () => {
  render(
    <>
      <img src="https://images.unsplash.com/photo-123" alt="City" width={400} />
      <img src="/logo.png" alt="Brand" />
      <ImageOptimization />
    </>,
  );
  const url = new URL(screen.getByAltText('City').getAttribute('src')!);
  expect(url.searchParams.get('w')).toBe('400');
  expect(url.searchParams.get('q')).toBe('85');
  expect(screen.getByAltText('Brand').getAttribute('src')).toBe('/logo.png');
});

it('settles a search after the last edit and cancels pending work at unmount', () => {
  vi.useFakeTimers();
  const { result, rerender, unmount } = renderHook((value) => useDebouncedValue(value, 200), {
    initialProps: 'a',
  });
  rerender('ab');
  act(() => {
    vi.advanceTimersByTime(150);
  });
  rerender('abc');
  act(() => {
    vi.advanceTimersByTime(100);
  });
  expect(result.current).toBe('a');
  act(() => {
    vi.advanceTimersByTime(100);
  });
  expect(result.current).toBe('abc');
  rerender('abcd');
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it('reflects a failed probe and successful retry in subscribed components', async () => {
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Network down'))
    .mockResolvedValueOnce(new Response());
  vi.stubGlobal('fetch', fetchMock);
  const { result } = renderHook(useConnectivity);
  expect(result.current).toBe('online');
  await act(async () => {
    await checkConnectivityNow();
  });
  expect(result.current).toBe('unreachable');
  await act(async () => {
    await checkConnectivityNow();
  });
  expect(result.current).toBe('online');
});

it('links featured published articles to the reader', async () => {
  const article = {
    id: 'one',
    title: 'Investing over time',
    slug: 'over-time',
    is_featured: true,
    status: 'published',
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ data: [article] })));
  render(
    <MemoryRouter>
      <FeaturedInsights />
    </MemoryRouter>,
  );
  expect((await screen.findByText(article.title)).closest('a')?.getAttribute('href')).toContain(
    'over-time',
  );
});
