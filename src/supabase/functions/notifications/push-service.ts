/**
 * Send one kind of notification to every device a person has turned
 * notifications on for, and keep the device list honest while doing it.
 *
 * WHAT IT PROMISES ITS CALLER
 * ---------------------------
 * It never throws for a delivery problem. A missing secret, a person with no
 * devices, a dead token or Firebase being down all come back as a result and
 * a row in `push_delivery_log`, so a notification can never fail the action
 * that caused it (GUIDELINES §25.3).
 *
 * WHAT IT DOES TO THE DEVICE LIST
 * -------------------------------
 *   - A token Firebase calls unregistered is revoked at once.
 *   - A token Firebase refuses as malformed is revoked after
 *     MAX_INVALID_FAILURES in a row: a bad payload looks the same as a bad
 *     token, and one bug must not wipe every device.
 *   - A delivered send resets the count.
 *
 * The words come from `PUSH_KINDS` (src/shared/notifications/pushKinds.ts),
 * never from the caller, so no personal information can reach a lock screen
 * (§23.4).
 */
import {
  isSafePortalLink,
  PUSH_KINDS,
  type PushKind,
} from '../../../shared/notifications/pushKinds.ts';
import type { FcmMessage, FcmOutcome, FcmSender } from './fcm.ts';
import type { PushDevice, PushLogEntry, PushStore } from './push-store.ts';

/** Refused-as-malformed sends in a row before a token is given up on. */
export const MAX_INVALID_FAILURES = 3;

/** How long Firebase keeps trying to reach a device that is off. */
export const PUSH_TTL_SECONDS = 24 * 60 * 60;

export interface PushServiceDeps {
  store: PushStore;
  /** Null when the service account secret is missing: nothing is sent. */
  sender: FcmSender | null;
  requestId?: string | null;
  log?: (message: string, detail?: Record<string, unknown>) => void;
}

export interface PushSendResult {
  status: 'sent' | 'not_configured' | 'no_devices' | 'failed';
  devices: number;
  accepted: number;
  failed: number;
  revoked: number;
  /** The devices that took it, so a retry does not send to them again. */
  acceptedDeviceIds: string[];
  /**
   * True when sending again later may reach someone this attempt did not: a
   * device failed for a reason that may pass (it was not revoked), or the
   * device list could not be read.
   */
  retry: boolean;
}

const NOTHING_SENT = { devices: 0, accepted: 0, failed: 0, revoked: 0, acceptedDeviceIds: [] };

/**
 * The FCM message for one device. A browser gets data only, so the portal's
 * own service worker decides how it looks and where a tap goes. A phone gets
 * a `notification` block, so the system shows it even when the app is closed.
 */
export function buildMessage(
  device: Pick<PushDevice, 'platform' | 'token'>,
  kind: PushKind,
  link: string,
  notificationId: string,
): FcmMessage {
  const { title, body } = PUSH_KINDS[kind];
  if (device.platform === 'web') {
    return {
      token: device.token,
      data: { kind, title, body, link, id: notificationId },
      webpush: { headers: { Urgency: 'high', TTL: String(PUSH_TTL_SECONDS) } },
    };
  }
  const data = { kind, link, id: notificationId };
  if (device.platform === 'android') {
    return {
      token: device.token,
      notification: { title, body },
      data,
      android: { priority: 'HIGH', ttl: `${PUSH_TTL_SECONDS}s`, notification: { tag: kind } },
    };
  }
  return {
    token: device.token,
    notification: { title, body },
    data,
    apns: { headers: { 'apns-priority': '10' }, payload: { aps: { sound: 'default' } } },
  };
}

function failureText(outcome: Exclude<FcmOutcome, { status: 'accepted' }>): string {
  return `${outcome.status}:${outcome.code}${outcome.httpStatus ? `:${outcome.httpStatus}` : ''}`;
}

export async function sendPushToUser(
  deps: PushServiceDeps,
  userId: string,
  kind: PushKind,
  options: {
    link?: string;
    /** Devices that already have this notification (a retry): not sent to again. */
    skipDeviceIds?: readonly string[];
  } = {},
): Promise<PushSendResult> {
  const { store, sender } = deps;
  const requestId = deps.requestId ?? null;
  const note = deps.log ?? (() => undefined);
  const link = isSafePortalLink(options.link) ? options.link : PUSH_KINDS[kind].link;
  const base = { user_id: userId, kind, request_id: requestId };

  const writeLog = async (entries: PushLogEntry[]) => {
    try {
      await store.log(entries);
    } catch (error) {
      note('push_delivery_log write failed', { error: String(error) });
    }
  };

  if (!sender) {
    await writeLog([
      {
        ...base,
        device_id: null,
        platform: null,
        status: 'not_configured',
        error: null,
        provider_message_id: null,
      },
    ]);
    return { status: 'not_configured', ...NOTHING_SENT, retry: false };
  }

  let devices: PushDevice[];
  try {
    devices = await store.activeDevices(userId);
  } catch (error) {
    note('push device lookup failed', { error: String(error) });
    return { status: 'failed', ...NOTHING_SENT, retry: true };
  }

  if (devices.length === 0) {
    await writeLog([
      {
        ...base,
        device_id: null,
        platform: null,
        status: 'no_devices',
        error: null,
        provider_message_id: null,
      },
    ]);
    return { status: 'no_devices', ...NOTHING_SENT, retry: false };
  }

  // A retry: every device left already has it, so there is nothing to send
  // and nothing new to log.
  const skip = new Set(options.skipDeviceIds ?? []);
  const remaining = devices.filter((device) => !skip.has(device.id));
  if (remaining.length === 0) return { status: 'sent', ...NOTHING_SENT, retry: false };

  const notificationId = crypto.randomUUID();
  let accepted = 0;
  let failed = 0;
  let revoked = 0;
  let retry = false;
  const acceptedDeviceIds: string[] = [];

  const entries = await Promise.all(
    remaining.map(async (device): Promise<PushLogEntry> => {
      const entry = { ...base, device_id: device.id, platform: device.platform };
      let outcome: FcmOutcome;
      try {
        outcome = await sender.send(buildMessage(device, kind, link, notificationId));
      } catch (error) {
        outcome = { status: 'error', httpStatus: 0, code: String(error).slice(0, 120) };
      }

      if (outcome.status === 'accepted') {
        accepted += 1;
        acceptedDeviceIds.push(device.id);
        await store.markSuccess(device.id).catch(() => undefined);
        return {
          ...entry,
          status: 'accepted',
          error: null,
          provider_message_id: outcome.messageId || null,
        };
      }

      failed += 1;
      let gaveUp = false;
      try {
        if (outcome.status === 'unregistered') {
          await store.revokeDevice(device.id, 'unregistered');
          gaveUp = true;
        } else if (outcome.status === 'invalid') {
          const count = await store.recordFailure(device.id);
          if (count >= MAX_INVALID_FAILURES) {
            await store.revokeDevice(device.id, 'invalid');
            gaveUp = true;
          }
        }
      } catch (error) {
        note('push device update failed', { error: String(error) });
      }
      if (gaveUp) revoked += 1;
      else retry = true;
      return {
        ...entry,
        status: gaveUp ? 'rejected' : 'failed',
        error: failureText(outcome),
        provider_message_id: null,
      };
    }),
  );

  await writeLog(entries);
  return {
    status: accepted > 0 ? 'sent' : 'failed',
    devices: remaining.length,
    accepted,
    failed,
    revoked,
    acceptedDeviceIds,
    retry,
  };
}
