/**
 * What screening against the lists came to, in words, for the finished report,
 * its PDF and the person's record alike. A list without entries was not
 * checked: it is never written down as a list without a match.
 */
import type { ListResult, ScreeningHit } from './riskReport.ts';

export interface ResultInWords {
  text: string;
  tone: 'ok' | 'warn' | 'bad';
}

/** What comparing somebody with one list gave. */
export function listInWords(
  list: Pick<ListResult, 'listId' | 'type' | 'entries'>,
  hitsOfTheRun: readonly ScreeningHit[],
): ResultInWords {
  const hits = hitsOfTheRun.filter((h) => h.listId === list.listId);
  if (hits.some((h) => h.decision === 'confirmed')) {
    return { text: 'Match confirmed', tone: list.type === 'sanctions' ? 'bad' : 'warn' };
  }
  if (hits.some((h) => h.decision === 'open')) {
    return { text: 'Waiting for a decision', tone: 'warn' };
  }
  if (hits.length) return { text: 'Possible match ruled out', tone: 'ok' };
  return list.entries > 0
    ? { text: 'No match', tone: 'ok' }
    : { text: 'Not checked: no entries', tone: 'warn' };
}

const lists = (count: number) => `${count} ${count === 1 ? 'list' : 'lists'}`;

/** "against 2 lists; 1 list had no entries, so nothing was compared with it" */
export function comparedWith(run: ReadonlyArray<Pick<ListResult, 'entries'>>): string {
  const filled = run.filter((l) => l.entries > 0).length;
  const empty = run.length - filled;
  if (!filled) return 'against no list, because none had any entries';
  if (!empty) return `against ${lists(filled)}`;
  return `against ${lists(filled)}; ${lists(empty)} had no entries, so nothing was compared with ${
    empty === 1 ? 'it' : 'them'
  }`;
}
