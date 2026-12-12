/**
 * The two push tables, `push_devices` and `push_delivery_log`
 * (migration 20261212002215), behind one small interface so the routes and
 * the send logic can be tested without a database.
 *
 * Both tables are service-role only (RLS on, no policies). Every read and
 * write here is scoped to one user id that the caller has already
 * established: the signed-in user for the device routes, the addressee for a
 * send.
 */
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2.49.8';

import type { PushPlatform } from '../../../shared/notifications/pushKinds.ts';

export type RevokeReason =
  'signed_out' | 'turned_off' | 'unregistered' | 'invalid' | 'replaced' | 'stale' | 'admin';

export interface PushDevice {
  id: string;
  user_id: string;
  platform: PushPlatform;
  token: string;
  label: string | null;
  created_at: string;
  last_seen_at: string;
  failure_count: number;
}

export type PushLogStatus = 'accepted' | 'rejected' | 'failed' | 'not_configured' | 'no_devices';

export interface PushLogEntry {
  user_id: string;
  device_id: string | null;
  platform: PushPlatform | null;
  kind: string;
  status: PushLogStatus;
  error: string | null;
  provider_message_id: string | null;
  request_id: string | null;
}

export interface RegisterDeviceInput {
  userId: string;
  token: string;
  platform: PushPlatform;
  label: string | null;
  /**
   * The app's own daily refresh, not a person turning notifications on. A
   * refresh never brings back a token someone turned off (the client, or an
   * adviser from the client's profile); only one retired for going unseen
   * (`stale`) comes back by itself.
   */
  refresh?: boolean;
  /**
   * With `refresh`: the token this install held before Firebase rotated it.
   * Turned off under the old token means off under the new one too, so a
   * rotation cannot turn a device back on.
   */
  previousToken?: string;
}

/** The only revocation a refresh may undo: the device simply went quiet. */
export const REFRESH_REVIVES: ReadonlySet<RevokeReason> = new Set<RevokeReason>(['stale']);

/** A row of `push_outbox` as the dispatcher needs it. */
export interface PushOutboxItem {
  id: string;
  user_id: string;
  kind: string;
  link: string | null;
  attempts: number;
  /** Devices an earlier attempt reached; a retry sends only to the others. */
  delivered_device_ids: string[];
}

export type OutboxStatus = 'pending' | 'sent' | 'skipped' | 'failed';

export interface OutboxOutcome {
  status: OutboxStatus;
  result: string;
  nextAttemptAt?: string;
  /** Replaces the row's delivered devices; left alone when absent. */
  deliveredDeviceIds?: string[];
}

/** What the platform says about sending this person anything at all. */
export interface RecipientGate {
  /** The account is closed or suspended: send nothing. */
  closed: boolean;
}

/** A device as the admin sees it: never the token. */
export interface AdminDeviceRow {
  id: string;
  platform: PushPlatform;
  label: string | null;
  created_at: string;
  last_seen_at: string;
  last_success_at: string | null;
  failure_count: number;
}

export interface AdminLogRow {
  created_at: string;
  kind: string;
  status: PushLogStatus;
  platform: PushPlatform | null;
  error: string | null;
}

export interface AdminOutboxRow {
  created_at: string;
  kind: string;
  status: string;
  result: string | null;
}

export interface PushStore {
  /** The user's devices that are still sent to, most recently seen first. */
  activeDevices(userId: string): Promise<PushDevice[]>;
  /**
   * Add a token, or bring an existing one back to life under this user.
   * Null only for a `refresh` of a token that was turned off.
   */
  registerDevice(input: RegisterDeviceInput): Promise<PushDevice | null>;
  revokeDevice(deviceId: string, reason: RevokeReason): Promise<void>;
  /** Revoke the user's own device by id or by token. False when none matched. */
  revokeOwnDevice(
    userId: string,
    match: { id?: string; token?: string },
    reason: RevokeReason,
  ): Promise<boolean>;
  markSuccess(deviceId: string): Promise<void>;
  /** Count one more refused send against the device; returns the new count. */
  recordFailure(deviceId: string): Promise<number>;
  log(entries: PushLogEntry[]): Promise<void>;
  /**
   * Requests of one kind for the user since a moment, for rate limits. One
   * send writes a row per device, so rows are counted once per request id:
   * a person with five devices still gets five tests, not one.
   */
  countRecent(userId: string, kind: string, sinceIso: string): Promise<number>;
  /** Claim up to `limit` due outbox rows (`public.claim_push_outbox`). */
  claimOutbox(limit: number): Promise<PushOutboxItem[]>;
  finishOutbox(id: string, outcome: OutboxOutcome): Promise<void>;
  recipientGate(userId: string): Promise<RecipientGate>;
  /** For the admin client profile: active devices, without tokens. */
  adminDevices(userId: string): Promise<AdminDeviceRow[]>;
  /** For the admin client profile: the newest delivery attempts. */
  recentLog(userId: string, limit: number): Promise<AdminLogRow[]>;
  /** For the admin client profile: the newest outbox rows. */
  recentOutbox(userId: string, limit: number): Promise<AdminOutboxRow[]>;
}

