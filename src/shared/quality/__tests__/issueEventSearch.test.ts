import { describe, expect, it } from 'vitest';
import {
  MAX_EVENT_SEARCH_TERM,
  MAX_EVENT_SEARCH_TERMS,
  asIssueEventMatches,
  eventSearchTerms,
} from '../issueEventSearch';

describe('eventSearchTerms', () => {
  it('cuts a search into lower-cased words', () => {
    expect(eventSearchTerms('  Safari   ClientsModule.tsx ')).toEqual([
      'safari',
      'clientsmodule.tsx',
    ]);
  });

  it('leaves out words too short to mean anything, and repeats', () => {
    expect(eventSearchTerms('in Safari on iOS safari')).toEqual(['safari', 'ios']);
  });

  it('uses the first five terms and cuts a very long one', () => {
    const terms = eventSearchTerms('one two three four five six seven');
    expect(terms).toHaveLength(MAX_EVENT_SEARCH_TERMS);
    expect(terms).toEqual(['one', 'two', 'three', 'four', 'five']);
    expect(eventSearchTerms('x'.repeat(200))[0]).toHaveLength(MAX_EVENT_SEARCH_TERM);
  });

  it('is empty for nothing worth searching, or anything that is not text', () => {
    expect(eventSearchTerms('')).toEqual([]);
    expect(eventSearchTerms('a b cd')).toEqual([]);
    expect(eventSearchTerms(undefined)).toEqual([]);
    expect(eventSearchTerms({ query: 'safari' })).toEqual([]);
  });

  it('keeps what a person pasted whole: a request id, a user id, a percent sign', () => {
    expect(eventSearchTerms('REQ-123_abc 100% 11111111-1111-4111-8111-111111111111')).toEqual([
      'req-123_abc',
      '100%',
      '11111111-1111-4111-8111-111111111111',
    ]);
  });
});

describe('asIssueEventMatches', () => {
  it('reads matches keyed by fingerprint', () => {
    expect(
      asIssueEventMatches({
        'fp-a': { events: 3, lastAt: '2026-12-06T10:00:00Z' },
        'fp-b': { events: '2' },
      }),
    ).toEqual({
      'fp-a': { events: 3, lastAt: '2026-12-06T10:00:00Z' },
      'fp-b': { events: 2, lastAt: undefined },
    });
  });

  it('leaves out anything that is not a match', () => {
    expect(
      asIssueEventMatches({
        'fp-a': { events: 0 },
        'fp-b': { events: 'many' },
        'fp-c': null,
        '': { events: 2 },
      }),
    ).toEqual({});
    expect(asIssueEventMatches(null)).toEqual({});
    expect(asIssueEventMatches([{ events: 1 }])).toEqual({});
  });
});
