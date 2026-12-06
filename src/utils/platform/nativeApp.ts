/**
 * Is this the Navigate Wealth app from the App Store or Google Play?
 *
 * The store app is a Capacitor shell: a native Android or iOS app whose one
 * screen is a WebView showing this same Vite build (see
 * docs/architecture/mobile-app.md). Almost nothing should care. The few things
 * that must are the ones a browser does differently from a WebView, and they
 * ask here rather than each working it out their own way.
 *
 * WHY THIS READS A GLOBAL INSTEAD OF IMPORTING `@capacitor/core`
 * The native shell puts `window.Capacitor` in the page before any of our code
 * runs, so the answer is already there. Importing the package to read it would
 * add it to the entry chunk every website visitor downloads, to answer a
 * question that is "no" for all of them (`npm run bundle:check` guards that
 * chunk). In a browser the global is absent and this returns false.
 */

import { SITE_ORIGIN } from '../siteOrigin';

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
}

export function isNativeApp(): boolean {
  const bridge = (globalThis as { Capacitor?: CapacitorBridge }).Capacitor;
  try {
    return bridge?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

/**
 * The origin to put in a link that will be opened OUTSIDE the app: a link in
 * an email, or one handed to an auth provider to send the user back to.
 *
 * In a browser that is the page's own origin, which also keeps preview
 * deployments pointing at themselves. In the store app the page's origin is
 * the shell's private address (`https://localhost` on Android,
 * `capacitor://localhost` on iOS), which means nothing in an email, so the
 * link points at the public site instead.
 */
export function linkOrigin(): string {
  return isNativeApp() ? SITE_ORIGIN : window.location.origin;
}
