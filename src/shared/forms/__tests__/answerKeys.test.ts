/**
 * The keys answers are saved under: a question's own key, or one made from
 * its block. The fill renderers write them and the printed form reads them.
 */
import { describe, expect, it } from 'vitest';
import {
  choiceAnswerKey,
  gridAnswerKey,
  signatureAnswerKey,
  tickAnswerKey,
  yesNoAnswerKey,
  yesNoDetailsKey,
} from '../answerKeys';

describe('answer keys', () => {
  it('use a question’s own key', () => {
    expect(gridAnswerKey('g1', { key: 'fullName' }, 0)).toBe('fullName');
    expect(choiceAnswerKey({ id: 'r1', data: { key: 'smoker' } })).toBe('smoker');
    expect(yesNoAnswerKey({ id: 'q1', data: { key: 'isPep' } })).toBe('isPep');
    expect(yesNoDetailsKey({ id: 'q1', data: { key: 'isPep' } })).toBe('isPep_details');
    expect(signatureAnswerKey('s1', { key: 'client' }, 0)).toBe('client');
  });

  it('make a key from the block for a question without one', () => {
    expect(gridAnswerKey('g1', {}, 2)).toBe('field_g1_2');
    expect(gridAnswerKey('g1', { key: '' }, 0)).toBe('field_g1_0');
    expect(choiceAnswerKey({ id: 'r1', data: {} })).toBe('radio_r1');
    expect(choiceAnswerKey({ id: 'r1' })).toBe('radio_r1');
    expect(yesNoAnswerKey({ id: 'q1', data: { key: '' } })).toBe('comp_q1');
    expect(yesNoDetailsKey({ id: 'q1', data: {} })).toBe('comp_q1_details');
    expect(tickAnswerKey('c1', 1, 0)).toBe('chk_c1_1_0');
    expect(signatureAnswerKey('s1', {}, 1)).toBe('sig_s1_1');
  });

  it('ignore a key that is not text', () => {
    expect(gridAnswerKey('g1', { key: 7 }, 0)).toBe('field_g1_0');
    expect(choiceAnswerKey({ id: 'r1', data: { key: null } })).toBe('radio_r1');
  });
});