/** Distinct request ids; a row without one counts by itself. */
export function countRequests(rows: Array<{ request_id: string | null }>): number {
  const ids = new Set<string>();
  let anonymous = 0;
  for (const row of rows) {
    if (row.request_id) ids.add(row.request_id);
    else anonymous += 1;
  }
  return ids.size + anonymous;
}

/** The most rows an admin listing returns. */
const MAX_LISTED = 50;

/** The KV table the main function keeps account state in. */
export const KV_TABLE = 'kv_store_91ed8379';

const DEVICE_COLUMNS =
  'id, user_id, platform, token, label, created_at, last_seen_at, failure_count';

export function createSupabasePushStore(client?: SupabaseClient): PushStore {
  // Lazy: a client built at module top level crashes the function on deploy
  // (the same constraint as `cron-auth.ts`).
  let db = client ?? null;
  const supabase = (): SupabaseClient => {
    db ??= createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    return db;
  };
  const nowIso = () => new Date().toISOString();

  return {
    async activeDevices(userId) {
      const { data, error } = await supabase()
        .from('push_devices')
        .select(DEVICE_COLUMNS)
        .eq('user_id', userId)
        .is('revoked_at', null)
        .order('last_seen_at', { ascending: false })
        .limit(50);
      if (error) throw new Error(`push_devices read failed: ${error.message}`);
      return (data ?? []) as PushDevice[];
    },

    async registerDevice({ userId, token, platform, label, refresh, previousToken }) {
      if (refresh) {
        const tokens = previousToken && previousToken !== token ? [token, previousToken] : [token];
        const { data: existing, error: readError } = await supabase()
          .from('push_devices')
          .select('revoked_at, revoked_reason')
          .in('token', tokens);
        if (readError) throw new Error(`push_devices read failed: ${readError.message}`);
        const rows = (existing ?? []) as Array<{
          revoked_at: string | null;
          revoked_reason: string | null;
        }>;
        const turnedOff = rows.some(
          (row) => row.revoked_at && !REFRESH_REVIVES.has(row.revoked_reason as RevokeReason),
        );
        if (turnedOff) return null;
      }
      const { data, error } = await supabase()
        .from('push_devices')
        .upsert(
          {
            user_id: userId,
            token,
            platform,
            label,
            last_seen_at: nowIso(),
            failure_count: 0,
            revoked_at: null,
            revoked_reason: null,
          },
          { onConflict: 'token' },
        )
        .select(DEVICE_COLUMNS)
        .single();
      if (error || !data) throw new Error(`push_devices write failed: ${error?.message}`);
      return data as PushDevice;
    },

    async revokeDevice(deviceId, reason) {
      const { error } = await supabase()
        .from('push_devices')
        .update({ revoked_at: nowIso(), revoked_reason: reason })
        .eq('id', deviceId)
        .is('revoked_at', null);
      if (error) throw new Error(`push_devices revoke failed: ${error.message}`);
    },

    async revokeOwnDevice(userId, match, reason) {
      if (!match.id && !match.token) return false;
      let query = supabase()
        .from('push_devices')
        .update({ revoked_at: nowIso(), revoked_reason: reason })
        .eq('user_id', userId)
        .is('revoked_at', null);
      query = match.id ? query.eq('id', match.id) : query.eq('token', match.token!);
      const { data, error } = await query.select('id');
      if (error) throw new Error(`push_devices revoke failed: ${error.message}`);
      return (data ?? []).length > 0;
    },

    async markSuccess(deviceId) {
      const { error } = await supabase()
        .from('push_devices')
        .update({ last_success_at: nowIso(), failure_count: 0 })
        .eq('id', deviceId);
      if (error) throw new Error(`push_devices update failed: ${error.message}`);
    },

    async recordFailure(deviceId) {
      const { data, error } = await supabase()
        .from('push_devices')
        .select('failure_count')
        .eq('id', deviceId)
        .single();
      if (error) throw new Error(`push_devices read failed: ${error.message}`);
      const next = ((data as { failure_count?: number } | null)?.failure_count ?? 0) + 1;
      const { error: updateError } = await supabase()
        .from('push_devices')
        .update({ failure_count: next })
        .eq('id', deviceId);
      if (updateError) throw new Error(`push_devices update failed: ${updateError.message}`);
      return next;
    },

    async log(entries) {
      if (entries.length === 0) return;
      const { error } = await supabase().from('push_delivery_log').insert(entries);
      if (error) throw new Error(`push_delivery_log write failed: ${error.message}`);
    },

    async countRecent(userId, kind, sinceIso) {
      const { data, error } = await supabase()
        .from('push_delivery_log')
        .select('request_id')
        .eq('user_id', userId)
        .eq('kind', kind)
        .gte('created_at', sinceIso)
        .limit(500);
      if (error) throw new Error(`push_delivery_log read failed: ${error.message}`);
      return countRequests((data ?? []) as Array<{ request_id: string | null }>);
    },

    async claimOutbox(limit) {
      const { data, error } = await supabase().rpc('claim_push_outbox', { p_limit: limit });
      if (error) throw new Error(`claim_push_outbox failed: ${error.message}`);
      return ((data ?? []) as PushOutboxItem[]).map((row) => ({
        id: row.id,
        user_id: row.user_id,
        kind: row.kind,
        link: row.link,
        attempts: row.attempts,
        delivered_device_ids: row.delivered_device_ids ?? [],
      }));
    },

    async finishOutbox(id, outcome) {
      const done = outcome.status !== 'pending';
      const { error } = await supabase()
        .from('push_outbox')
        .update({
          status: outcome.status,
          result: outcome.result.slice(0, 200),
          finished_at: done ? nowIso() : null,
          ...(outcome.nextAttemptAt ? { next_attempt_at: outcome.nextAttemptAt } : {}),
          ...(outcome.deliveredDeviceIds
            ? { delivered_device_ids: outcome.deliveredDeviceIds }
            : {}),
        })
        .eq('id', id);
      if (error) throw new Error(`push_outbox update failed: ${error.message}`);
    },

    async recipientGate(userId) {
      // The record requireAuth refuses a closed or suspended account on.
      // Turning notifications off is per device (the switch revokes it), so
      // there is no account-wide preference to read here.
      const { data, error } = await supabase()
        .from(KV_TABLE)
        .select('value')
        .eq('key', `security:${userId}`)
        .maybeSingle();
      if (error) throw new Error(`account state read failed: ${error.message}`);
      const security = (data as { value?: { deleted?: unknown; suspended?: unknown } } | null)
        ?.value;
      return { closed: security?.deleted === true || security?.suspended === true };
    },

    async adminDevices(userId) {
      const { data, error } = await supabase()
        .from('push_devices')
        .select('id, platform, label, created_at, last_seen_at, last_success_at, failure_count')
        .eq('user_id', userId)
        .is('revoked_at', null)
        .order('last_seen_at', { ascending: false })
        .limit(MAX_LISTED);
      if (error) throw new Error(`push_devices read failed: ${error.message}`);
      return (data ?? []) as AdminDeviceRow[];
    },

    async recentLog(userId, limit) {
      const { data, error } = await supabase()
        .from('push_delivery_log')
        .select('created_at, kind, status, platform, error')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(Math.min(limit, MAX_LISTED));
      if (error) throw new Error(`push_delivery_log read failed: ${error.message}`);
      return (data ?? []) as AdminLogRow[];
    },

    async recentOutbox(userId, limit) {
      const { data, error } = await supabase()
        .from('push_outbox')
        .select('created_at, kind, status, result')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(Math.min(limit, MAX_LISTED));
      if (error) throw new Error(`push_outbox read failed: ${error.message}`);
      return (data ?? []) as AdminOutboxRow[];
    },
  };
}
