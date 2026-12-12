/**
 * Push notifications in the store app: ask, register, keep fresh, open a tap.
 *
 * The store app gets its Firebase token from `@capacitor-firebase/messaging`
 * (linked into android/ and ios/, docs/architecture/mobile-app.md), and sends
 * it to the same `notifications` routes the browser uses, with platform
 * `android` or `ios`. The server needs nothing else: one sender serves every
 * platform.
 *
 * WHAT IS LOADED, AND WHEN
 * ------------------------
 * The plugin is imported only here, lazily, and only when `isNativeApp()` is
 * true, so the website never downloads it (§8.8, §13). Every entry point
 * returns early outside the app.
 *
 * WHERE THE TOKEN IS REMEMBERED
 * -----------------------------
 * Under the same localStorage key as the browser's (`WEB_PUSH_TOKEN_KEY`):
 * a device is either a browser or the app, never both, and signing out
 * (`pushSignOut.ts`) then stops either kind without loading anything. The
 * person it was registered for is kept beside it (`WEB_PUSH_OWNER_KEY`), so
 * the switch reads as off for anyone else, and the install moves to whoever
 * is signed in now as soon as they open the portal.
 *
 * iPhones need the Apple push key in Firebase before a token arrives (ROADMAP
 * §9b item 1); until then `getToken` fails and the switch says so.
 *
 * See docs/architecture/push-notifications.md.
 */
import { isSafePortalLink, type PushPlatform } from '../../shared/notifications/pushKinds';
import { isNativeApp } from '../platform/nativeApp';
import { pushApi } from './pushApi';
import { WEB_PUSH_OWNER_KEY, WEB_PUSH_REFRESHED_KEY, WEB_PUSH_TOKEN_KEY } from './webPushKeys';

/** How often the app tells the server it is still here. */
export const NATIVE_PUSH_REFRESH_MS = 24 * 60 * 60 * 1000;

export type NativePushState = 'on' | 'off' | 'blocked';

export type NativeEnableResult =
  { ok: true } | { ok: false; reason: 'blocked' | 'dismissed' | 'unsupported' | 'failed' };

