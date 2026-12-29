/**
 * The adverse media check on a risk report: what it holds, what a person can
 * do about it instead of letting the AI search, and what it came to.
 *
 * A search done by hand came to what the person who did it said. It is never
 * written down as "nothing found" because no result is stored with it.
 */

export interface MediaFinding {
  id: string;
  title: string;
  source: string;
  date: string;
  url: string;
  summary: string;
  /** What the AI made of it, or that a person found it themselves. A person decides. */
  aiView: 'relevant' | 'possibly' | 'not_adverse' | 'by_hand';
  decision: '' | 'relevant' | 'dismissed';
  decidedBy: string;
}

export interface AdverseMedia {
  status: 'not_run' | 'skipped' | 'done' | 'unavailable';
  skipReason: string;
  ranAt: string;
  ranBy: string;
  findings: MediaFinding[];
  /** Why the check could not run, in plain words. */
  error: string;
  /**
   * What a person who searched by hand said they found. Missing on a check the
   * AI ran, and on a search by hand recorded before the form asked for it.
   */
  outcome?: 'clear' | 'relevant';
}

export function emptyAdverseMedia(): AdverseMedia {
  return { status: 'not_run', skipReason: '', ranAt: '', ranBy: '', findings: [], error: '' };
}

/** What stands before the words of a search done by hand, where they are stored. */
export const HAND_SEARCH = 'Searched by hand: ';

/** The words of a search done by hand, or '' when nobody searched by hand. */
export function handSearch(media: Pick<AdverseMedia, 'status' | 'skipReason'>): string {
  return media.status === 'done' && media.skipReason.startsWith(HAND_SEARCH)
    ? media.skipReason.slice(HAND_SEARCH.length)
    : '';
}

/**
 * What an adverse media check that was done came to. `not_said` is a search by
 * hand from before the form asked what was found: only its words tell.
 */
export function mediaOutcome(media: AdverseMedia): 'relevant' | 'waiting' | 'clear' | 'not_said' {
  if (media.findings.some((f) => f.decision === 'relevant')) return 'relevant';
  if (media.findings.some((f) => f.aiView !== 'not_adverse' && !f.decision)) return 'waiting';
  return handSearch(media) && !media.outcome ? 'not_said' : 'clear';
}

const EVIDENCE: Record<ReturnType<typeof mediaOutcome>, string> = {
  relevant: 'Relevant results found',
  waiting: 'Results waiting for a decision',
  clear: 'Nothing adverse found',
  not_said: 'Searched by hand',
};

/** The same as a line of evidence beside the requirement it meets. */
export const mediaEvidence = (media: AdverseMedia): string => EVIDENCE[mediaOutcome(media)];

/** What a person did about the check instead of letting the AI search. */
export interface HandledByPerson {
  action: 'skip' | 'manual' | 'reset';
  reason?: string;
  /** What a search by hand came to. A page opened before this was asked sends none. */
  outcome?: 'clear' | 'relevant';
}

/**
 * The check as a person left it, and the line for the report's history. A
 * search by hand that found something is stored as a relevant result, so that
 * it raises the rating and needs approval like one the AI returned.
 */
export function mediaByPerson(
  input: HandledByPerson,
  by: string,
): { media: AdverseMedia; what: string } {
  const reason = input.reason ?? '';
  const done = { ...emptyAdverseMedia(), ranAt: new Date().toISOString(), ranBy: by };
  if (input.action === 'reset') {
    return { media: emptyAdverseMedia(), what: 'Adverse media check reset' };
  }
  if (input.action === 'skip') {
    return {
      media: { ...done, status: 'skipped', skipReason: reason },
      what: `Adverse media check skipped: ${reason}`,
    };
  }
  const media: AdverseMedia = { ...done, status: 'done', skipReason: HAND_SEARCH + reason };
  if (!input.outcome) return { media, what: `Adverse media searched by hand: ${reason}` };
  if (input.outcome === 'clear') {
    return {
      media: { ...media, outcome: 'clear' },
      what: `Adverse media searched by hand, nothing adverse found: ${reason}`,
    };
  }
  return {
    media: {
      ...media,
      outcome: 'relevant',
      findings: [
        {
          id: crypto.randomUUID(),
          title: 'Found in a search by hand',
          source: 'Own search',
          date: '',
          url: '',
          summary: reason,
          aiView: 'by_hand',
          decision: 'relevant',
          decidedBy: by,
        },
      ],
    },
    what: `Adverse media searched by hand, something relevant found: ${reason}`,
  };
}
