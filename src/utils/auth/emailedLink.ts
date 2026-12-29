/**
 * The session that comes with an emailed link: "Forgot password" and an
 * invitation sign somebody in so that they can choose a password.
 *
 * With the second step on, the server lets such a session do nothing until a
 * code was entered, and AuthContext signs a refused session out. That took the
 * page the very session it sets the password with ("Auth session missing!"),
 * so nobody with the second step on could ever replace a forgotten password.
 */

/** The pages that use it: the one behind the link, and the one with the form. */
const PASSWORD_PAGES = ['/auth/callback', '/reset-password'];

export const isPasswordPage = (path: string): boolean =>
  PASSWORD_PAGES.includes(path.replace(/\/+$/, ''));

/**
 * Whether a session began with an emailed link or code. One that began with a
 * password gets no exception: a browser that was left signed in must not offer
 * to replace the password.
 */
export function beganByEmail(accessToken: string | undefined): boolean {
  try {
    const payload = (accessToken ?? '').split('.')[1] ?? '';
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as {
      amr?: Array<string | { method?: string }>;
    };
    const methods = (claims.amr ?? []).map((by) => (typeof by === 'string' ? by : by.method));
    return methods.length > 0 && !methods.includes('password');
  } catch {
    return false;
  }
}
