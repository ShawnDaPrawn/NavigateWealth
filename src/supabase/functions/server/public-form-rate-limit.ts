/**
 * Public lead-gen form rate limiting (SECURITY-AUDIT S11, IP dimension)
 * =====================================================================
 *
 * THE HOLE THIS CLOSES
 * --------------------
 * The three public forms — contact, quote request, consultation — each carried
 * their own copy of the same inline limiter, and every copy keyed on the
 * submitted email address alone:
 *
 *     const rateLimitKey = `rate_limit:contact:${email.toLowerCase()}`;
 *
 * The email address is supplied by the same anonymous caller the limit is meant
 * to restrain. Changing one character produces a fresh bucket, so the limit
 * bounded nothing: a script could submit indefinitely by incrementing a counter
 * in the local part. Adding the caller's IP as a second, independent dimension
 * is what makes the limit cost the attacker something they cannot trivially
 * rotate.
 *
 * Both dimensions are checked. Either one tripping rejects the submission.
 *
 * WHY THE IP BUDGET IS LARGER THAN THE EMAIL BUDGET
 * -------------------------------------------------
 * An IP is not a person. Households, offices and mobile carriers put many
 * legitimate visitors behind one address, so an IP budget as tight as the
 * per-email one would reject real enquiries from a shared connection. The IP
 * limit is therefore set to catch scripted abuse (which is orders of magnitude
 * over the limit) rather than to bound honest use precisely.
 *
 * FAIL POSTURE — DELIBERATELY OPEN, AND THIS IS THE REASONED CHOICE
 * -----------------------------------------------------------------
 * If the KV store is unreachable, this returns `allowed` and logs at error.
 *
 * The audit criticises fail-open on the LOGIN limiter, and is right to: there,
 * failing open disables brute-force protection on credentials exactly when an
 * attacker may be causing the degradation. The trade here is different. These
 * are unauthenticated marketing forms; what fail-open admits is spam, while
 * fail-closed would silently drop genuine client enquiries — the revenue path —
 * every time KV blips. For a lead-capture form the cost of a lost enquiry
 * exceeds the cost of a spam entry an admin can delete, so the posture is open
 * and loud rather than closed and quiet. Revisit if spam volume ever makes the
 * other side of that trade cheaper.
 *
 * REQUESTS THAT ARRIVE TOGETHER
 * -----------------------------
 * The count is made in the database, in one step for both dimensions (migration
 * `take_from_limits`), so a script that sends a hundred at once gets no more of them
 * through than one that sends them in a row. A refused request is not counted: an
 * over-limit caller cannot extend their own window by continuing to hammer the endpoint.
 */
import { fullHourlyLimit } from './repositories/request-limits.ts';
import { createModuleLogger } from './stderr-logger.ts';
import {
  extractClientIp,
  type HeaderGetter,
} from '../../../shared/submissions/blockedIpAddresses.ts';

const log = createModuleLogger('public-form-rate-limit');

/** Every public form that is limited, also the KV namespace segment. */
export type PublicFormScope =
  | 'contact'
  | 'quote'
  | 'quote-details'
  | 'consultation'
  | 'csp-report'
  | 'runtime-client'
  | 'newsletter-subscribe'
  | 'newsletter-unsubscribe'
  | 'form-request'
  | 'vasco-handoff'
  | 'vasco-chat';

/** Submissions per email address per window. Matches the previous behaviour. */
export const EMAIL_LIMIT_PER_HOUR = 5;

/**
 * Submissions per IP per window. Higher than the email budget because one
 * address can legitimately front many people — see the note above.
 */
export const IP_LIMIT_PER_HOUR = 15;

/**
 * CSP violation reports per IP per window.
 *
 * Far above the form budgets because this is not a form: one page load on a
 * misconfigured policy legitimately produces several reports, and a browsing
 * session many. The purpose is not to capture every one — reports collapse by
 * fingerprint, so the marginal value of the sixtieth from one address is nil —
 * it is to stop an anonymous caller turning an unauthenticated endpoint into
 * unbounded KV writes and log volume.
 */
export const CSP_REPORT_IP_LIMIT_PER_HOUR = 60;

