/**
 * Firebase Cloud Messaging, HTTP v1: sign in as the service account, send one
 * message to one token, and say plainly what became of it.
 *
 * No Firebase SDK: the Admin SDK is a Node package far larger than this
 * function, and the two calls it would make are an OAuth token exchange and
 * one POST. Both are here, with WebCrypto doing the RS256 signature.
 *
 * WHAT AN OUTCOME MEANS TO THE CALLER
 * -----------------------------------
 *   accepted        Firebase took it. Delivery to the device is Firebase's.
 *   unregistered    The token is dead (app removed, permission withdrawn,
 *                   expired) or belongs to another Firebase project. Stop
 *                   sending to it.
 *   invalid         Firebase refused the request as malformed. Usually a bad
 *                   token, but a bad payload looks the same, so the caller
 *                   counts these and gives up on a token only after several.
 *   retry           Rate-limited or Firebase was unavailable. Try later.
 *   auth            This side's credentials were refused, or the platform's
 *                   own push credentials (Apple's key) are missing. Nothing
 *                   about the token; an operator has something to fix.
 *   error           Anything else, including the network.
 *
 * https://firebase.google.com/docs/reference/fcm/rest/v1/ErrorCode
 */
import type { FcmServiceAccount } from './push-config.ts';

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export type FcmFailureStatus = 'unregistered' | 'invalid' | 'retry' | 'auth' | 'error';

export type FcmOutcome =
  | { status: 'accepted'; messageId: string }
  | { status: FcmFailureStatus; httpStatus: number; code: string };

/** One FCM v1 `message`, less the token. See `buildMessage` in push-service.ts. */
export type FcmMessage = Record<string, unknown> & { token: string };

export interface FcmSender {
  send(message: FcmMessage): Promise<FcmOutcome>;
}

export interface FcmDeps {
  fetch?: typeof fetch;
  /** Seconds since the epoch. */
  now?: () => number;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function pemToDer(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, '')
    .replace(/-----END [A-Z ]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/** A signed JWT asserting the service account, for Google's token endpoint. */
export async function signServiceAccountJwt(
  account: FcmServiceAccount,
  nowSeconds: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToDer(account.privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const header = base64UrlJson({ alg: 'RS256', typ: 'JWT' });
  const claims = base64UrlJson({
    iss: account.clientEmail,
    scope: FCM_SCOPE,
    aud: GOOGLE_TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  });
  const signingInput = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
}

/** Read Firebase's error code from a refused send. */
function fcmErrorCode(body: unknown): string {
  const error = (body as { error?: { status?: unknown; details?: unknown } } | null)?.error;
  const details = Array.isArray(error?.details) ? error.details : [];
  for (const detail of details) {
    const code = (detail as { errorCode?: unknown } | null)?.errorCode;
    if (typeof code === 'string' && code) return code;
  }
  return typeof error?.status === 'string' && error.status ? error.status : 'UNKNOWN';
}

export function classifyFcmError(httpStatus: number, code: string): FcmFailureStatus {
  if (code === 'UNREGISTERED' || code === 'SENDER_ID_MISMATCH' || httpStatus === 404) {
    return 'unregistered';
  }
  if (code === 'THIRD_PARTY_AUTH_ERROR' || httpStatus === 401 || httpStatus === 403) {
    return 'auth';
  }
  if (code === 'QUOTA_EXCEEDED' || code === 'UNAVAILABLE' || code === 'INTERNAL') return 'retry';
  if (httpStatus === 429 || httpStatus >= 500) return 'retry';
  if (code === 'INVALID_ARGUMENT' || httpStatus === 400) return 'invalid';
  return 'error';
}

export function createFcmSender(account: FcmServiceAccount, deps: FcmDeps = {}): FcmSender {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  let cached: { token: string; expiresAt: number } | null = null;

  async function accessToken(): Promise<string> {
    if (cached && cached.expiresAt - 60 > now()) return cached.token;
    const assertion = await signServiceAccountJwt(account, now());
    const response = await doFetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    const body = (await response.json().catch(() => null)) as {
      access_token?: unknown;
      expires_in?: unknown;
    } | null;
    if (!response.ok || typeof body?.access_token !== 'string') {
      throw new FcmAuthError(response.status);
    }
    const lifetime = typeof body.expires_in === 'number' ? body.expires_in : 3600;
    cached = { token: body.access_token, expiresAt: now() + lifetime };
    return cached.token;
  }

  return {
    async send(message) {
      let token: string;
      try {
        token = await accessToken();
      } catch (error) {
        const httpStatus = error instanceof FcmAuthError ? error.httpStatus : 0;
        return { status: 'auth', httpStatus, code: 'TOKEN_EXCHANGE_FAILED' };
      }
      let response: Response;
      try {
        response = await doFetch(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.projectId)}/messages:send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ message }),
          },
        );
      } catch {
        return { status: 'retry', httpStatus: 0, code: 'NETWORK' };
      }
      const body: unknown = await response.json().catch(() => null);
      if (response.ok) {
        const name = (body as { name?: unknown } | null)?.name;
        return { status: 'accepted', messageId: typeof name === 'string' ? name : '' };
      }
      // A refused access token is ours to refresh, not the device's problem.
      if (response.status === 401) cached = null;
      const code = fcmErrorCode(body);
      return {
        status: classifyFcmError(response.status, code),
        httpStatus: response.status,
        code,
      };
    },
  };
}

class FcmAuthError extends Error {
  constructor(readonly httpStatus: number) {
    super(`Google token exchange refused (${httpStatus})`);
  }
}
