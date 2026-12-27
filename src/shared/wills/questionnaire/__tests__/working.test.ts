import { describe, expect, it } from 'vitest';
import { bequest, familyWill, simpleWill } from '../../__tests__/fixtures';
import {
  emptyBequest,
  emptyPerson,
  emptyWorking,
  mentionsOf,
  nextId,
  readWorking,
  withoutPerson,
  workingFromAnswers,
  type WillWorking,
} from '../working';

/** What the server keeps and gives back: the working copy as JSON. */
const kept = (working: unknown) => JSON.parse(JSON.stringify(working));

/** A working copy in which the sister is mentioned everywhere a person can be. */
function sisterEverywhere(): WillWorking {
  const working = workingFromAnswers(
    familyWill({
      coExecutorPersonId: 'sister',
      bequests: [
        bequest({ id: 'ring', beneficiaryPersonIds: ['sister', 'husband'] }),
        bequest({
          id: 'house',
          type: 'fixed_property',
          description: 'my house',
          beneficiaryPersonIds: ['husband'],
          right: 'usufruct',
          bareOwnerPersonIds: ['sister'],
          ifBeneficiaryPredeceases: 'substitute',
          substitutePersonId: 'sister',
        }),
      ],
    }),
  );
  working.marital.partnerPersonIds.push('sister');
  working.guardians.alternateGuardianPersonId = 'sister';
  working.residue.heirs.push({ personId: 'sister', sharePercent: 10 });
  working.residue.substitutes.push({ forPersonId: 'sister', personId: 'daughter' });
  return working;
}

describe('readWorking', () => {
  it('gives back a working copy that was kept, unchanged', () => {
    for (const working of [emptyWorking(), sisterEverywhere()]) {
      expect(readWorking(kept(working))).toEqual(working);
    }
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['text', 'answers'],
    ['a list', [1, 2]],
    ['a number', 7],
    ['an empty object', {}],
    ['sections of the wrong type', { testator: 'me', people: 'all', bequests: 3, residue: [] }],
  ])('reads %s as a questionnaire nobody has answered', (_name, stored) => {
    expect(readWorking(stored)).toEqual(emptyWorking());
  });

  it('discards hidden partner and alternate choices left by an older editor', () => {
    const w = workingFromAnswers(familyWill());
    w.marital.status = 'divorced';
    w.guardians.guardianPersonId = '';
    w.guardians.alternateGuardianPersonId = 'husband';
    const reopened = readWorking(kept(w));
    expect(reopened.marital.partnerPersonIds).toEqual([]);
    expect(reopened.guardians.alternateGuardianPersonId).toBe('');
    expect(reopened.people).toEqual(w.people);
    expect(reopened.residue.heirs).toEqual(w.residue.heirs);
  });

  it('reads a field of the wrong type as not answered', () => {
    const working = readWorking({
      testator: { fullName: 12, idType: 'driving_licence', domicile: 'mars' },
      marital: { status: 'engaged', maintenanceOrder: 'yes', partnerPersonIds: 'husband' },
      coExecutor: { wanted: 1, personId: 5 },
      hasBequests: 'no',
      minors: { method: 'savings', vestingAge: 30, trusteePersonIds: [1, null] },
      protectInheritances: 0,
      wishes: { funeral: 'at sea', organDonor: 'maybe' },
    });
    expect(working).toEqual(emptyWorking());
  });

  it('keeps an age a trust may hand over at, and no other', () => {
    expect(readWorking({ minors: { vestingAge: 21 } }).minors.vestingAge).toBe(21);
    expect(readWorking({ minors: { vestingAge: 22 } }).minors.vestingAge).toBeNull();
    expect(readWorking({ minors: { vestingAge: '21' } }).minors.vestingAge).toBeNull();
  });

  it('drops a person or a gift with no id, and the second of two with one id', () => {
    const working = readWorking({
      people: [
        { id: 'a', fullName: 'First' },
        { fullName: 'No id' },
        { id: 'a', fullName: 'Second' },
        'not a person',
        { id: ' b ', kind: 'organisation' },
      ],
      bequests: [{ id: 'g' }, { id: 'g', description: 'again' }, {}],
    });
    expect(working.people.map((person) => [person.id, person.fullName])).toEqual([
      ['a', 'First'],
      ['b', ''],
    ]);
    expect(working.people[1].kind).toBe('organisation');
    expect(working.bequests).toEqual([emptyBequest('g')]);
  });

  it('drops an heir or a substitute that names nobody, and a repeated id', () => {
    const working = readWorking({
      residue: {
        heirs: [{ personId: 'a', sharePercent: 60 }, { sharePercent: 40 }, { personId: 'b' }],
        substitutes: [{ forPersonId: 'a', personId: 'c' }, { personId: 'c' }],
        fallbackPersonIds: ['c', 'c', '', 4],
      },
    });
    expect(working.residue).toEqual({
      heirs: [
        { personId: 'a', sharePercent: 60 },
        { personId: 'b', sharePercent: null },
      ],
      ifHeirPredeceases: '',
      substitutes: [{ forPersonId: 'a', personId: 'c' }],
      fallbackPersonIds: ['c'],
    });
  });

  it('cuts text and lists to the length a will can hold', () => {
    const working = readWorking({
      testator: { fullName: 'n'.repeat(500), address: 'a'.repeat(500) },
      people: Array.from({ length: 80 }, (_, index) => ({ id: `p${index}` })),
      bequests: Array.from({ length: 50 }, (_, index) => ({ id: `g${index}` })),
      wishes: { funeralNote: 'w'.repeat(900) },
    });
    expect(working.testator.fullName).toHaveLength(120);
    expect(working.testator.address).toHaveLength(300);
    expect(working.people).toHaveLength(60);
    expect(working.bequests).toHaveLength(40);
    expect(working.wishes.funeralNote).toHaveLength(500);
  });

  it('reads an amount that is not a finite number as not given', () => {
    const working = readWorking({
      bequests: [
        { id: 'a', amount: '5000' },
        { id: 'b', amount: null },
        { id: 'c', amount: 5000 },
      ],
    });
    expect(working.bequests.map((gift) => gift.amount)).toEqual([null, null, 5000]);
  });

  it('never throws, whatever was kept', () => {
    const odd = { people: [null, [], { id: {} }], residue: { heirs: 'x' }, wishes: [] };
    expect(() => readWorking(odd)).not.toThrow();
  });
});

