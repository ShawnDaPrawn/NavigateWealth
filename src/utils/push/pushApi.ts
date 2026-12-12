/**
 * The browser's half of the `notifications` Edge Function's device routes
 * (src/supabase/functions/notifications/device-routes.ts).
 *
 * The function is not the main one, so `api` (which is bound to
 * `make-server-91ed8379`) cannot call it; this borrows `api`'s session token
 * and calls the function directly. Every route needs a signed-in session.
 */
import { api } from '../api/client';
import { supabaseUrl } from '../supabase/info';
import type { PushPlatform } from '../../shared/notifications/pushKinds';

export const NOTIFICATIONS_BASE_URL = `${supabaseUrl}/functions/v1/notifications`;

/** The browser's public Firebase settings, when push is switched on. */
export interface WebPushConfig {
  apiKey: string;
  appId: string;
  projectId: string;
  messagingSenderId: string;
  vapidKey: string;
}

export interface PushConfig {
  enabled: boolean;
  web: WebPushConfig | null;
}

export interface PushDeviceSummary {
  id: string;
  platform: PushPlatform;
  label: string | null;
  createdAt: string;
  lastSeenAt: string;
}

export interface PushSendResult {
  status: 'sent' | 'not_configured' | 'no_devices' | 'failed';
  devices: number;
  accepted: number;
  failed: number;
  revoked: number;
}

/** A client's device, as an admin sees it on the client profile. */
export interface AdminPushDevice extends PushDeviceSummary {
  lastSuccessAt: string | null;
  failureCount: number;
}

export interface AdminPushOverview {
  devices: AdminPushDevice[];
  history: Array<{
    createdAt: string;
    kind: string;
    label: string;
    status: 'accepted' | 'rejected' | 'failed' | 'not_configured' | 'no_devices';
    platform: PushPlatform | null;
    error: string | null;
  }>;
  outbox: Array<{
    createdAt: string;
    kind: string;
    label: string;
    status: string;
    result: string | null;
  }>;
}

export class PushApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'PushApiError';
  }
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = await api.getAccessToken();
  if (!token) throw new PushApiError('Sign in required', 401, 'AUTH_REQUIRED');
  const response = await fetch(`${NOTIFICATIONS_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json().catch(() => null)) as
    (T & { error?: string; code?: string }) | null;
  if (!response.ok) {
    throw new PushApiError(
      json?.error ?? `Request failed (${response.status})`,
      response.status,
      json?.code ?? 'REQUEST_FAILED',
    );
  }
  return json as T;
}

export const pushApi = {
  config: () => call<PushConfig>('GET', '/push/config'),
  devices: () => call<{ devices: PushDeviceSummary[] }>('GET', '/push/devices'),
  /** `refresh`: the app's own daily refresh, which never turns a device back on. */
  register: (input: {
    token: string;
    platform: PushPlatform;
    label: string | null;
    refresh?: boolean;
    /** With `refresh`, the token this device held before Firebase rotated it. */
    previousToken?: string;
  }) => call<{ device: PushDeviceSummary }>('POST', '/push/devices', input),
  remove: (input: { token?: string; id?: string; reason?: 'signed_out' | 'turned_off' }) =>
    call<{ removed: boolean }>('POST', '/push/devices/remove', input),
  test: () => call<PushSendResult>('POST', '/push/test', {}),
  /** Admin only: one client's devices and recent notifications. */
  adminOverview: (userId: string) =>
    call<AdminPushOverview>('GET', `/admin/users/${encodeURIComponent(userId)}/push`),
  /** Admin only: stop sending to one of a client's devices. */
  adminRevoke: (userId: string, deviceId: string) =>
    call<{ removed: boolean }>(
      'POST',
      `/admin/users/${encodeURIComponent(userId)}/push/devices/${encodeURIComponent(deviceId)}/revoke`,
      {},
    ),
};
