/**
 * An in-memory `PushStore` and a scripted `FcmSender`, so the routes and the
 * send logic can be tested without a database or Firebase.
 */
import type { FcmMessage, FcmOutcome, FcmSender } from '../fcm';
import {
  countRequests,
  REFRESH_REVIVES,
  type OutboxStatus,
  type PushDevice,
  type PushLogEntry,
  type PushOutboxItem,
  type PushStore,
  type RevokeReason,
} from '../push-store';

export interface FakeOutboxRow extends PushOutboxItem {
  status: OutboxStatus | 'sending';
  result: string | null;
  next_attempt_at: string | null;
}

export interface FakeDevice extends PushDevice {
  revoked_reason: RevokeReason | null;
  last_success_at: string | null;
}

export function createFakeStore() {
  const devices: FakeDevice[] = [];
  const logs: Array<PushLogEntry & { created_at: string }> = [];
  const outbox: FakeOutboxRow[] = [];
  /** User ids whose account is closed or suspended. */
  const closed = new Set<string>();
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
    async registerDevice({ userId, token, platform, label, refresh, previousToken }) {
      const now = tick();
      const existing = devices.find((d) => d.token === token);
      const previous = previousToken ? devices.find((d) => d.token === previousToken) : undefined;
      const turnedOff = [existing, previous].some(
        (d) => d?.revoked_reason && !REFRESH_REVIVES.has(d.revoked_reason as RevokeReason),
      );
      if (refresh && turnedOff) return null;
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
    async claimOutbox(limit) {
      // Like claim_push_outbox: pending rows, oldest first; the claim counts
      // as an attempt.
      const due = outbox.filter((row) => row.status === 'pending').slice(0, limit);
      for (const row of due) {
        row.status = 'sending';
        row.attempts += 1;
      }
      return due.map(({ id, user_id, kind, link, attempts, delivered_device_ids }) => ({
        id,
        user_id,
        kind,
        link,
        attempts,
        delivered_device_ids: [...delivered_device_ids],
      }));
    },
    async finishOutbox(id, outcome) {
      const row = outbox.find((r) => r.id === id)!;
      row.status = outcome.status;
      row.result = outcome.result;
      if (outcome.nextAttemptAt) row.next_attempt_at = outcome.nextAttemptAt;
      if (outcome.deliveredDeviceIds) row.delivered_device_ids = [...outcome.deliveredDeviceIds];
    },
    async recipientGate(userId) {
      return { closed: closed.has(userId) };
    },
    async adminDevices(userId) {
      const active = await store.activeDevices(userId);
      return active.map((d) => {
        const full = devices.find((x) => x.id === d.id)!;
        return {
          id: d.id,
          platform: d.platform,
          label: d.label,
          created_at: d.created_at,
          last_seen_at: d.last_seen_at,
          last_success_at: full.last_success_at,
          failure_count: d.failure_count,
        };
      });
    },
    async recentLog(userId, limit) {
      return logs
        .filter((l) => l.user_id === userId)
        .reverse()
        .slice(0, limit)
        .map(({ created_at, kind, status, platform, error }) => ({
          created_at,
          kind,
          status,
          platform,
          error,
        }));
    },
    async recentOutbox(userId, limit) {
      return outbox
        .filter((o) => o.user_id === userId)
        .reverse()
        .slice(0, limit)
        .map((o) => ({
          created_at: '2026-12-12T08:00:00Z',
          kind: o.kind,
          status: o.status,
          result: o.result,
        }));
    },
  };

  /** Queue a row as the database trigger would. */
  function enqueue(userId: string, kind: string, attempts = 0): FakeOutboxRow {
    const row: FakeOutboxRow = {
      id: `out-${outbox.length + 1}`,
      user_id: userId,
      kind,
      link: null,
      attempts,
      delivered_device_ids: [],
      status: 'pending',
      result: null,
      next_attempt_at: null,
    };
    outbox.push(row);
    return row;
  }

  return { store, devices, logs, outbox, closed, enqueue };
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
