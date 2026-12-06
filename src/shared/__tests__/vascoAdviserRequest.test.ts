import { describe, expect, it } from 'vitest';
import { answerDigest, normaliseAnswer } from '../vasco-adviser-request';

describe('recognising an answer', () => {
  it('ignores line endings and trailing space, which the stream and the store can disagree on', () => {
    const stored = 'You are covered.\n\nFor R 35,000 a month.';
    const shown = 'You are covered.  \r\n\r\nFor R 35,000 a month.\n';

    expect(normaliseAnswer(shown)).toBe(stored);
    expect(answerDigest(shown)).toBe(answerDigest(stored));
  });

  it('tells two answers apart, including two of the same length', () => {
    expect(answerDigest('You are covered.')).not.toBe(answerDigest('You are exposed.'));
    expect(answerDigest('Answer 1.')).not.toBe(answerDigest('Answer 2.'));
  });

  it('keeps what matters inside a line', () => {
    expect(answerDigest('R 35,000  a month')).not.toBe(answerDigest('R 35,000 a month'));
  });

  it('is stable, short and safe to use as a key', () => {
    const digest = answerDigest('You are covered.');

    expect(digest).toBe(answerDigest('You are covered.'));
    expect(digest).toMatch(/^[0-9a-f]{8}-[0-9a-z]+$/);
  });

  it('copes with an empty answer', () => {
    expect(answerDigest('   ')).toBe(answerDigest(''));
  });
});
