/**
 * An in-memory `PushStore` and a scripted `FcmSender`, so the routes and the
 * send logic can be tested without a database or Firebase.
 */
import type { FcmMessage, FcmOutcome, FcmSender } from '../fcm';
import {
  countRequests,
  type PushDevice,
  type PushLogEntry,
  type PushStore,
  type RevokeReason,
} from '../push-store';

export interface FakeDevice extends PushDevice {
  revoked_reason: RevokeReason | null;
  last_success_at: string | null;
}

export function createFakeStore() {
  const devices: FakeDevice[] = [];
  const logs: Array<PushLogEntry & { created_at: string }> = [];
  // Starts a minute before the real time: the routes' rate-limit window is
  // measured back from Date.now(), so a fixed start date passes only for the
  // ten minutes after it (it began failing at 08:10 UTC on 2026-12-12).
  let clock = Date.now() - 60_000;
  const tick = () => new Date((clock += 1000)).toISOString();

  const store: PushStore = {
    async activeDevices(userId) {
      return devices
        .filter((d) => d.user_id === userId && d.revoked_reason === null)
        .sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
    },
    async registerDevice({ userId, token, platform, label }) {
      const now = tick();
      const existing = devices.find((d) => d.token === token);
      if (existing) {
        Object.assign(existing, {
          user_id: userId,
          platform,
          label,
          last_seen_at: now,
          failure_count: 0,
          revoked_reason: null,
        });
        return existing;
      }
      const device: FakeDevice = {
        id: `dev-${devices.length + 1}`,
        user_id: userId,
        platform,
        token,
        label,
        created_at: now,
        last_seen_at: now,
        failure_count: 0,
        revoked_reason: null,
        last_success_at: null,
      };
      devices.push(device);
      return device;
    },
    async revokeDevice(id, reason) {
      const device = devices.find((d) => d.id === id && d.revoked_reason === null);
      if (device) device.revoked_reason = reason;
    },
    async revokeOwnDevice(userId, match, reason) {
      const device = devices.find(
        (d) =>
          d.user_id === userId &&
          d.revoked_reason === null &&
          (match.id ? d.id === match.id : d.token === match.token),
      );
      if (!device) return false;
      device.revoked_reason = reason;
      return true;
    },
    async markSuccess(id) {
      const device = devices.find((d) => d.id === id);
      if (device) {
        device.failure_count = 0;
        device.last_success_at = tick();
      }
    },
    async recordFailure(id) {
      const device = devices.find((d) => d.id === id)!;
      device.failure_count += 1;
      return device.failure_count;
    },
    async log(entries) {
      for (const entry of entries) logs.push({ ...entry, created_at: tick() });
    },
    async countRecent(userId, kind, sinceIso) {
      return countRequests(
        logs.filter((l) => l.user_id === userId && l.kind === kind && l.created_at >= sinceIso),
      );
    },
  };

  return { store, devices, logs };
}

/** A sender that answers each token with a scripted outcome (accepted by default). */
export function createScriptedSender(outcomes: Record<string, FcmOutcome> = {}) {
  const sent: FcmMessage[] = [];
  const sender: FcmSender = {
    async send(message) {
      sent.push(message);
      return outcomes[message.token] ?? { status: 'accepted', messageId: `msg-${sent.length}` };
    },
  };
  return { sender, sent };
}

export const TOKEN_A = 'tokenAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:APA91b';
export const TOKEN_B = 'tokenBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB:APA91b';
export const TOKEN_C = 'tokenCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC:APA91b';
