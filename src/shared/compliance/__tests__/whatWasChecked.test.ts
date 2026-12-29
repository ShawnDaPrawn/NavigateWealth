/**
 * What a check came to, in words. A list nobody has uploaded was not checked,
 * and a search a person did by hand says what they found: neither is ever a
 * clear result by default.
 */
import { describe, expect, it } from 'vitest';
import { comparedWith, handSearch, listInWords, mediaEvidence, mediaOutcome } from '..';
import type { AdverseMedia, MediaFinding, ScreeningHit } from '..';

const hit = (over: Partial<ScreeningHit>): ScreeningHit => ({
  id: 'h1',
  listId: 'l1',
  listType: 'sanctions',
  entryName: 'Thandiwe Nkosi',
  matchedName: 'Thandiwe Nkosi',
  score: 91,
  dob: '',
  reference: '',
  details: '',
  notes: [],
  decision: 'open',
  reason: '',
  decidedBy: '',
  decidedAt: '',
  ...over,
});

const finding = (over: Partial<MediaFinding>): MediaFinding => ({
  id: 'm1',
  title: 'Inquiry',
  source: 'Business Day',
  date: '',
  url: '',
  summary: '',
  aiView: 'possibly',
  decision: '',
  decidedBy: '',
  ...over,
});

const media = (over: Partial<AdverseMedia>): AdverseMedia => ({
  status: 'done',
  skipReason: '',
  ranAt: '',
  ranBy: '',
  findings: [],
  error: '',
  ...over,
});

describe('one list of a screening run', () => {
  const sanctions = { listId: 'l1', type: 'sanctions' as const, entries: 1012 };

  it('found nobody, or was never compared because it holds no entries', () => {
    expect(listInWords(sanctions, [])).toEqual({ text: 'No match', tone: 'ok' });
    expect(listInWords({ ...sanctions, entries: 0 }, [])).toEqual({
      text: 'Not checked: no entries',
      tone: 'warn',
    });
  });

  it('says how its possible matches were decided, and leaves out those of other lists', () => {
    const others = hit({ id: 'h9', listId: 'l2', decision: 'confirmed' });
    expect(listInWords(sanctions, [others]).text).toBe('No match');
    expect(listInWords(sanctions, [hit({ decision: 'cleared' })])).toEqual({
      text: 'Possible match ruled out',
      tone: 'ok',
    });
    expect(listInWords(sanctions, [hit({ decision: 'cleared' }), hit({ id: 'h2' })])).toEqual({
      text: 'Waiting for a decision',
      tone: 'warn',
    });
    expect(listInWords(sanctions, [hit({ decision: 'confirmed' })])).toEqual({
      text: 'Match confirmed',
      tone: 'bad',
    });
    // Being politically exposed is no offence.
    expect(
      listInWords({ ...sanctions, type: 'pep' }, [hit({ listType: 'pep', decision: 'confirmed' })]),
    ).toEqual({ text: 'Match confirmed', tone: 'warn' });
  });
});

describe('what somebody was compared with', () => {
  it('counts only the lists that hold entries', () => {
    expect(comparedWith([{ entries: 5 }])).toBe('against 1 list');
    expect(comparedWith([{ entries: 5 }, { entries: 9 }])).toBe('against 2 lists');
    expect(comparedWith([{ entries: 5 }, { entries: 0 }])).toBe(
      'against 1 list; 1 list had no entries, so nothing was compared with it',
    );
    expect(comparedWith([{ entries: 5 }, { entries: 7 }, { entries: 0 }, { entries: 0 }])).toBe(
      'against 2 lists; 2 lists had no entries, so nothing was compared with them',
    );
    expect(comparedWith([{ entries: 0 }, { entries: 0 }])).toBe(
      'against no list, because none had any entries',
    );
    expect(comparedWith([])).toBe('against no list, because none had any entries');
  });
});

describe('what an adverse media check came to', () => {
  it('follows the decisions on what the search returned', () => {
    expect(mediaOutcome(media({}))).toBe('clear');
    expect(mediaOutcome(media({ findings: [finding({})] }))).toBe('waiting');
    expect(mediaOutcome(media({ findings: [finding({ aiView: 'not_adverse' })] }))).toBe('clear');
    expect(mediaOutcome(media({ findings: [finding({ decision: 'dismissed' })] }))).toBe('clear');
    expect(
      mediaOutcome(media({ findings: [finding({}), finding({ id: 'm2', decision: 'relevant' })] })),
    ).toBe('relevant');
  });

  it('takes a search by hand at the word of whoever did it, and guesses nothing', () => {
    const byHand = media({ skipReason: 'Searched by hand: News24, one article about a debt' });
    expect(handSearch(byHand)).toBe('News24, one article about a debt');
    expect(mediaOutcome(byHand)).toBe('not_said');
    expect(mediaOutcome({ ...byHand, outcome: 'clear' })).toBe('clear');
    const found = {
      ...byHand,
      outcome: 'relevant' as const,
      findings: [finding({ aiView: 'by_hand', decision: 'relevant' })],
    };
    expect(mediaOutcome(found)).toBe('relevant');
    // Taken back afterwards, it waits for a decision like any other result.
    const reopened = { ...found, findings: [finding({ aiView: 'by_hand' })] };
    expect(mediaOutcome(reopened)).toBe('waiting');
  });

  it('is no search by hand when the check was skipped or run by the AI', () => {
    expect(handSearch(media({ status: 'skipped', skipReason: 'Checked last month' }))).toBe('');
    expect(handSearch(media({}))).toBe('');
  });

  it('is evidence in the same words', () => {
    expect(mediaEvidence(media({}))).toBe('Nothing adverse found');
    expect(mediaEvidence(media({ skipReason: 'Searched by hand: News24' }))).toBe(
      'Searched by hand',
    );
    expect(mediaEvidence(media({ findings: [finding({ decision: 'relevant' })] }))).toBe(
      'Relevant results found',
    );
  });
});