/**
 * Unsubscribe requests per IP per window.
 *
 * Generous for a human — nobody unsubscribes from twenty newsletters an hour
 * from one address — and low enough that the endpoint cannot be used as an
 * amplifier. Each miss now writes a consent tombstone and calls
 * `removeNewsletterSubscriber`, which scans every `user_profile:` row and
 * rewrites the Newsletter Contacts group; unbounded, that is a KV-growth and
 * CPU vector on an unauthenticated GET.
 */
export const NEWSLETTER_UNSUBSCRIBE_IP_LIMIT_PER_HOUR = 20;

/**
 * Browser error reports from signed-out visitors, per IP per hour. The browser
 * reporter already debounces identical errors, so a real visitor stays far
 * below this even on a badly broken page; the cap only bites a flood.
 */
export const RUNTIME_CLIENT_PUBLIC_IP_LIMIT_PER_HOUR = 30;

/**
 * Submissions of a form sent to a client, per IP per hour. Each link takes one
 * submission, so a family filling in several forms from one connection stays
 * far below this; the cap only bites someone sending to link after link.
 */
export const FORM_REQUEST_IP_LIMIT_PER_HOUR = 30;

/**
 * Chats saved and answers rated on the website's Ask Vasco, per IP per hour. An
 * address may ask 25 questions a day, so an office full of visitors stays below
 * this; it stops a script filling the database.
 */
export const VASCO_CHAT_IP_LIMIT_PER_HOUR = 60;

export interface PublicFormRateLimitResult {
  allowed: boolean;
  /** Which dimension rejected the request. Absent when allowed. */
  limitedBy?: 'email' | 'ip';
}

/** Fail-open, for the reasons above: a store that does not answer refuses nobody. */
async function fullLimit(limits: { id: string; most: number }[]): Promise<string | null> {
  try {
    return await fullHourlyLimit(limits);
  } catch (error) {
    log.error('Rate limit store unavailable; allowing submission (fail-open)', error);
    return null;
  }
}

/**
 * Check — and record — a public form submission against both dimensions.
 *
 * @param scope     which form, used as the KV namespace segment
 * @param email     the submitted address (rotatable by the caller — hence the IP dimension)
 * @param getHeader request header accessor, e.g. `(name) => c.req.header(name)`
 */
export async function checkPublicFormRateLimit(
  scope: PublicFormScope,
  email: string,
  getHeader: HeaderGetter,
): Promise<PublicFormRateLimitResult> {
  const emailId = `${scope}:${email.trim().toLowerCase()}`;
  const clientIp = extractClientIp(getHeader);
  // No resolvable IP (local dev, or a proxy that strips the headers): the email
  // dimension still applies.
  const full = await fullLimit([
    { id: emailId, most: EMAIL_LIMIT_PER_HOUR },
    ...(clientIp ? [{ id: `${scope}:ip:${clientIp}`, most: IP_LIMIT_PER_HOUR }] : []),
  ]);
  if (full === null) return { allowed: true };
  if (full === emailId) {
    log.info('Public form rate limit exceeded (email)', { scope });
    return { allowed: false, limitedBy: 'email' };
  }
  log.warn('Public form rate limit exceeded (ip)', { scope, clientIp });
  return { allowed: false, limitedBy: 'ip' };
}

/**
 * IP-only variant, for endpoints with no submitter identity to bucket on.
 *
 * `checkPublicFormRateLimit` needs an email because a form has one and an
 * address is the more meaningful dimension. A CSP report has neither: the
 * browser sends it, from a page a visitor may not be signed in to. Passing an
 * empty email there would bucket every caller under one key and let a single
 * bot exhaust the budget for everyone, so this takes the IP dimension alone.
 *
 * Fail-open as well: if the bucket store cannot be reached the request
 * proceeds. A store that is down will fail the subsequent write anyway, and
 * refusing all reports on a transient hiccup loses the evidence this endpoint
 * exists to collect.
 */
export async function checkIpOnlyRateLimit(
  scope: PublicFormScope,
  getHeader: HeaderGetter,
  limit: number,
): Promise<PublicFormRateLimitResult> {
  const clientIp = extractClientIp(getHeader);
  if (!clientIp) {
    // No resolvable IP (local dev, or a proxy that strips the headers). There
    // is no other dimension to fall back to here.
    return { allowed: true };
  }

  if (await fullLimit([{ id: `${scope}:ip:${clientIp}`, most: limit }])) {
    log.warn('IP rate limit exceeded', { scope, clientIp, limit });
    return { allowed: false, limitedBy: 'ip' };
  }
  return { allowed: true };
}
