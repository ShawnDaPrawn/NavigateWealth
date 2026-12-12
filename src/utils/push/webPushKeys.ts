/**
 * Where this browser remembers its push token, shared by `webPush.ts` (which
 * loads Firebase) and `pushSignOut.ts` (which must not).
 */
export const WEB_PUSH_TOKEN_KEY = 'nw.push.webToken';
export const WEB_PUSH_REFRESHED_KEY = 'nw.push.webTokenRefreshedAt';