/** The part of `@capacitor-firebase/messaging` this file uses. */
export interface MessagingPlugin {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  isSupported(): Promise<{ isSupported: boolean }>;
  getToken(): Promise<{ token: string }>;
  deleteToken(): Promise<void>;
  addListener(
    eventName: 'notificationActionPerformed',
    listener: (event: { notification: { data?: unknown } }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'tokenReceived',
    listener: (event: { token: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

let loadPlugin: () => Promise<MessagingPlugin> = async () => {
  const module = await import('@capacitor-firebase/messaging');
  return module.FirebaseMessaging as unknown as MessagingPlugin;
};

/** Tests only: answer with a fake plugin instead of importing the real one. */
export function setMessagingPluginLoaderForTests(loader: () => Promise<MessagingPlugin>): void {
  loadPlugin = loader;
}

interface CapacitorBridge {
  getPlatform?: () => string;
}

/** `android` or `ios` inside the store app; null anywhere else. */
export function nativePushPlatform(): Extract<PushPlatform, 'android' | 'ios'> | null {
  if (!isNativeApp()) return null;
  const bridge = (globalThis as { Capacitor?: CapacitorBridge }).Capacitor;
  const platform = bridge?.getPlatform?.();
  return platform === 'android' || platform === 'ios' ? platform : null;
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
    // Storage unavailable: the server still holds the device.
  }
}

function label(platform: 'android' | 'ios'): string {
  return platform === 'ios' ? 'Navigate Wealth app on iPhone' : 'Navigate Wealth app on Android';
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
  platform: 'android' | 'ios',
  token: string,
  ownerId: string | undefined,
  refresh = false,
): Promise<void> {
  await pushApi.register({
    token,
    platform,
    label: label(platform),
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
 * On, off or blocked, for this app install and this person. Given `ownerId`,
 * it is on only when the token was registered for that person.
 */
export async function nativePushState(ownerId?: string): Promise<NativePushState> {
  if (!nativePushPlatform()) return 'off';
  try {
    const plugin = await loadPlugin();
    const { receive } = await plugin.checkPermissions();
    if (receive === 'denied') return 'blocked';
    if (receive !== 'granted' || !readStorage(WEB_PUSH_TOKEN_KEY)) return 'off';
    if (ownerId !== undefined && readStorage(WEB_PUSH_OWNER_KEY) !== ownerId) return 'off';
    return 'on';
  } catch {
    return 'off';
  }
}

/** Ask for permission, get this install's token and register it. */
export async function enableNativePush(ownerId?: string): Promise<NativeEnableResult> {
  const platform = nativePushPlatform();
  if (!platform) return { ok: false, reason: 'unsupported' };
  try {
    const plugin = await loadPlugin();
    if (!(await plugin.isSupported()).isSupported) return { ok: false, reason: 'unsupported' };
    const { receive } = await plugin.requestPermissions();
    if (receive === 'denied') return { ok: false, reason: 'blocked' };
    if (receive !== 'granted') return { ok: false, reason: 'dismissed' };
    const { token } = await plugin.getToken();
    if (!token) return { ok: false, reason: 'failed' };
    await register(platform, token, ownerId);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/**
 * Stop sending to this install, and drop its token with Firebase.
 *
 * The server is told first, and the token is forgotten here only once it has
 * agreed: if that request fails, this throws and the install stays on, so
 * turning off or signing out can try again.
 */
export async function disableNativePush(): Promise<void> {
  const token = readStorage(WEB_PUSH_TOKEN_KEY);
  if (token) await pushApi.remove({ token, reason: 'turned_off' });
  forgetLocally();
  if (!nativePushPlatform()) return;
  try {
    await (await loadPlugin()).deleteToken();
  } catch {
    // The server has already stopped sending to it.
  }
}

/**
 * Re-register an opted-in install at most once a day, so `last_seen_at`
 * stays true and a rotated token is picked up. Loads nothing outside the
 * app, and nothing for an install that is not opted in.
 */
export async function refreshNativePush(
  now = Date.now(),
  ownerId?: string,
): Promise<'skipped' | 'refreshed' | 'turned-off'> {
  const platform = nativePushPlatform();
  if (!platform || !readStorage(WEB_PUSH_TOKEN_KEY)) return 'skipped';
  // Someone else is signed in now: move the install to them at once.
  const ownerChanged = ownerId !== undefined && readStorage(WEB_PUSH_OWNER_KEY) !== ownerId;
  const last = Number(readStorage(WEB_PUSH_REFRESHED_KEY) ?? 0);
  if (!ownerChanged && now - last < NATIVE_PUSH_REFRESH_MS) return 'skipped';
  const plugin = await loadPlugin();
  const { receive } = await plugin.checkPermissions();
  if (receive !== 'granted') {
    // Turned off in the phone's settings: stop sending to it.
    await disableNativePush();
    return 'turned-off';
  }
  const { token } = await plugin.getToken();
  if (!token) return 'skipped';
  try {
    await register(platform, token, ownerId ?? readStorage(WEB_PUSH_OWNER_KEY) ?? undefined, true);
  } catch (error) {
    // Turned off from somewhere else (another device, or an adviser): a
    // refresh must not turn it back on, so the app lets go of the token.
    if ((error as { code?: unknown } | null)?.code === 'PUSH_DEVICE_REVOKED') {
      forgetLocally();
      return 'turned-off';
    }
    throw error;
  }
  return 'refreshed';
}

/**
 * While the app is open: a tapped notification opens its portal page, and a
 * token Firebase rotates is registered at once. Returns a function that
 * stops listening. Does nothing outside the app.
 */
export async function listenForNativePush(navigate: (path: string) => void): Promise<() => void> {
  const platform = nativePushPlatform();
  if (!platform) return () => undefined;
  const plugin = await loadPlugin();
  const handles = await Promise.all([
    plugin.addListener('notificationActionPerformed', (event) => {
      const data = event.notification?.data as { link?: unknown } | undefined;
      navigate(isSafePortalLink(data?.link) ? data.link : '/dashboard');
    }),
    plugin.addListener('tokenReceived', (event) => {
      if (event.token && readStorage(WEB_PUSH_TOKEN_KEY)) {
        const owner = readStorage(WEB_PUSH_OWNER_KEY) ?? undefined;
        void register(platform, event.token, owner, true).catch((error: unknown) => {
          if ((error as { code?: unknown } | null)?.code === 'PUSH_DEVICE_REVOKED') {
            forgetLocally();
          }
        });
      }
    }),
  ]);
  return () => {
    for (const handle of handles) void handle.remove();
  };
}