describe('workingFromAnswers', () => {
  it('answers every question a finished will answered', () => {
    const working = workingFromAnswers(familyWill());
    expect(working.marital).toEqual({
      status: 'married',
      marriageType: 'civil',
      regime: 'no_accrual',
      partnerPersonIds: ['husband'],
      maintenanceOrder: false,
    });
    expect(working.guardians).toEqual({
      otherParentAlive: 'yes',
      guardianPersonId: 'sister',
      alternateGuardianPersonId: '',
    });
    expect(working.minors).toEqual({
      method: 'testamentary_trust',
      vestingAge: 21,
      trusteePersonIds: ['sister'],
    });
    expect(working.coExecutor).toEqual({ wanted: false, personId: '' });
    expect(working.hasBequests).toBe(false);
  });

  it('leaves unasked what the will did not say', () => {
    const working = workingFromAnswers(simpleWill());
    expect(working.guardians).toEqual(emptyWorking().guardians);
    expect(working.minors).toEqual(emptyWorking().minors);
    expect(working.wishes).toEqual(emptyWorking().wishes);
  });

  it('does not share a list with the answers it was made from', () => {
    const answers = simpleWill();
    const working = workingFromAnswers(answers);
    working.residue.heirs[0].sharePercent = 50;
    working.residue.fallbackPersonIds.push('sister');
    expect(answers.residue.heirs[0].sharePercent).toBe(100);
    expect(answers.residue.fallbackPersonIds).toEqual(['charity']);
  });
});

describe('nextId', () => {
  it('gives an id no row has', () => {
    expect(nextId('person', [])).toBe('person-1');
    expect(nextId('person', [emptyPerson('person-1')])).toBe('person-2');
    // One was removed from the middle: the count alone would repeat an id.
    expect(nextId('person', [emptyPerson('person-1'), emptyPerson('person-3')])).toBe('person-4');
    expect(nextId('gift', [emptyBequest('gift-2')])).toBe('gift-3');
  });
});

describe('taking a person off the list', () => {
  it('clears an alternate when removing the guardian, but leaves the alternate in other roles', () => {
    const w = workingFromAnswers(familyWill());
    w.guardians.alternateGuardianPersonId = 'husband';
    const removed = withoutPerson(w, 'sister');
    expect(removed.guardians).toEqual({
      otherParentAlive: 'yes',
      guardianPersonId: '',
      alternateGuardianPersonId: '',
    });
    expect(removed.residue.heirs).toEqual(w.residue.heirs);
  });

  it('lists everywhere the will mentions them', () => {
    expect(mentionsOf(sisterEverywhere(), 'sister')).toEqual([
      'your spouse or partner',
      'your co-executor',
      'guardian of your children',
      'alternate guardian of your children',
      'named in a gift',
      'an heir to the rest of your estate',
      'a trustee',
    ]);
    expect(mentionsOf(sisterEverywhere(), 'charity')).toEqual([]);
  });

  it('leaves no mention of them anywhere', () => {
    const without = withoutPerson(sisterEverywhere(), 'sister');
    expect(mentionsOf(without, 'sister')).toEqual([]);
    expect(JSON.stringify(without)).not.toContain('"sister"');
    expect(without.people.map((person) => person.id)).toEqual(['charity', 'husband', 'daughter']);
  });

  it('keeps everyone else where they were', () => {
    const before = sisterEverywhere();
    const without = withoutPerson(before, 'sister');
    expect(without.marital.partnerPersonIds).toEqual(['husband']);
    expect(without.bequests[0].beneficiaryPersonIds).toEqual(['husband']);
    expect(without.residue.heirs).toEqual([{ personId: 'husband', sharePercent: 100 }]);
    expect(without.residue.substitutes).toEqual([{ forPersonId: 'husband', personId: 'daughter' }]);
    expect(without.coExecutor).toEqual({ wanted: true, personId: '' });
    // The working copy passed in is not changed.
    expect(mentionsOf(before, 'sister')).toHaveLength(7);
  });

  it('gives the one heir left everything, since there is no one to share with', () => {
    const before = sisterEverywhere();
    before.residue.heirs = [
      { personId: 'husband', sharePercent: 60 },
      { personId: 'sister', sharePercent: 40 },
    ];
    expect(withoutPerson(before, 'sister').residue.heirs).toEqual([
      { personId: 'husband', sharePercent: 100 },
    ]);
  });

  it('leaves the shares of several heirs left for the person to settle', () => {
    const before = sisterEverywhere();
    before.residue.heirs = [
      { personId: 'husband', sharePercent: 50 },
      { personId: 'daughter', sharePercent: 30 },
      { personId: 'sister', sharePercent: 20 },
    ];
    expect(withoutPerson(before, 'sister').residue.heirs).toEqual([
      { personId: 'husband', sharePercent: 50 },
      { personId: 'daughter', sharePercent: 30 },
    ]);
  });

  it('changes nothing for someone the will does not know', () => {
    const before = sisterEverywhere();
    expect(withoutPerson(before, 'nobody')).toEqual(before);
  });
});
