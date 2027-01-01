// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { isNativeApp, linkOrigin } from '../nativeApp';
import { SITE_ORIGIN } from '../../siteOrigin';

type WithBridge = { Capacitor?: unknown };

function setBridge(bridge: unknown): void {
  (globalThis as WithBridge).Capacitor = bridge;
}

describe('isNativeApp', () => {
  afterEach(() => {
    delete (globalThis as WithBridge).Capacitor;
  });

  it('is false in a browser, where the shell has put nothing in the page', () => {
    expect(isNativeApp()).toBe(false);
  });

  it('is true inside the store app', () => {
    setBridge({ isNativePlatform: () => true });
    expect(isNativeApp()).toBe(true);
  });

  it('is false when the Capacitor web runtime is loaded in a browser', () => {
    setBridge({ isNativePlatform: () => false });
    expect(isNativeApp()).toBe(false);
  });

  it('is false, not a crash, when the global is something else entirely', () => {
    setBridge({
      isNativePlatform: () => {
        throw new Error('not a bridge');
      },
    });
    expect(isNativeApp()).toBe(false);
    setBridge('capacitor');
    expect(isNativeApp()).toBe(false);
  });
});

describe('linkOrigin', () => {
  afterEach(() => {
    delete (globalThis as WithBridge).Capacitor;
  });

  it("is the page's own origin in a browser", () => {
    expect(linkOrigin()).toBe(window.location.origin);
  });

  it('is the public site in the store app, never the shell address', () => {
    setBridge({ isNativePlatform: () => true });
    expect(linkOrigin()).toBe(SITE_ORIGIN);
  });
});
