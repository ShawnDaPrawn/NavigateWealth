/**
 * The code printed on every page of an issued will.
 *
 * Run: npx vitest run src/supabase/functions/wills/__tests__/verification-code.test.ts
 */
import { describe, expect, it } from 'vitest';

import { newVerificationCode, VERIFICATION_CODE } from '../verification-code';

describe('a verification code', () => {
  const codes = Array.from({ length: 2000 }, () => newVerificationCode());

  it('reads NW and three groups of four', () => {
    for (const code of codes) expect(code).toMatch(VERIFICATION_CODE);
    expect(codes[0]).toHaveLength('NW-0000-0000-0000'.length);
  });

  it('never uses the letters that are misread on paper', () => {
    for (const code of codes) expect(code.slice(3)).not.toMatch(/[ILOU]/);
  });

  it('is not the code of another will', () => {
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('uses the whole of its alphabet', () => {
    const used = new Set(codes.flatMap((code) => [...code.slice(3).replaceAll('-', '')]));
    expect([...used].sort().join('')).toBe('0123456789ABCDEFGHJKMNPQRSTVWXYZ');
  });

  it('is refused by the pattern when a letter is not in the alphabet', () => {
    for (const bad of [
      'NW-7K3M-Q9TD-X2HI',
      'NW-7K3M-Q9TD-X2H',
      'nw-7k3m-q9td-x2hp',
      'XX-7K3M-Q9TD-X2HP',
    ]) {
      expect(bad).not.toMatch(VERIFICATION_CODE);
    }
  });
});
