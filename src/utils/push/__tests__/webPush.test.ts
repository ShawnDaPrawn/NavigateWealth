// @vitest-environment jsdom
/**
 * Turning push on and off in the browser, and keeping the token fresh.
 * Firebase and the server are stood in for; the browser's permission,
 * service worker and storage are jsdom's, adjusted per test.
 *
 * Run: npx vitest run src/utils/push
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const firebase = vi.hoisted(() => ({
  getToken: vi.fn(async () => 'fcm-token-1'),
  deleteToken: vi.fn(async () => true),
  isSupported: vi.fn(async () => true),
  initializeApp: vi.fn(() => ({ name: 'nw-push' })),
}));
vi.mock('firebase/app', () => ({
  initializeApp: firebase.initializeApp,
  getApps: () => [],
  getApp: vi.fn(),
}));
vi.mock('firebase/messaging', () => ({
  getMessaging: () => ({}),
  getToken: firebase.getToken,
  deleteToken: firebase.deleteToken,
  isSupported: firebase.isSupported,
}));

const server = vi.hoisted(() => ({
  register: vi.fn(async () => ({ device: {} })),
  remove: vi.fn(async () => ({ removed: true })),
  config: vi.fn(),
}));
vi.mock('../pushApi', () => ({ pushApi: server }));

const platform = vi.hoisted(() => ({ native: false, standalone: false }));
vi.mock('../../platform/nativeApp', () => ({ isNativeApp: () => platform.native }));
vi.mock('../../pwa/displayMode', () => ({ isStandaloneDisplay: () => platform.standalone }));

import {
  disableWebPush,
  enableWebPush,
  refreshWebPush,
  storedWebPushToken,
  WEB_PUSH_REFRESH_MS,
  WEB_PUSH_REFRESHED_KEY,
  webPushState,
  webPushSupport,
} from '../webPush';

const CONFIG = {
  apiKey: 'AIza',
  appId: '1:1:web:1',
  projectId: 'navigate-wealth-app',
  messagingSenderId: '1',
  vapidKey: 'BKey',
};

let permission: NotificationPermission;
const requestPermission = vi.fn(async () => permission);
const registration = { scope: '/' };

beforeEach(() => {
  permission = 'default';
  platform.native = false;
  platform.standalone = false;
  window.localStorage.clear();
  vi.clearAllMocks();
  vi.stubGlobal('Notification', {
    get permission() {
      return permission;
    },
    requestPermission: async () => {
      const result = await requestPermission();
      return result;
    },
  });
  vi.stubGlobal('PushManager', function PushManager() {});
  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registration, ready: Promise.resolve(registration) },
  });
  Object.defineProperty(window.navigator, 'userAgent', {
    configurable: true,
    value: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36',
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('webPushSupport', () => {
  it('leaves the store app to its own plugin', () => {
    platform.native = true;
    expect(webPushSupport()).toBe('native');
  });

  it('asks an iPhone in a Safari tab to add the portal to the Home Screen first', () => {
    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Safari/604.1',
    });
    expect(webPushSupport()).toBe('needs-install');
    platform.standalone = true;
    expect(webPushSupport()).toBe('supported');
  });

  it('says unsupported when the browser has no push', () => {
    vi.stubGlobal('PushManager', undefined);
    delete (window as { PushManager?: unknown }).PushManager;
    expect(webPushSupport()).toBe('unsupported');
  });

  it.each([
    ['nothing behind the name', { value: undefined }],
    [
      'service workers refused',
      {
        get: () => {
          throw new DOMException('Service worker is disabled', 'SecurityError');
        },
      },
    ],
  ])('says unsupported with %s', (_, serviceWorker) => {
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      ...serviceWorker,
    });
    expect(webPushSupport()).toBe('unsupported');
  });

  it('says supported for a desktop browser with push', () => {
    expect(webPushSupport()).toBe('supported');
  });
});

describe('enableWebPush', () => {
  it('registers the token as a web device and remembers it', async () => {
    requestPermission.mockImplementation(async () => {
      permission = 'granted';
      return 'granted';
    });

    expect(await enableWebPush(CONFIG, 'user-a')).toEqual({ ok: true });

    expect(firebase.getToken).toHaveBeenCalledWith(expect.anything(), {
      vapidKey: 'BKey',
      serviceWorkerRegistration: registration,
    });
    expect(server.register).toHaveBeenCalledWith({
      token: 'fcm-token-1',
      platform: 'web',
      label: 'Chrome on Windows',
    });
    expect(storedWebPushToken()).toBe('fcm-token-1');
    expect(webPushState('user-a')).toBe('on');
  });

  it('asks for permission before anything else is awaited', async () => {
    const order: string[] = [];
    requestPermission.mockImplementation(async () => {
      order.push('permission');
      permission = 'granted';
      return 'granted';
    });
    firebase.isSupported.mockImplementation(async () => {
      order.push('firebase');
      return true;
    });

    await enableWebPush(CONFIG);

    expect(order[0]).toBe('permission');
  });

  it('reports a refusal as blocked and a dismissal as dismissed, and registers nothing', async () => {
    requestPermission.mockResolvedValueOnce('denied');
    expect(await enableWebPush(CONFIG)).toEqual({ ok: false, reason: 'blocked' });
    requestPermission.mockResolvedValueOnce('default');
    expect(await enableWebPush(CONFIG)).toEqual({ ok: false, reason: 'dismissed' });
    expect(server.register).not.toHaveBeenCalled();
    expect(storedWebPushToken()).toBeNull();
  });

  it('reports a failure to register without remembering the token', async () => {
    requestPermission.mockResolvedValue('granted');
    permission = 'granted';
    server.register.mockRejectedValueOnce(new Error('offline'));

    expect(await enableWebPush(CONFIG)).toEqual({ ok: false, reason: 'failed' });
    expect(storedWebPushToken()).toBeNull();
  });
});

describe('disableWebPush', () => {
  it('tells the server, drops the Firebase token and forgets it here', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    permission = 'granted';

    await disableWebPush(CONFIG);

    expect(server.remove).toHaveBeenCalledWith({ token: 'fcm-token-1', reason: 'turned_off' });
    expect(firebase.deleteToken).toHaveBeenCalled();
    expect(storedWebPushToken()).toBeNull();
    expect(webPushState()).toBe('off');
  });
  it('keeps the token, and stays on, when the server could not be told', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    permission = 'granted';
    server.remove.mockRejectedValueOnce(new Error('offline'));

    await expect(disableWebPush(CONFIG)).rejects.toThrow('offline');

    expect(storedWebPushToken()).toBe('fcm-token-1');
    expect(webPushState()).toBe('on');
    expect(firebase.deleteToken).not.toHaveBeenCalled();
  });
});

describe('refreshWebPush', () => {
  beforeEach(() => {
    permission = 'granted';
    server.config.mockResolvedValue({ enabled: true, web: CONFIG });
  });

  it('does nothing, and loads nothing, for a browser that is not opted in', async () => {
    expect(await refreshWebPush(server.config)).toBe('skipped');
    expect(server.config).not.toHaveBeenCalled();
    expect(firebase.getToken).not.toHaveBeenCalled();
  });

  it('waits a day between refreshes', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    window.localStorage.setItem(WEB_PUSH_REFRESHED_KEY, String(1_000_000));

    expect(await refreshWebPush(server.config, 1_000_000 + WEB_PUSH_REFRESH_MS - 1)).toBe(
      'skipped',
    );
    expect(await refreshWebPush(server.config, 1_000_000 + WEB_PUSH_REFRESH_MS)).toBe('refreshed');
    expect(server.register).toHaveBeenCalledTimes(1);
  });

  it('picks up a token Firebase rotated', async () => {
    window.localStorage.setItem('nw.push.webToken', 'old-token');
    firebase.getToken.mockResolvedValueOnce('new-token');

    await refreshWebPush(server.config, Date.now());

    expect(server.register).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'new-token', refresh: true, previousToken: 'old-token' }),
    );
    expect(storedWebPushToken()).toBe('new-token');
  });

  it('reads as off for someone other than the person who turned it on', () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    window.localStorage.setItem('nw.push.webTokenOwner', 'user-a');
    expect(webPushState('user-a')).toBe('on');
    expect(webPushState('user-b')).toBe('off');
  });

  it('moves the device to a new signed-in person at once, not after a day', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    window.localStorage.setItem('nw.push.webTokenOwner', 'user-a');
    window.localStorage.setItem(WEB_PUSH_REFRESHED_KEY, String(Date.now()));

    expect(await refreshWebPush(server.config, Date.now(), 'user-a')).toBe('skipped');
    expect(await refreshWebPush(server.config, Date.now(), 'user-b')).toBe('refreshed');

    expect(server.register).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('nw.push.webTokenOwner')).toBe('user-b');
  });

  it('marks the call as a refresh, so the server never turns a device back on', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');

    await refreshWebPush(server.config, Date.now());

    expect(server.register).toHaveBeenCalledWith(expect.objectContaining({ refresh: true }));
  });

  it('lets go of the token when it was turned off elsewhere, and reads as off', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    window.localStorage.setItem('nw.push.webTokenOwner', 'user-a');
    server.register.mockRejectedValueOnce(
      Object.assign(new Error('turned off'), { code: 'PUSH_DEVICE_REVOKED' }),
    );

    expect(await refreshWebPush(server.config, Date.now(), 'user-a')).toBe('turned-off');

    expect(storedWebPushToken()).toBeNull();
    expect(webPushState('user-a')).toBe('off');
  });

  it('skips when push has been switched off for the platform', async () => {
    window.localStorage.setItem('nw.push.webToken', 'fcm-token-1');
    server.config.mockResolvedValue({ enabled: false, web: null });
    expect(await refreshWebPush(server.config, Date.now())).toBe('skipped');
    expect(firebase.getToken).not.toHaveBeenCalled();
  });
});
