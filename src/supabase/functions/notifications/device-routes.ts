/**
 * The signed-in person's own push devices.
 *
 *   GET  /notifications/push/config          Is push switched on, and the
 *                                             browser's Firebase settings.
 *   GET  /notifications/push/devices         Their devices still sent to.
 *   POST /notifications/push/devices         Register this device's token.
 *   POST /notifications/push/devices/remove  Stop sending to one of them.
 *   POST /notifications/push/test            Send them a test notification.
 *
 * Every route is behind the function's guard (a signed-in session that passes
 * the account-state checks). Each reads and writes only the caller's own
 * rows: the user id comes from the session, never from the body. No route
 * returns a token.
 */
import type { Context, Hono } from 'npm:hono';

import { isPushPlatform } from '../../../shared/notifications/pushKinds.ts';
import type { FcmSender } from './fcm.ts';
import type { WebPushConfig } from './push-config.ts';
import { sendPushToUser } from './push-service.ts';
import type { PushDevice, PushStore, RevokeReason } from './push-store.ts';

/** Active devices one person may have. Registering past it drops the stalest. */
export const MAX_DEVICES_PER_USER = 10;

/** Test sends one person may ask for in TEST_WINDOW_MS. */
export const MAX_TESTS_PER_WINDOW = 5;
export const TEST_WINDOW_MS = 10 * 60 * 1000;

/** FCM tokens are long and URL-safe; this refuses anything plainly not one. */
const TOKEN_PATTERN = /^[A-Za-z0-9_:\-.]{20,4096}$/;

export interface DeviceRouteDeps {
  store: () => PushStore;
  sender: () => FcmSender | null;
  webConfig: () => WebPushConfig | null;
  log?: (message: string, detail?: Record<string, unknown>) => void;
}

function userIdOf(c: Context): string | null {
  const id = (c as unknown as { get(key: string): unknown }).get('userId');
  return typeof id === 'string' && id ? id : null;
}

function requestIdOf(c: Context): string | null {
  const id = (c as unknown as { get(key: string): unknown }).get('requestId');
  return typeof id === 'string' ? id : null;
}

/** Keep the browser-and-system label short and plain; it is shown, never trusted. */
export function cleanLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .replace(/[^\p{L}\p{N} ().,/+-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.slice(0, 60) : null;
}

function publicDevice(device: PushDevice) {
  return {
    id: device.id,
    platform: device.platform,
    label: device.label,
    createdAt: device.created_at,
    lastSeenAt: device.last_seen_at,
  };
}

async function readJson(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await c.req.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function registerDeviceRoutes(app: Hono, deps: DeviceRouteDeps): void {
  app.get('/notifications/push/config', (c) => {
    const web = deps.webConfig();
    const enabled = Boolean(web && deps.sender());
    return c.json({ enabled, web: enabled ? web : null });
  });

  app.get('/notifications/push/devices', async (c) => {
    const userId = userIdOf(c);
    if (!userId) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const devices = await deps.store().activeDevices(userId);
    return c.json({ devices: devices.map(publicDevice) });
  });

  app.post('/notifications/push/devices', async (c) => {
    const userId = userIdOf(c);
    if (!userId) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const body = await readJson(c);
    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    if (!TOKEN_PATTERN.test(token)) {
      return c.json({ error: 'That is not a push token', code: 'INVALID_TOKEN' }, 400);
    }
    if (!isPushPlatform(body?.platform)) {
      return c.json(
        { error: 'platform must be web, android or ios', code: 'INVALID_PLATFORM' },
        400,
      );
    }

    // A rotated token names the one it replaces (see RegisterDeviceInput).
    const previous =
      typeof body?.previousToken === 'string' ? body.previousToken.trim() : undefined;
    const previousToken = previous && TOKEN_PATTERN.test(previous) ? previous : undefined;

    const store = deps.store();
    const device = await store.registerDevice({
      userId,
      token,
      platform: body.platform,
      label: cleanLabel(body.label),
      refresh: body?.refresh === true,
      previousToken,
    });
    if (!device) {
      // The app's daily refresh of a device someone turned off. It stays off
      // until the client turns notifications on again themselves.
      return c.json(
        { error: 'Notifications were turned off for this device', code: 'PUSH_DEVICE_REVOKED' },
        409,
      );
    }

    // The old token is dead once Firebase has replaced it.
    if (previousToken && previousToken !== token) {
      await store.revokeOwnDevice(userId, { token: previousToken }, 'replaced');
    }

    // One person, a handful of devices. Past the limit the stalest go: a
    // browser that was cleared months ago is the likeliest to be dead.
    const active = await store.activeDevices(userId);
    for (const stale of active.slice(MAX_DEVICES_PER_USER)) {
      if (stale.id !== device.id) await store.revokeDevice(stale.id, 'replaced');
    }

    return c.json({ device: publicDevice(device) });
  });

  app.post('/notifications/push/devices/remove', async (c) => {
    const userId = userIdOf(c);
    if (!userId) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const body = await readJson(c);
    const id = typeof body?.id === 'string' ? body.id : undefined;
    const token = typeof body?.token === 'string' ? body.token.trim() : undefined;
    if (!id && !token) {
      return c.json({ error: 'Name the device by id or token', code: 'INVALID_DEVICE' }, 400);
    }
    const reason: RevokeReason = body?.reason === 'signed_out' ? 'signed_out' : 'turned_off';
    const removed = await deps.store().revokeOwnDevice(userId, { id, token }, reason);
    return c.json({ removed });
  });

  app.post('/notifications/push/test', async (c) => {
    const userId = userIdOf(c);
    if (!userId) return c.json({ error: 'Sign in required', code: 'AUTH_REQUIRED' }, 401);
    const store = deps.store();
    const since = new Date(Date.now() - TEST_WINDOW_MS).toISOString();
    if ((await store.countRecent(userId, 'test', since)) >= MAX_TESTS_PER_WINDOW) {
      return c.json(
        { error: 'Too many test notifications. Try again in a few minutes.', code: 'RATE_LIMITED' },
        429,
      );
    }
    const result = await sendPushToUser(
      { store, sender: deps.sender(), requestId: requestIdOf(c), log: deps.log },
      userId,
      'test',
    );
    return c.json(result);
  });
}
