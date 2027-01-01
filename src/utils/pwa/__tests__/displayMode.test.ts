// @vitest-environment jsdom
/**
 * Tests for the shared PWA display-mode detection.
 *
 * The critical behavior: a genuine installed PWA reads as standalone, but a
 * normal browser tab and — importantly — in-app browsers / WebViews that fake
 * `display-mode: standalone` must read as the website (not standalone).
 */

import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  homeAddress,
  isInAppBrowser,
  isStandaloneDisplay,
  startsOnlyFromItsIcon,
} from '../displayMode';

function setUserAgent(ua: string): void {
  Object.defineProperty(window.navigator, 'userAgent', {
    value: ua,
    configurable: true,
  });
}

function setIosStandalone(value: boolean | undefined): void {
  Object.defineProperty(window.navigator, 'standalone', {
    value,
    configurable: true,
  });
}

function setDisplayModeStandalone(matches: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }),
  );
}

const CHROME_UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

describe('isInAppBrowser', () => {
  afterEach(() => {
    setUserAgent(CHROME_UA);
    vi.unstubAllGlobals();
  });

  it('returns false for a normal mobile Chrome user agent', () => {
    setUserAgent(CHROME_UA);
    expect(isInAppBrowser()).toBe(false);
  });

  it.each([
    ['Facebook', `${CHROME_UA} [FBAN/EMA;FBAV/123.0]`],
    ['Instagram', `${CHROME_UA} Instagram 250.0.0.0`],
    ['WhatsApp', `${CHROME_UA} WhatsApp/2.23`],
    ['LinkedIn', `${CHROME_UA} LinkedInApp`],
    ['WeChat', `${CHROME_UA} MicroMessenger/8.0`],
    ['TikTok', `${CHROME_UA} musical_ly_2023`],
    ['Android WebView', 'Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 Chrome/120 Mobile'],
  ])('returns true inside the %s in-app browser', (_name, ua) => {
    setUserAgent(ua);
    expect(isInAppBrowser()).toBe(true);
  });
});

describe('isStandaloneDisplay', () => {
  afterEach(() => {
    setUserAgent(CHROME_UA);
    setIosStandalone(undefined);
    vi.unstubAllGlobals();
  });

  it('is true for a genuinely installed standalone PWA (normal UA)', () => {
    setUserAgent(CHROME_UA);
    setDisplayModeStandalone(true);
    expect(isStandaloneDisplay()).toBe(true);
    expect(homeAddress()).toBe('/login');
    // Android and a computer hand it links to the website too.
    expect(startsOnlyFromItsIcon()).toBe(false);
  });

  it('is false in a normal browser tab', () => {
    setUserAgent(CHROME_UA);
    setDisplayModeStandalone(false);
    expect(isStandaloneDisplay()).toBe(false);
    expect(homeAddress()).toBe('/');
    expect(startsOnlyFromItsIcon()).toBe(false);
  });

  it('is false in an in-app browser that fakes display-mode: standalone', () => {
    setUserAgent(`${CHROME_UA} [FBAN/EMA;FBAV/123.0]`);
    setDisplayModeStandalone(true);
    expect(isStandaloneDisplay()).toBe(false);
  });

  it('is true for an iOS home-screen web app (navigator.standalone)', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari');
    setIosStandalone(true);
    setDisplayModeStandalone(false);
    expect(isStandaloneDisplay()).toBe(true);
    expect(startsOnlyFromItsIcon()).toBe(true);
  });
});

describe('the store app (Capacitor shell)', () => {
  const ANDROID_SHELL_UA =
    'Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36';

  afterEach(() => {
    delete (globalThis as { Capacitor?: unknown }).Capacitor;
    setUserAgent(CHROME_UA);
    vi.unstubAllGlobals();
  });

  it('is the installed app, although Android gives it a WebView user agent', () => {
    // Without the shell check this reads as somebody else's in-app browser and
    // the app opens on the marketing website instead of the portal.
    (globalThis as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true };
    setUserAgent(ANDROID_SHELL_UA);
    setDisplayModeStandalone(false);
    expect(isInAppBrowser()).toBe(false);
    expect(isStandaloneDisplay()).toBe(true);
    expect(startsOnlyFromItsIcon()).toBe(true);
  });

  it('leaves the same user agent a plain in-app browser when it is not our shell', () => {
    setUserAgent(ANDROID_SHELL_UA);
    setDisplayModeStandalone(true);
    expect(isInAppBrowser()).toBe(true);
    expect(isStandaloneDisplay()).toBe(false);
  });
});
