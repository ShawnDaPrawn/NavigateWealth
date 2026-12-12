/**
 * What the `notifications` function needs from its Edge Function secrets, and
 * whether push is configured at all.
 *
 * Two secrets, both set by an operator in the Supabase dashboard (Project →
 * Edge Functions → Secrets). No tool reads or sets them.
 *
 *   NW_FCM_SERVICE_ACCOUNT_JSON  The Firebase service account's JSON key, as
 *                                downloaded, or the same base64-encoded. It
 *                                lets this function send. It is a secret.
 *
 *   NW_FCM_WEB_CONFIG            The Firebase Web app's public settings and
 *                                the Web Push certificate's public key, as
 *                                JSON: { apiKey, appId, projectId,
 *                                messagingSenderId, vapidKey }. None of these
 *                                is secret (every browser that loads the
 *                                portal receives them); they are kept here so
 *                                that push is switched on in one place.
 *
 * Push is "enabled" for the browser only when both are present and readable.
 * Either one missing, and the opt-in card stays hidden and every send is
 * recorded as `not_configured` instead of failing its caller.
 */

export interface FcmServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface WebPushConfig {
  apiKey: string;
  appId: string;
  projectId: string;
  messagingSenderId: string;
  vapidKey: string;
}

export const SERVICE_ACCOUNT_ENV = 'NW_FCM_SERVICE_ACCOUNT_JSON';
export const WEB_CONFIG_ENV = 'NW_FCM_WEB_CONFIG';

export type EnvReader = (name: string) => string | undefined;

export const denoEnv: EnvReader = (name) => Deno.env.get(name);

function parseJsonObject(raw: string | undefined): Record<string, unknown> | null {
  const text = raw?.trim();
  if (!text) return null;
  const candidates = [text];
  // Accept the key base64-encoded too: some dashboards mangle multi-line values.
  if (!text.startsWith('{')) {
    try {
      candidates.push(atob(text));
    } catch {
      return null;
    }
  }
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // try the next form
    }
  }
  return null;
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** The service account, or null when the secret is missing or unreadable. */
export function readServiceAccount(env: EnvReader = denoEnv): FcmServiceAccount | null {
  const json = parseJsonObject(env(SERVICE_ACCOUNT_ENV));
  if (!json) return null;
  const projectId = nonEmpty(json.project_id);
  const clientEmail = nonEmpty(json.client_email);
  // A key pasted through a form often arrives with its newlines escaped.
  const privateKey =
    typeof json.private_key === 'string' ? nonEmpty(json.private_key.replace(/\\n/g, '\n')) : null;
  if (!projectId || !clientEmail || !privateKey?.includes('PRIVATE KEY')) return null;
  return { projectId, clientEmail, privateKey };
}

/** The browser's Firebase settings, or null when the secret is missing or incomplete. */
export function readWebConfig(env: EnvReader = denoEnv): WebPushConfig | null {
  const json = parseJsonObject(env(WEB_CONFIG_ENV));
  if (!json) return null;
  const apiKey = nonEmpty(json.apiKey);
  const appId = nonEmpty(json.appId);
  const projectId = nonEmpty(json.projectId);
  const messagingSenderId = nonEmpty(json.messagingSenderId);
  const vapidKey = nonEmpty(json.vapidKey);
  if (!apiKey || !appId || !projectId || !messagingSenderId || !vapidKey) return null;
  return { apiKey, appId, projectId, messagingSenderId, vapidKey };
}
