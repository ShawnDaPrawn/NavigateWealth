/**
 * Every shape a client's policy register is stored in reads as one list.
 */
import { describe, it, expect } from 'vitest';
import { policyRegisterList } from '../policy-register.ts';

describe('policyRegisterList', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };

  it('reads a flat list, a policies list, a value list and a register keyed by category', () => {
    expect(policyRegisterList([a, b])).toEqual([a, b]);
    expect(policyRegisterList({ policies: [a] })).toEqual([a]);
    expect(policyRegisterList({ value: [b] })).toEqual([b]);
    expect(policyRegisterList({ risk_planning: [a], medical_aid: [b] })).toEqual([a, b]);
  });

  it('reads nothing from anything else', () => {
    expect(policyRegisterList(null)).toEqual([]);
    expect(policyRegisterList('x')).toEqual([]);
    expect(policyRegisterList({})).toEqual([]);
    expect(policyRegisterList({ risk_planning: [a], note: 'x' })).toEqual([]);
  });
});
