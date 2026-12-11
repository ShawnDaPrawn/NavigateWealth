/**
 * Answer sets for the will builder's tests.
 *
 * `simpleWill()` is a single adult leaving everything to her sister, with a
 * charity as the last resort: the rules raise nothing about it. Each test
 * changes one thing and names the issue that change should raise.
 */
import type { WillAnswers, WillBequest, WillPerson } from '../answers';

/** Every test assesses on this day. */
export const TODAY = '2026-12-11';

export function person(overrides: Partial<WillPerson> & { id: string }): WillPerson {
  return {
    kind: 'person',
    fullName: `Person ${overrides.id}`,
    relationship: 'friend',
    ...overrides,
  };
}

export function bequest(overrides: Partial<WillBequest> = {}): WillBequest {
  return {
    id: 'gift-1',
    type: 'personal_item',
    description: 'my wedding ring',
    beneficiaryPersonIds: ['sister'],
    right: 'ownership',
    bareOwnerPersonIds: [],
    ifBeneficiaryPredeceases: 'residue',
    ...overrides,
  };
}

export function simpleWill(overrides: Partial<WillAnswers> = {}): WillAnswers {
  return {
    schemaVersion: 1,
    testator: {
      fullName: 'Thandi Mokoena',
      idType: 'sa_id',
      idNumber: '8001015009087',
      dateOfBirth: '1980-01-01',
      address: '12 Jacaranda Street, Pretoria, 0181',
      domicile: 'south_africa',
    },
    people: [
      person({
        id: 'sister',
        fullName: 'Lerato Mokoena',
        relationship: 'sibling',
        idType: 'sa_id',
        idNumber: '8506150123089',
      }),
      person({
        id: 'charity',
        kind: 'organisation',
        fullName: 'Tshwane Animal Shelter',
        relationship: 'charity',
      }),
    ],
    marital: { status: 'single', partnerPersonIds: [], maintenanceOrder: false },
    bequests: [],
    residue: {
      heirs: [{ personId: 'sister', sharePercent: 100 }],
      ifHeirPredeceases: 'other_heirs',
      substitutes: [],
      fallbackPersonIds: ['charity'],
    },
    circumstances: {
      hasForeignAssets: false,
      hasForeignWill: false,
      hasTrustInterests: false,
      wantsToDisinherit: false,
      hasPreviousWill: false,
    },
    protectInheritances: true,
    ...overrides,
  };
}

/** A husband and a daughter of ten, added to the simple will's people. */
export const HUSBAND = person({
  id: 'husband',
  fullName: 'Sipho Mokoena',
  relationship: 'spouse',
  idType: 'sa_id',
  idNumber: '6507125123081',
});
export const DAUGHTER = person({
  id: 'daughter',
  fullName: 'Naledi Mokoena',
  relationship: 'child',
  dateOfBirth: '2016-04-02',
});

/** Married out of community, everything to the husband, then the daughter in trust. */
export function familyWill(overrides: Partial<WillAnswers> = {}): WillAnswers {
  const base = simpleWill();
  return {
    ...base,
    people: [...base.people, HUSBAND, DAUGHTER],
    marital: {
      status: 'married',
      marriageType: 'civil',
      regime: 'no_accrual',
      partnerPersonIds: ['husband'],
      maintenanceOrder: false,
    },
    guardians: { otherParentAlive: 'yes', guardianPersonId: 'sister' },
    residue: {
      heirs: [{ personId: 'husband', sharePercent: 100 }],
      ifHeirPredeceases: 'named_substitute',
      substitutes: [{ forPersonId: 'husband', personId: 'daughter' }],
      fallbackPersonIds: ['sister'],
    },
    minors: { method: 'testamentary_trust', vestingAge: 21, trusteePersonIds: ['sister'] },
    ...overrides,
  };
}
