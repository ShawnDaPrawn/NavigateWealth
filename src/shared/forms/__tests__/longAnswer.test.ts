import { describe, expect, it } from 'vitest';
import { answerLines, MAX_ANSWER_LINES, screenRows } from '../longAnswer';

describe('answerLines', () => {
  it('gives a question without lines, or with fewer than two, one line', () => {
    expect(answerLines({})).toBe(1);
    expect(answerLines(undefined)).toBe(1);
    expect(answerLines({ lines: 1 })).toBe(1);
    expect(answerLines({ lines: 0 })).toBe(1);
    expect(answerLines({ lines: 'many' })).toBe(1);
    expect(answerLines({ lines: null })).toBe(1);
  });

  it('keeps the lines a long answer asks for, whole, and never more than the most', () => {
    expect(answerLines({ lines: 4 })).toBe(4);
    expect(answerLines({ lines: '12' })).toBe(12);
    expect(answerLines({ lines: 5.7 })).toBe(5);
    expect(answerLines({ lines: 500 })).toBe(MAX_ANSWER_LINES);
  });
});

describe('screenRows', () => {
  it('gives the text box on screen at least three rows and never a page of them', () => {
    expect(screenRows(2)).toBe(3);
    expect(screenRows(5)).toBe(5);
    expect(screenRows(20)).toBe(8);
  });
});
