/**
 * The answers with which the server refuses an account itself, whatever was
 * asked (`enforceAccountSecurity` in auth-mw.ts). The API client passes them on
 * as `ACCOUNT_REFUSED_EVENT`: a part of the page that was refused for itself
 * could only say that something went wrong.
 */

/** This sign-in has yet to enter an emailed code, or did so too long ago. */
export const SECOND_STEP_DUE = 'TWO_FACTOR_REQUIRED';

/** What the login page says about an account that cannot be used any more. */
export const ACCOUNT_ENDED = {
  ACCOUNT_SUSPENDED:
    'Your account has been suspended. Please contact Navigate Wealth support for assistance.',
  ACCOUNT_DELETED:
    'Your account has been closed. If you believe this is an error, please contact Navigate Wealth support.',
};

export function accountEnded(code: string | undefined): string | undefined {
  return code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_DELETED'
    ? ACCOUNT_ENDED[code]
    : undefined;
}

export function refusesAccount(status: number, code: string | undefined): boolean {
  return status === 403 && (code === SECOND_STEP_DUE || accountEnded(code) !== undefined);
}
