/**
 * A web address as a person types it, made into one a link can use. Without
 * "https://" in front of it a browser looks for a page of our own site.
 */

/** Turns "www.x.co" or "x.co/a" into an https URL; '' for anything that is not http(s). */
export function toWebUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return '';
  return `https://${value}`;
}

/** The same for a link that may also write to a mailbox or dial a number. */
export function toLink(raw: string): string {
  const value = raw.trim();
  if (/^(mailto|tel):/i.test(value)) return value;
  return /^[^\s@/:]+@[^\s@/]+$/.test(value) ? `mailto:${value}` : toWebUrl(value);
}
