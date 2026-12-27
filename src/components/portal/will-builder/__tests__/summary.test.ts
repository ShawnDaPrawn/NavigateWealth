/**
 * The answers read back on the review, a few lines for each step.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/summary.test.ts
 */
import { describe, expect, it } from 'vitest';

import { familyWill, simpleWill } from '../../../../shared/wills/__tests__/fixtures';
import { QUESTION_STEPS } from '../../../../shared/wills/questionnaire/reading';
import {
  emptyBequest,
  emptyWorking,
  workingFromAnswers,
} from '../../../../shared/wills/questionnaire/working';
import { dayInWords, summarise } from '../summary';

describe('dayInWords', () => {
  it('writes a date out', () => {
    expect(dayInWords('1980-01-01')).toBe('1 January 1980');
    expect(dayInWords('2026-12-31')).toBe('31 December 2026');
  });

  it('leaves alone what is not a date', () => {
    expect(dayInWords('')).toBe('');
    expect(dayInWords('next year')).toBe('next year');
    expect(dayInWords('2026-13-45')).toBe('2026-13-45');
  });
});

describe('what a client reads back', () => {
  it('dates a will by the day in South Africa', () => {
    // Half past midnight on 2 December here is still 1 December in UTC.
    expect(dayInWords('2026-12-01T22:30:00.000Z')).toBe('2 December 2026');
  });

  it('gives a sum of money to the cent, and names nobody who no longer applies', () => {
    const working = workingFromAnswers(familyWill());
    working.hasBequests = true;
    working.bequests = [
      { ...emptyBequest('g1'), type: 'cash', description: 'School fees', amount: 1500.5 },
    ];
    expect(summarise(working, 'bequests')[0]).toMatch(/1.500[.,]50: School fees/);

    // Divorced since: the husband stays on the list of people, not as the spouse.
    working.marital.status = 'divorced';
    working.guardians.guardianPersonId = '';
    expect(summarise(working, 'family').join(' ')).not.toMatch(/spouse or partner/);
    expect(summarise(working, 'guardians')).toEqual(['No guardian named']);
  });
});

describe('summarise', () => {
  it('reads a simple will back', () => {
    const working = workingFromAnswers(simpleWill());
    expect(summarise(working, 'you')).toEqual([
      'Thandi Mokoena',
      'ID number 8001015009087',
      'Born 1 January 1980',
      '12 Jacaranda Street, Pretoria, 0181',
      'South Africa is your permanent home',
    ]);
    expect(summarise(working, 'family')).toEqual([
      'Single',
      '2 people and organisations named: Lerato Mokoena, Tshwane Animal Shelter',
    ]);
    expect(summarise(working, 'executor')).toEqual([
      'Wealthfront (Pty) Ltd, trading as Navigate Wealth',
      'No co-executor',
    ]);
    expect(summarise(working, 'bequests')).toEqual(['No particular gifts']);
    expect(summarise(working, 'residue')).toEqual([
      'Everything to Lerato Mokoena',
      'If an heir dies before you: their share goes to your other heirs',
      'If none of them is alive: Tshwane Animal Shelter',
    ]);
  });

  it('reads a family’s will back, speaking to the person', () => {
    const working = workingFromAnswers(familyWill());
    expect(summarise(working, 'family')[0]).toMatch(/^Married, /);
    expect(summarise(working, 'family')[1]).toBe('Your spouse or partner: Sipho Mokoena');
    expect(summarise(working, 'residue')).toContain(
      'If an heir dies before you: the person you name below takes their share',
    );
    expect(summarise(working, 'residue')).toContain('In place of Sipho Mokoena: Naledi Mokoena');
    expect(summarise(working, 'minors')).toEqual([
      'In a trust set up by your will',
      'Handed over at 21',
      'Trustees: Lerato Mokoena',
    ]);
    // Never the option's own first person.
    for (const step of QUESTION_STEPS) {
      expect(summarise(working, step).join(' ')).not.toMatch(/\b(my|i)\b/i);
    }
  });

  it('gives several heirs their shares, and a sum of money its amount', () => {
    const working = workingFromAnswers(simpleWill());
    working.residue.heirs = [
      { personId: 'sister', sharePercent: 60 },
      { personId: 'charity', sharePercent: null },
    ];
    working.hasBequests = true;
    working.bequests = [
      {
        id: 'gift-1',
        type: 'cash',
        description: 'For her studies',
        amount: 25000,
        beneficiaryPersonIds: ['sister'],
        right: 'ownership',
        bareOwnerPersonIds: [],
        ifBeneficiaryPredeceases: 'residue',
        substitutePersonId: '',
        bond: '',
        jointlyOwned: null,
        farmLand: null,
        buySellAgreement: null,
      },
    ];
    expect(summarise(working, 'residue').slice(0, 2)).toEqual([
      'Lerato Mokoena: 60%',
      'Tshwane Animal Shelter: share not given',
    ]);
    expect(summarise(working, 'bequests')[0]).toMatch(
      /^R\s?25\s?000: For her studies, to Lerato Mokoena$/,
    );
  });

  it('says what applies of the circumstances, and the wishes given', () => {
    const working = workingFromAnswers(simpleWill());
    working.circumstances.hasForeignAssets = true;
    working.protectInheritances = true;
    working.wishes = { funeral: 'cremation', funeralNote: '', organDonor: true };
    expect(summarise(working, 'circumstances')).toEqual([
      'You own something outside South Africa',
      'Inheritances stay out of your heirs’ marriages',
      'Funeral: cremation',
      'You wish to donate your organs and tissue',
    ]);
  });

  it('has something to say of every step before anything is answered', () => {
    const working = emptyWorking();
    for (const step of QUESTION_STEPS) {
      const lines = summarise(working, step);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.every((line) => line.trim().length > 0)).toBe(true);
    }
    expect(summarise(working, 'you')).toEqual(['Not answered yet']);
    expect(summarise(working, 'residue')).toEqual(['No heir chosen yet']);
  });
});
