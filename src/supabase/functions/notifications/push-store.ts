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
}

export interface PushStore {
  /** The user's devices that are still sent to, most recently seen first. */
  activeDevices(userId: string): Promise<PushDevice[]>;
  /** Add a token, or bring an existing one back to life under this user. */
  registerDevice(input: RegisterDeviceInput): Promise<PushDevice>;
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

    async registerDevice({ userId, token, platform, label }) {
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
  };
}
