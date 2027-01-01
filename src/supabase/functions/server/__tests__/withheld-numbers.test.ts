/** The marks that stand in for a client's numbers while a model writes (`withheld-numbers.ts`). */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../ai-model-config.ts', () => ({ callResponses: vi.fn() }));

import { withheldNumbers } from '../withheld-numbers.ts';

const ID = '8001015009087';
const PASSPORT = 'AB12345';

describe('numbers withheld from a model', () => {
  it('gives the same number the same mark in everything that is sent', () => {
    const numbers = withheldNumbers();
    expect(numbers.hide(`SA ID: ${ID}\nPassport: ${PASSPORT}\nSurname: Mokoena`)).toBe(
      'SA ID: [NW-NUMBER-1]\nPassport: [NW-NUMBER-2]\nSurname: Mokoena',
    );
    expect(numbers.hide(`My ID number is ${ID}, not 9002025009086.`)).toBe(
      'My ID number is [NW-NUMBER-1], not [NW-NUMBER-3].',
    );
  });

  it('puts a number back however the mark comes back, and leaves a mark nobody gave', () => {
    const numbers = withheldNumbers();
    numbers.hide(`SA ID: ${ID}`);
    for (const mark of ['[NW-NUMBER-1]', 'NW-NUMBER-1', '[nw-number-1]', '\\[NW-NUMBER-1\\]']) {
      expect(numbers.putBack(`I, Thandi (${mark}), declare`)).toBe(`I, Thandi (${ID}), declare`);
    }
    expect(numbers.putBack('the heir [NW-NUMBER-2]')).toBe('the heir [NW-NUMBER-2]');
  });

  it('tells the model about the marks only where there are any', () => {
    const numbers = withheldNumbers();
    numbers.hide('Retires in 2041 with R1 250 000 a year.');
    expect(numbers.explain('Draft the will.')).toBe('Draft the will.');
    numbers.hide(`SA ID: ${ID}`);
    expect(numbers.explain('Draft the will.')).toContain('[NW-NUMBER-1]');
  });
});
