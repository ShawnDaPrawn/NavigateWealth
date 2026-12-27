import { describe, expect, it } from 'vitest';
import { answerList } from '..';

describe('answerList', () => {
  it.each([
    ['a list', ['Medical Aid', ' Unit Trust ', '', null], ['Medical Aid', 'Unit Trust']],
    ['a cell with commas', 'Medical Aid, Unit Trust,', ['Medical Aid', 'Unit Trust']],
    [
      // The policy numbers and names between the semicolons hold commas of their own.
      'a cell with semicolons',
      'Life cover (A-1, B-2); Medical aid',
      ['Life cover (A-1, B-2)', 'Medical aid'],
    ],
    ['one answer', 'Medical Aid', ['Medical Aid']],
    ['a stored list as text', '["Medical Aid","Unit Trust"]', ['Medical Aid', 'Unit Trust']],
    ['text that only looks like one', '[Medical Aid, Unit Trust]', ['[Medical Aid', 'Unit Trust]']],
    ['ticks by name', { 'Medical Aid': true, 'Unit Trust': false }, ['Medical Aid']],
    ['an empty text', '  ', []],
    ['nothing', undefined, []],
    ['a number', 3, []],
  ])('reads %s', (_, stored, answers) => {
    expect(answerList(stored)).toEqual(answers);
  });
});
