/**
 * Push notifications in the browser: can this device have them, turn them on,
 * turn them off, keep the token fresh.
 *
 * WHAT IS LOADED, AND WHEN
 * ------------------------
 * The Firebase SDK is imported only inside `enableWebPush`,
 * `disableWebPush` and `refreshWebPush`, so it is fetched only for a client
 * who has opted in or is opting in. Nothing here is imported by the public
 * site's first page (§13). The store app does not use this file: it registers
 * through its own plugin (`nativePush.ts`), so every entry point here
 * returns early inside the app.
 *
 * WHERE THE TOKEN IS REMEMBERED
 * -----------------------------
 * The device's Firebase token is kept in localStorage under
 * `WEB_PUSH_TOKEN_KEY` while notifications are on, so that signing out can
 * tell the server to stop sending to it without loading Firebase. The token
 * is not a secret, but it is this browser's own, which is why it lives here
 * and not in the account.
 *
 * See docs/architecture/push-notifications.md.
 */
import { isNativeApp } from '../platform/nativeApp';
import { isStandaloneDisplay } from '../pwa/displayMode';
import { pushApi, type WebPushConfig } from './pushApi';
import { describeThisBrowser } from './deviceLabel';
import { WEB_PUSH_OWNER_KEY, WEB_PUSH_REFRESHED_KEY, WEB_PUSH_TOKEN_KEY } from './webPushKeys';

export { WEB_PUSH_OWNER_KEY, WEB_PUSH_REFRESHED_KEY, WEB_PUSH_TOKEN_KEY };

/** How often an opted-in browser tells the server it is still here. */
export const WEB_PUSH_REFRESH_MS = 24 * 60 * 60 * 1000;

const FIREBASE_APP_NAME = 'nw-push';

/**
 * - `supported`: this browser can turn notifications on now.
 * - `needs-install`: an iPhone or iPad in Safari. Apple allows web push only
 *   to a site added to the Home Screen and opened from there.
 * - `unsupported`: this browser cannot show web push at all.
 * - `native`: the store app, which registers through its own plugin.
 */
export type WebPushSupport = 'supported' | 'needs-install' | 'unsupported' | 'native';

export type WebPushState = 'on' | 'off' | 'blocked';

export type EnableResult =
  { ok: true } | { ok: false; reason: 'blocked' | 'dismissed' | 'unsupported' | 'failed' };

function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  // iPadOS reports itself as a Mac; a touch screen gives it away.
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/** Some browsers have nothing behind the name, and some refuse it. */
function serviceWorkers(): ServiceWorkerContainer | null {
  try {
    return navigator.serviceWorker ?? null;
  } catch {
    return null;
  }
}

export function webPushSupport(): WebPushSupport {
  if (isNativeApp()) return 'native';
  if (typeof window === 'undefined') return 'unsupported';
  if (isAppleMobile() && !isStandaloneDisplay()) return 'needs-install';
  const capable = serviceWorkers() && 'PushManager' in window && 'Notification' in window;
  return capable ? 'supported' : 'unsupported';
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private mode or storage full: the server still holds the device.
  }
}

export function storedWebPushToken(): string | null {
  return readStorage(WEB_PUSH_TOKEN_KEY);
}

/**
 * On, off or blocked, for this browser and this person. Given `ownerId`, it
 * is on only when the token was registered for that person: a browser that
 * someone else turned on reads as off until this person turns it on.
 */
export function webPushState(ownerId?: string): WebPushState {
  if (typeof Notification === 'undefined') return 'off';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted' || !storedWebPushToken()) return 'off';
  if (ownerId !== undefined && readStorage(WEB_PUSH_OWNER_KEY) !== ownerId) return 'off';
  return 'on';
}

async function serviceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  const workers = serviceWorkers();
  if (!workers) return null;
  const existing = await workers.getRegistration();
  if (existing) return existing;
  // The worker registers on page load (App.tsx); wait a little for it.
  return Promise.race([
    workers.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
  ]);
}

async function firebaseMessaging(config: WebPushConfig) {
  const [{ getApp, getApps, initializeApp }, messagingModule] = await Promise.all([
    import('firebase/app'),
    import('firebase/messaging'),
  ]);
  if (!(await messagingModule.isSupported())) return null;
  const app = getApps().some((candidate) => candidate.name === FIREBASE_APP_NAME)
    ? getApp(FIREBASE_APP_NAME)
    : initializeApp(
        {
          apiKey: config.apiKey,
          appId: config.appId,
          projectId: config.projectId,
          messagingSenderId: config.messagingSenderId,
        },
        FIREBASE_APP_NAME,
      );
  return { messaging: messagingModule.getMessaging(app), ...messagingModule };
}

