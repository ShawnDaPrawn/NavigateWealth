/**
 * Where this browser remembers its push token, shared by `webPush.ts` (which
 * loads Firebase) and `pushSignOut.ts` (which must not).
 */
export const WEB_PUSH_TOKEN_KEY = 'nw.push.webToken';
export const WEB_PUSH_REFRESHED_KEY = 'nw.push.webTokenRefreshedAt';
/** The user id the token was last registered for: another sign-in re-registers. */
export const WEB_PUSH_OWNER_KEY = 'nw.push.webTokenOwner';
