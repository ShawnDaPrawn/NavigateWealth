/**
 * Searching the events of every issue: what a search is made of, and the
 * reading of the answer.
 *
 * The Issues list already searches what an issue says about itself (its
 * title, area, owner). This reaches what only its events know: the browser,
 * the release, the page, a line of the stack, a request id, a user id. The
 * database does the matching (`search_quality_issue_events`); the Edge
 * Function and the browser both cut a search into terms through here, so
 * they always agree on what was asked.
 */

/** A shorter word matches too much to mean anything. */
export const MIN_EVENT_SEARCH_TERM = 3;
export const MAX_EVENT_SEARCH_TERM = 64;
export const MAX_EVENT_SEARCH_TERMS = 5;
/**
 * Issues one search can name. When more match, the ones with the newest
 * matching event are named and the answer says it was cut short.
 */
export const MAX_EVENT_SEARCH_MATCHES = 200;

/**
 * The words of a search, lower-cased, each one once. Every term has to be
 * found somewhere in an event for the event to match. Words under three
 * characters are left out, and nothing past the fifth term is used.
 */
export function eventSearchTerms(query: unknown): string[] {
  if (typeof query !== 'string') return [];
  const terms: string[] = [];
  for (const word of query.toLowerCase().split(/\s+/)) {
    const term = word.slice(0, MAX_EVENT_SEARCH_TERM);
    if (term.length < MIN_EVENT_SEARCH_TERM || terms.includes(term)) continue;
    terms.push(term);
    if (terms.length === MAX_EVENT_SEARCH_TERMS) break;
  }
  return terms;
}

/** One issue a search found through its events. */
export interface IssueEventMatch {
  /** How many of its events match. */
  events: number;
  /** When the newest matching event happened. */
  lastAt?: string;
}

/** Keyed by fingerprint. An issue with no matching event is absent. */
export type IssueEventMatches = Record<string, IssueEventMatch>;

/** The answer to one search. */
export interface IssueEventSearchResult {
  matches: IssueEventMatches;
  /**
   * More issues matched than `MAX_EVENT_SEARCH_MATCHES`. An issue that is not
   * in `matches` may still have a matching event, so the screen must not say
   * that nothing else matches.
   */
  truncated: boolean;
}

/** Reads matches from the database or the API. Anything malformed is left out. */
export function asIssueEventMatches(value: unknown): IssueEventMatches {
  const matches: IssueEventMatches = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return matches;
  for (const [fingerprint, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!fingerprint || !raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const events = Number(entry.events);
    if (!Number.isFinite(events) || events < 1) continue;
    matches[fingerprint] = {
      events: Math.floor(events),
      lastAt: typeof entry.lastAt === 'string' && entry.lastAt ? entry.lastAt : undefined,
    };
  }
  return matches;
}