async function currentToken(config: WebPushConfig): Promise<string | null> {
  const registration = await serviceWorkerRegistration();
  if (!registration) return null;
  const firebase = await firebaseMessaging(config);
  if (!firebase) return null;
  return firebase.getToken(firebase.messaging, {
    vapidKey: config.vapidKey,
    serviceWorkerRegistration: registration,
  });
}

/**
 * The token this device held before, when Firebase has since rotated it, so
 * the server can tell a rotation of a device someone turned off from a new
 * device (RegisterDeviceInput.previousToken).
 */
function rotatedFrom(token: string): { previousToken?: string } {
  const previous = readStorage(WEB_PUSH_TOKEN_KEY);
  return previous && previous !== token ? { previousToken: previous } : {};
}

async function register(
  token: string,
  ownerId: string | undefined,
  refresh = false,
): Promise<void> {
  await pushApi.register({
    token,
    platform: 'web',
    label: describeThisBrowser(),
    ...(refresh ? { refresh: true, ...rotatedFrom(token) } : {}),
  });
  writeStorage(WEB_PUSH_TOKEN_KEY, token);
  writeStorage(WEB_PUSH_OWNER_KEY, ownerId ?? null);
  writeStorage(WEB_PUSH_REFRESHED_KEY, String(Date.now()));
}

function forgetLocally(): void {
  writeStorage(WEB_PUSH_TOKEN_KEY, null);
  writeStorage(WEB_PUSH_OWNER_KEY, null);
  writeStorage(WEB_PUSH_REFRESHED_KEY, null);
}

/**
 * Ask for permission, get this browser's token and register it.
 *
 * Call it straight from a tap, before anything else is awaited: Safari only
 * shows the permission prompt for a request made inside the user's gesture,
 * which is why the config is passed in rather than fetched here.
 */
export async function enableWebPush(
  config: WebPushConfig,
  ownerId?: string,
): Promise<EnableResult> {
  if (webPushSupport() !== 'supported') return { ok: false, reason: 'unsupported' };
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return { ok: false, reason: 'blocked' };
  if (permission !== 'granted') return { ok: false, reason: 'dismissed' };
  try {
    const token = await currentToken(config);
    if (!token) return { ok: false, reason: 'unsupported' };
    await register(token, ownerId);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/**
 * Stop sending to this browser, and drop its token with Firebase.
 *
 * The server is told first, and the token is forgotten here only once it has
 * agreed: if that request fails (offline, say), this throws and the browser
 * stays on, so the switch still says so and turning off or signing out can
 * try again.
 */
export async function disableWebPush(config: WebPushConfig | null): Promise<void> {
  const token = storedWebPushToken();
  if (token) await pushApi.remove({ token, reason: 'turned_off' });
  forgetLocally();
  if (!config) return;
  try {
    const firebase = await firebaseMessaging(config);
    if (firebase) await firebase.deleteToken(firebase.messaging);
  } catch {
    // The server has already stopped sending to it; Firebase's copy expires.
  }
}

/**
 * Re-register an opted-in browser at most once a day, so the server's
 * `last_seen_at` stays true and a token Firebase rotated is picked up.
 * Does nothing (and loads nothing) for a browser that is not opted in.
 */
export async function refreshWebPush(
  loadConfig: () => Promise<{ enabled: boolean; web: WebPushConfig | null }>,
  now = Date.now(),
  ownerId?: string,
): Promise<'skipped' | 'refreshed' | 'turned-off'> {
  if (webPushSupport() !== 'supported' || webPushState() !== 'on') return 'skipped';
  // Someone else is signed in now: move the device to them at once, rather
  // than leaving it with the last person for up to a day.
  const ownerChanged = ownerId !== undefined && readStorage(WEB_PUSH_OWNER_KEY) !== ownerId;
  const last = Number(readStorage(WEB_PUSH_REFRESHED_KEY) ?? 0);
  if (!ownerChanged && now - last < WEB_PUSH_REFRESH_MS) return 'skipped';
  const config = await loadConfig();
  if (!config.enabled || !config.web) return 'skipped';
  const token = await currentToken(config.web);
  if (!token) {
    forgetLocally();
    return 'turned-off';
  }
  try {
    await register(token, ownerId ?? readStorage(WEB_PUSH_OWNER_KEY) ?? undefined, true);
  } catch (error) {
    // Turned off from somewhere else: the client's other device, or an
    // adviser. A refresh must not turn it back on, so this browser lets go
    // of the token and reads as off until the client turns it on here.
    if ((error as { code?: unknown } | null)?.code === 'PUSH_DEVICE_REVOKED') {
      forgetLocally();
      return 'turned-off';
    }
    throw error;
  }
  return 'refreshed';
}
