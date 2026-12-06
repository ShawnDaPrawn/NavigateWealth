/**
 * "Ask my adviser to look at this" — what the portal and the server share.
 *
 * A client reading one of Vasco's answers can hand it to a person. The server
 * (`vasco-adviser-request.ts`) turns that into a task and an email; the portal
 * shows which answers have already been sent. Both need to agree on the limits
 * and on how an answer is recognised, so both read them from here.
 */

/** The longest note a client can add for their adviser. */
export const ADVISER_NOTE_MAX = 1000;

/** How many answers one client can send to their adviser in 24 hours. */
export const ADVISER_REQUESTS_PER_DAY = 5;

/** What the client is told the request went to when no adviser is assigned. */
export const ADVISER_TEAM_LABEL = 'the Navigate Wealth team';

/** One request, as the portal sees it. */
export interface AdviserRequestSummary {
  id: string;
  sessionId: string;
  /** `answerDigest` of the answer it was raised on. */
  answerDigest: string;
  /** ISO time the client sent it. */
  createdAt: string;
  /** Who it went to, for the confirmation: a first name, or the team. */
  sentTo: string;
}

/**
 * An answer with the differences that do not matter removed: the stream and
 * the stored copy can disagree about trailing space and line endings, and
 * nothing else.
 */
export function normaliseAnswer(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/**
 * A short fingerprint of an answer (FNV-1a, 32-bit, with the length). It tells
 * the portal which of the answers on screen were already sent; it is not a
 * security measure, and the server never trusts it in place of the text.
 */
export function answerDigest(text: string): string {
  const normalised = normaliseAnswer(text);
  let hash = 0x811c9dc5;
  for (let index = 0; index < normalised.length; index += 1) {
    hash ^= normalised.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${(hash >>> 0).toString(16).padStart(8, '0')}-${normalised.length.toString(36)}`;
}
