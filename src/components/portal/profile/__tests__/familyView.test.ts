import { describe, expect, it } from 'vitest';
import { dependantsLine, familyInitials, familyMemberLine, relationshipLabel } from '../familyView';

const now = new Date('2026-12-17T10:00:00Z');

describe('family on the profile', () => {
  it('reads relationship, age and birthday the way a person says them', () => {
    expect(familyMemberLine({ relationship: 'spouse', dateOfBirth: '1982-02-02' }, now)).toBe(
      'Spouse · 44 · born 2 Feb 1982',
    );
    // Not "8/19/2014": the old card used the browser's US format.
    expect(familyMemberLine({ relationship: 'child', dateOfBirth: '2014-08-19' }, now)).toBe(
      'Child · 12 · born 19 Aug 2014',
    );
  });

  it('leaves out what is not recorded', () => {
    expect(familyMemberLine({ relationship: 'parent' }, now)).toBe('Parent');
    expect(familyMemberLine({ relationship: '', dateOfBirth: 'not a date' }, now)).toBe('');
    expect(familyMemberLine({ relationship: 'child', dateOfBirth: '2030-01-01' }, now)).toBe(
      'Child',
    );
    expect(relationshipLabel('other')).toBe('Family');
    expect(relationshipLabel('Grandparent')).toBe('Grandparent');
  });

  it('gives initials from the first and last name', () => {
    expect(familyInitials('Lerato Naledi Mokoena')).toBe('LM');
    expect(familyInitials('Sipho')).toBe('S');
    expect(familyInitials('  ')).toBe('?');
  });

  it('counts the people who depend on the client', () => {
    expect(dependantsLine([])).toBeNull();
    expect(dependantsLine([{ isFinanciallyDependent: true }, {}])).toBe(
      '1 person depends on you financially',
    );
    expect(
      dependantsLine([{ isFinanciallyDependent: true }, { isFinanciallyDependent: true }]),
    ).toBe('2 people depend on you financially');
  });
});
