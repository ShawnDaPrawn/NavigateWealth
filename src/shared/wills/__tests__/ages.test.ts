/** When an age is required and how it affects a will. */
import { describe, expect, it } from 'vitest';
import type { WillAnswers } from '../answers';
import { assessWill } from '../assess';
import { DAUGHTER, TODAY, bequest, familyWill, person, simpleWill } from './fixtures';

const codes = (answers: WillAnswers) => assessWill(answers, TODAY).issues.map((i) => i.code);

describe('an age nobody gave', () => {
  const missing = (answers: WillAnswers) =>
    assessWill(answers, TODAY)
      .issues.filter((issue) => issue.code === 'BIRTH_DATE_MISSING')
      .map((issue) => issue.subjectId);
  const stranger = person({ id: 'stranger' });

  it('is asked for when the person inherits, directly or in someone’s place', () => {
    const people = [...simpleWill().people, stranger];
    expect(
      missing(simpleWill({ people, bequests: [bequest({ beneficiaryPersonIds: ['stranger'] })] })),
    ).toEqual(['stranger']);

    const asFallback = simpleWill({ people });
    asFallback.residue.fallbackPersonIds = ['stranger'];
    expect(missing(asFallback)).toEqual(['stranger']);
    expect(assessWill(asFallback, TODAY).canIssue).toBe(false);
  });

  it('is asked for when the person is appointed to act', () => {
    const people = [...familyWill().people, stranger];
    expect(missing(familyWill({ people, coExecutorPersonId: 'stranger' }))).toEqual(['stranger']);
    expect(
      missing(
        familyWill({ people, guardians: { otherParentAlive: 'no', guardianPersonId: 'stranger' } }),
      ),
    ).toEqual(['stranger']);
    expect(
      missing(
        familyWill({
          people,
          minors: { method: 'testamentary_trust', vestingAge: 21, trusteePersonIds: ['stranger'] },
        }),
      ),
    ).toEqual(['stranger']);
  });

  it('is not asked for a second time when the identity number is the thing mistyped', () => {
    const mistyped = person({ id: 'stranger', idType: 'sa_id', idNumber: '8506150123080' });
    const answers = simpleWill({ people: [...simpleWill().people, mistyped] });
    answers.residue.fallbackPersonIds = ['stranger'];
    const codes = assessWill(answers, TODAY)
      .issues.filter((issue) => issue.subjectId === 'stranger')
      .map((issue) => issue.code);
    expect(codes).toEqual(['PERSON_ID_INVALID']);
  });

  it('is not asked for when the person is only listed, or is an organisation', () => {
    expect(missing(simpleWill({ people: [...simpleWill().people, stranger] }))).toEqual([]);
    expect(missing(simpleWill())).toEqual([]);
  });
});

describe('who counts as a minor', () => {
  it('reads an heir’s age from a South African identity number when no date is given', () => {
    const answers = simpleWill({
      people: [
        ...simpleWill().people,
        person({
          id: 'niece',
          relationship: 'other_relative',
          idType: 'sa_id',
          idNumber: '1503205123088',
        }),
      ],
      bequests: [bequest({ beneficiaryPersonIds: ['niece'] })],
    });
    const assessment = assessWill(answers, TODAY);
    expect(assessment.facts.minorBeneficiaryIds).toEqual(['niece']);
    expect(assessment.issues.map((i) => i.code)).toContain('MINOR_PROVISION_MISSING');
  });

  it('counts a child named only as a substitute, because she can still inherit', () => {
    expect(assessWill(familyWill(), TODAY).facts.minorBeneficiaryIds).toEqual(['daughter']);
    expect(codes(familyWill({ minors: undefined }))).toContain('MINOR_PROVISION_MISSING');
  });

  it('allows a newborn but never counts a future birth as a minor heir', () => {
    const born = (dateOfBirth: string) =>
      assessWill(
        familyWill({
          people: familyWill().people.map((p) => (p.id === 'daughter' ? { ...p, dateOfBirth } : p)),
        }),
        TODAY,
      );
    expect(born(TODAY).canIssue).toBe(true);
    expect(born(TODAY).facts.ages.get('daughter')).toBe(0);
    const future = born('2026-12-12');
    expect(future.facts.ages.has('daughter')).toBe(false);
    expect(future.canIssue).toBe(false);
  });

  it('turns 18 on the birthday, not before', () => {
    const born = (dateOfBirth: string) =>
      assessWill(
        familyWill({
          people: [
            ...simpleWill().people,
            person({ id: 'husband', relationship: 'spouse' }),
            { ...DAUGHTER, dateOfBirth },
          ],
        }),
        TODAY,
      ).facts.minorChildIds;
    expect(born('2008-12-12')).toEqual(['daughter']);
    expect(born('2008-12-11')).toEqual([]);
  });

  it('asks for no guardian when no child is a minor', () => {
    const adultChild = familyWill({ guardians: undefined });
    adultChild.people = adultChild.people.map((p) =>
      p.id === 'daughter' ? { ...p, dateOfBirth: '2000-01-01' } : p,
    );
    expect(codes(adultChild)).not.toContain('GUARDIAN_NEEDED');
    expect(codes(adultChild)).not.toContain('GUARDIAN_NOT_NAMED');
  });
});
