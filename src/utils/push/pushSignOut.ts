/**
 * Signing out stops this browser receiving the signed-out person's
 * notifications.
 *
 * Called from `AuthContext.logout` BEFORE the Supabase session is ended,
 * because the request needs it. It never holds a sign-out up for long and
 * never fails one: a slow or failed request is abandoned after
 * SIGN_OUT_PUSH_TIMEOUT_MS, and the token is forgotten locally either way.
 * It loads no Firebase code: the token it needs is in localStorage.
 */
import { pushApi } from './pushApi';
import { WEB_PUSH_OWNER_KEY, WEB_PUSH_REFRESHED_KEY, WEB_PUSH_TOKEN_KEY } from './webPushKeys';

export const SIGN_OUT_PUSH_TIMEOUT_MS = 2000;

export async function forgetPushDeviceOnSignOut(): Promise<void> {
  let token: string | null;
  try {
    token = window.localStorage.getItem(WEB_PUSH_TOKEN_KEY);
    window.localStorage.removeItem(WEB_PUSH_TOKEN_KEY);
    window.localStorage.removeItem(WEB_PUSH_REFRESHED_KEY);
    window.localStorage.removeItem(WEB_PUSH_OWNER_KEY);
  } catch {
    return;
  }
  if (!token) return;
  await Promise.race([
    pushApi.remove({ token, reason: 'signed_out' }).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, SIGN_OUT_PUSH_TIMEOUT_MS)),
  ]);
}
