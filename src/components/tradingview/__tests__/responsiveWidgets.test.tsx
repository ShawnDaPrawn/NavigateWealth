import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import Crypto from '../TradingViewCryptoHeatmapWidget';
import Funds from '../TradingViewETFHeatmapWidget';
import Events from '../TradingViewEconomicCalendarWidget';
import Forex from '../TradingViewForexWidget';
import Overview from '../TradingViewMarketOverviewWidget';
import Stocks from '../TradingViewStockHeatmapWidget';
import { TradingViewWidgetWrapper } from '../TradingViewWidgetWrapper';

beforeEach(() => {
  // Keep the embed configuration in the DOM without loading third-party code.
  vi.spyOn(HTMLScriptElement.prototype, 'type', 'set').mockImplementation(function (
    this: HTMLScriptElement,
  ) {
    this.setAttribute('type', 'application/json');
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  [767, '500'],
  [768, '600'],
  [1024, '650'],
  [1280, '700'],
  [1536, '800'],
] as const)('sizes all market panels at a %dpx viewport', (width, height) => {
  vi.stubGlobal('innerWidth', width);
  for (const Widget of [Crypto, Funds, Events, Forex, Overview, Stocks]) {
    const { container, unmount } = render(<Widget />);
    const script = container.querySelector('script')!;
    expect(JSON.parse(script.innerHTML)).toMatchObject({ width: '100%', height });
    unmount();
  }
});

it('discards embedded frames and scripts when changing market panels', () => {
  const panel = (key: string) => (
    <TradingViewWidgetWrapper widgetKey={key}>
      <Overview />
    </TradingViewWidgetWrapper>
  );
  const { container, rerender } = render(panel('first'));
  const oldHost = container.querySelector('script')!.parentElement!;
  oldHost.appendChild(document.createElement('iframe'));
  rerender(panel('second'));
  expect(oldHost.childElementCount).toBe(0);
  expect(container.querySelectorAll('script')).toHaveLength(1);
  expect(container.querySelector('iframe')).toBeNull();
});
