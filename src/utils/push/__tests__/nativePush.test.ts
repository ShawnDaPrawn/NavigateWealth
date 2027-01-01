// @vitest-environment jsdom
/**
 * Push in the store app: nothing happens outside it, permission comes first,
 * the token is registered with the right platform, and a tap opens only a
 * portal path.
 *
 * Run: npx vitest run src/utils/push
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ register: vi.fn(), remove: vi.fn() }));
vi.mock('../pushApi', () => ({ pushApi: server }));

import {
  disableNativePush,
  enableNativePush,
  listenForNativePush,
  NATIVE_PUSH_REFRESH_MS,
  nativePushPlatform,
  nativePushState,
  refreshNativePush,
  setMessagingPluginLoaderForTests,
  type MessagingPlugin,
} from '../nativePush';
import { WEB_PUSH_OWNER_KEY, WEB_PUSH_REFRESHED_KEY, WEB_PUSH_TOKEN_KEY } from '../webPushKeys';

const TOKEN = 'native-token-0123456789:APA91b';

type Listener = (event: never) => void;

function fakePlugin(permission = 'prompt', granted = 'granted') {
  const listeners = new Map<string, Listener>();
  const plugin = {
    checkPermissions: vi.fn(async () => ({ receive: permission })),
    requestPermissions: vi.fn(async () => ({ receive: granted })),
    isSupported: vi.fn(async () => ({ isSupported: true })),
    getToken: vi.fn(async () => ({ token: TOKEN })),
    deleteToken: vi.fn(async () => undefined),
    addListener: vi.fn(async (name: string, listener: Listener) => {
      listeners.set(name, listener);
      return { remove: vi.fn(async () => undefined) };
    }),
  };
  const loader = vi.fn(async () => plugin as unknown as MessagingPlugin);
  setMessagingPluginLoaderForTests(loader);
  return { plugin, loader, listeners };
}

function inApp(platform: 'android' | 'ios' | null) {
  if (platform === null) {
    delete (globalThis as { Capacitor?: unknown }).Capacitor;
    return;
  }
  (globalThis as { Capacitor?: unknown }).Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => platform,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  server.register.mockResolvedValue({ device: {} });
  server.remove.mockResolvedValue({ removed: true });
});

afterEach(() => inApp(null));

describe('outside the store app', () => {
  it('loads nothing and does nothing', async () => {
    inApp(null);
    const { loader } = fakePlugin();
    expect(nativePushPlatform()).toBeNull();
    expect(await nativePushState()).toBe('off');
    expect(await enableNativePush()).toEqual({ ok: false, reason: 'unsupported' });
    expect(await refreshNativePush()).toBe('skipped');
    const stop = await listenForNativePush(vi.fn());
    stop();
    expect(loader).not.toHaveBeenCalled();
    expect(server.register).not.toHaveBeenCalled();
  });
});

describe('enableNativePush', () => {
  it('asks first, then registers the token as this platform', async () => {
    inApp('android');
    const { plugin } = fakePlugin();
    expect(await enableNativePush()).toEqual({ ok: true });
    expect(plugin.requestPermissions).toHaveBeenCalled();
    expect(plugin.requestPermissions.mock.invocationCallOrder[0]).toBeLessThan(
      plugin.getToken.mock.invocationCallOrder[0],
    );
    expect(server.register).toHaveBeenCalledWith({
      token: TOKEN,
      platform: 'android',
      label: 'Navigate Wealth app on Android',
    });
    expect(window.localStorage.getItem(WEB_PUSH_TOKEN_KEY)).toBe(TOKEN);
  });

  it('gets no token when the person says no', async () => {
    inApp('ios');
    const { plugin } = fakePlugin('prompt', 'denied');
    expect(await enableNativePush()).toEqual({ ok: false, reason: 'blocked' });
    expect(plugin.getToken).not.toHaveBeenCalled();
    expect(server.register).not.toHaveBeenCalled();
  });

  it('reports a failure, not a crash, when no token comes (an iPhone without the Apple key)', async () => {
    inApp('ios');
    const { plugin } = fakePlugin();
    plugin.getToken.mockRejectedValue(new Error('APNS token not set'));
    expect(await enableNativePush()).toEqual({ ok: false, reason: 'failed' });
    expect(server.register).not.toHaveBeenCalled();
  });
});

describe('nativePushState', () => {
  it('is on only with permission and a registered token', async () => {
    inApp('android');
    fakePlugin('granted');
    expect(await nativePushState()).toBe('off');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    expect(await nativePushState()).toBe('on');
    fakePlugin('denied');
    expect(await nativePushState()).toBe('blocked');
  });

  it('reads as off for someone other than the person it was turned on for', async () => {
    inApp('android');
    fakePlugin('granted');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    window.localStorage.setItem(WEB_PUSH_OWNER_KEY, 'user-1');
    expect(await nativePushState('user-1')).toBe('on');
    expect(await nativePushState('user-2')).toBe('off');
  });

  it('remembers who turned it on', async () => {
    inApp('ios');
    fakePlugin('prompt', 'granted');
    expect(await enableNativePush('user-1')).toEqual({ ok: true });
    expect(window.localStorage.getItem(WEB_PUSH_OWNER_KEY)).toBe('user-1');
  });
});

describe('disableNativePush', () => {
  it('stops the server sending, and drops the token with Firebase', async () => {
    inApp('android');
    const { plugin } = fakePlugin('granted');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    await disableNativePush();
    expect(server.remove).toHaveBeenCalledWith({ token: TOKEN, reason: 'turned_off' });
    expect(plugin.deleteToken).toHaveBeenCalled();
    expect(window.localStorage.getItem(WEB_PUSH_TOKEN_KEY)).toBeNull();
  });

  it('keeps the token when the server could not be told, so turning off can try again', async () => {
    inApp('android');
    const { plugin } = fakePlugin('granted');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    server.remove.mockRejectedValueOnce(new Error('offline'));
    await expect(disableNativePush()).rejects.toThrow('offline');
    expect(window.localStorage.getItem(WEB_PUSH_TOKEN_KEY)).toBe(TOKEN);
    expect(plugin.deleteToken).not.toHaveBeenCalled();
  });
});

describe('refreshNativePush', () => {
  const NOW = Date.parse('2026-12-12T10:00:00Z');

  it('re-registers at most daily', async () => {
    inApp('android');
    fakePlugin('granted');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    window.localStorage.setItem(WEB_PUSH_REFRESHED_KEY, String(NOW - 1000));
    expect(await refreshNativePush(NOW)).toBe('skipped');
    expect(await refreshNativePush(NOW + NATIVE_PUSH_REFRESH_MS)).toBe('refreshed');
    expect(server.register).toHaveBeenCalledTimes(1);
  });

  it('moves the install to a different signed-in person at once', async () => {
    inApp('android');
    fakePlugin('granted');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    window.localStorage.setItem(WEB_PUSH_OWNER_KEY, 'user-1');
    window.localStorage.setItem(WEB_PUSH_REFRESHED_KEY, String(NOW - 1000));
    expect(await refreshNativePush(NOW, 'user-1')).toBe('skipped');
    expect(await refreshNativePush(NOW, 'user-2')).toBe('refreshed');
    expect(window.localStorage.getItem(WEB_PUSH_OWNER_KEY)).toBe('user-2');
  });

  it('never turns back on an install that was turned off elsewhere', async () => {
    inApp('android');
    fakePlugin('granted');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    window.localStorage.setItem(WEB_PUSH_OWNER_KEY, 'user-1');
    server.register.mockRejectedValueOnce(
      Object.assign(new Error('turned off'), { code: 'PUSH_DEVICE_REVOKED' }),
    );

    expect(await refreshNativePush(NOW, 'user-1')).toBe('turned-off');

    expect(server.register).toHaveBeenCalledWith(expect.objectContaining({ refresh: true }));
    expect(window.localStorage.getItem(WEB_PUSH_TOKEN_KEY)).toBeNull();
    expect(await nativePushState('user-1')).toBe('off');
  });

  it('stops sending when notifications were turned off in the phone settings', async () => {
    inApp('ios');
    fakePlugin('denied');
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    expect(await refreshNativePush(NOW)).toBe('turned-off');
    expect(server.remove).toHaveBeenCalledWith({ token: TOKEN, reason: 'turned_off' });
  });
});

describe('listenForNativePush', () => {
  it('opens the tapped notification’s portal page, and nothing off the portal', async () => {
    inApp('android');
    const { listeners } = fakePlugin('granted');
    const navigate = vi.fn();
    await listenForNativePush(navigate);
    const tap = listeners.get('notificationActionPerformed')!;

    tap({ notification: { data: { link: '/e-signatures' } } } as never);
    tap({ notification: { data: { link: 'https://evil.example' } } } as never);
    tap({ notification: { data: { link: '//evil.example' } } } as never);
    tap({ notification: {} } as never);

    expect(navigate.mock.calls.map(([path]) => path)).toEqual([
      '/e-signatures',
      '/dashboard',
      '/dashboard',
      '/dashboard',
    ]);
  });

  it('names the token a rotation replaces, and lets go if it was turned off', async () => {
    inApp('android');
    const { listeners } = fakePlugin('granted');
    await listenForNativePush(vi.fn());
    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    server.register.mockRejectedValueOnce(
      Object.assign(new Error('turned off'), { code: 'PUSH_DEVICE_REVOKED' }),
    );

    listeners.get('tokenReceived')!({ token: 'rotated-token-0123456789' } as never);

    await vi.waitFor(() => expect(window.localStorage.getItem(WEB_PUSH_TOKEN_KEY)).toBeNull());
    expect(server.register).toHaveBeenCalledWith(
      expect.objectContaining({
        token: 'rotated-token-0123456789',
        refresh: true,
        previousToken: TOKEN,
      }),
    );
  });

  it('registers a rotated token at once, but only while opted in', async () => {
    inApp('ios');
    const { listeners } = fakePlugin('granted');
    await listenForNativePush(vi.fn());
    const rotated = listeners.get('tokenReceived')!;

    rotated({ token: 'rotated-token-0123456789' } as never);
    expect(server.register).not.toHaveBeenCalled();

    window.localStorage.setItem(WEB_PUSH_TOKEN_KEY, TOKEN);
    rotated({ token: 'rotated-token-0123456789' } as never);
    await vi.waitFor(() =>
      expect(server.register).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'rotated-token-0123456789', platform: 'ios' }),
      ),
    );
  });
});
