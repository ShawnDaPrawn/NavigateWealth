/**
 * The will builder's rules, one change at a time.
 *
 * Each case starts from a will the rules accept in silence, changes one
 * answer, and names the issue that answer must raise. The level an issue is
 * raised at is the product decision (owner, 11 December 2026): a blocker stops
 * the will being issued, and a review holds it for an adviser.
 */
import { describe, expect, it } from 'vitest';
import type { WillAnswers } from '../answers';
import { assessWill } from '../assess';
import { WILL_ISSUES, type WillIssueCode } from '../issues';
import { DAUGHTER, TODAY, bequest, familyWill, person, simpleWill } from './fixtures';

const codes = (answers: WillAnswers) => assessWill(answers, TODAY).issues.map((i) => i.code);

describe('a will the rules have nothing to say about', () => {
  it('is simple, can be issued and is not held', () => {
    const assessment = assessWill(simpleWill(), TODAY);
    expect(assessment.issues).toEqual([]);
    expect(assessment).toMatchObject({
      complexity: 'simple',
      canIssue: true,
      heldForReview: false,
    });
  });

  it('is a family will once there is a spouse and a child, and still issues', () => {
    const assessment = assessWill(familyWill(), TODAY);
    expect(assessment.issues.map((i) => i.code)).toEqual(['GUARDIAN_AFTER_SURVIVING_PARENT']);
    expect(assessment).toMatchObject({
      complexity: 'family',
      canIssue: true,
      heldForReview: false,
    });
    expect(assessment.facts.minorChildIds).toEqual(['daughter']);
  });
});

describe('one changed answer raises one named issue', () => {
  const withPeople = (...extra: ReturnType<typeof person>[]) => [...simpleWill().people, ...extra];
  const gift = (overrides: Parameters<typeof bequest>[0]) =>
    simpleWill({ bequests: [bequest(overrides)] });
  const family = (change: (will: WillAnswers) => void) => {
    const will = familyWill();
    change(will);
    return will;
  };
  const simple = (change: (will: WillAnswers) => void) => {
    const will = simpleWill();
    change(will);
    return will;
  };

  const cases: Array<[WillIssueCode, string, WillAnswers]> = [
    // You
    [
      'TESTATOR_UNDER_16',
      'a testator of 15',
      simple((w) => {
        w.testator = {
          ...w.testator,
          idType: 'passport',
          idNumber: 'A1234567',
          dateOfBirth: '2011-06-01',
        };
      }),
    ],
    [
      'TESTATOR_ID_INVALID',
      'a mistyped identity number',
      simple((w) => {
        w.testator.idNumber = '8001015009088';
      }),
    ],
    [
      'TESTATOR_ID_BIRTH_DATE_MISMATCH',
      'a date of birth the number contradicts',
      simple((w) => {
        w.testator.dateOfBirth = '1980-01-02';
      }),
    ],
    [
      'FOREIGN_DOMICILE',
      'a testator living abroad',
      simple((w) => {
        w.testator.domicile = 'other';
      }),
    ],

    // People
    [
      'DUPLICATE_PERSON',
      'the same id twice',
      simpleWill({ people: withPeople(person({ id: 'sister' })) }),
    ],
    [
      'PERSON_ID_INVALID',
      'a mistyped number for an heir',
      simpleWill({
        people: withPeople(person({ id: 'friend', idType: 'sa_id', idNumber: '8506150123080' })),
      }),
    ],
    [
      'PERSON_ID_BIRTH_DATE_MISMATCH',
      'an heir whose identity number says 2015 and whose date says 1980',
      simpleWill({
        people: withPeople(
          person({
            id: 'niece',
            idType: 'sa_id',
            idNumber: '1503205123088',
            dateOfBirth: '1980-01-01',
          }),
        ),
      }),
    ],
    [
      'BIRTH_DATE_MISSING',
      'a child with no date of birth',
      simpleWill({
        people: withPeople(person({ id: 'son', relationship: 'child' })),
      }),
    ],
    [
      'STEPCHILD_ONLY_IF_NAMED',
      'a stepchild',
      simpleWill({
        people: withPeople(
          person({ id: 'step', relationship: 'stepchild', dateOfBirth: '1999-01-01' }),
        ),
      }),
    ],

    // Marriage
    [
      'SPOUSE_MISSING',
      'married with no spouse listed',
      family((w) => {
        w.marital.partnerPersonIds = [];
      }),
    ],
    [
      'MARITAL_REGIME_MISSING',
      'married with no regime',
      family((w) => {
        w.marital.regime = undefined;
      }),
    ],
    [
      'MULTIPLE_SPOUSES_NOT_CUSTOMARY',
      'two spouses in a civil marriage',
      family((w) => {
        w.marital.partnerPersonIds = ['husband', 'sister'];
      }),
    ],
    [
      'POLYGAMOUS_MARRIAGE',
      'two spouses in a customary marriage',
      family((w) => {
        w.marital = {
          ...w.marital,
          marriageType: 'customary',
          partnerPersonIds: ['husband', 'sister'],
        };
      }),
    ],
    [
      'RELIGIOUS_MARRIAGE',
      'a marriage by religious rites',
      family((w) => {
        w.marital.marriageType = 'religious';
      }),
    ],
    [
      'FOREIGN_MATRIMONIAL_REGIME',
      'a foreign regime',
      family((w) => {
        w.marital.regime = 'foreign';
      }),
    ],
    [
      'IN_COMMUNITY_HALF_ESTATE',
      'in community of property',
      family((w) => {
        w.marital.regime = 'in_community';
      }),
    ],
    [
      'ACCRUAL_CLAIM',
      'the accrual system',
      family((w) => {
        w.marital.regime = 'accrual';
      }),
    ],
    [
      'SPOUSE_NOT_PROVIDED_FOR',
      'a spouse who inherits nothing',
      family((w) => {
        w.residue = {
          ...w.residue,
          heirs: [{ personId: 'daughter', sharePercent: 100 }],
          substitutes: [{ forPersonId: 'daughter', personId: 'sister' }],
        };
      }),
    ],
    [
      'LIFE_PARTNER_ONLY_IF_NAMED',
      'a life partner',
      simple((w) => {
        w.marital.status = 'life_partner';
      }),
    ],
    [
      'FORMER_SPOUSE_BENEFITS',
      'a former spouse who inherits',
      simpleWill({
        people: withPeople(person({ id: 'ex', relationship: 'former_spouse' })),
        bequests: [bequest({ beneficiaryPersonIds: ['ex'] })],
      }),
    ],
    [
      'MAINTENANCE_ORDER',
      'a maintenance order',
      simple((w) => {
        w.marital.maintenanceOrder = true;
      }),
    ],

    // Executor
    [
      'CO_EXECUTOR_NOT_A_PERSON',
      'a charity as co-executor',
      simpleWill({ coExecutorPersonId: 'charity' }),
    ],
    ['CO_EXECUTOR_MINOR', 'a child as co-executor', familyWill({ coExecutorPersonId: 'daughter' })],
    [
      'CO_EXECUTOR_ID_MISSING',
      'a co-executor with no identity number',
      simpleWill({
        people: withPeople(person({ id: 'friend' })),
        coExecutorPersonId: 'friend',
      }),
    ],
    [
      'CO_EXECUTOR_MUST_NOT_WITNESS',
      'any co-executor',
      simpleWill({ coExecutorPersonId: 'sister' }),
    ],
    [
      'UNKNOWN_PERSON',
      'a co-executor who is not listed',
      simpleWill({ coExecutorPersonId: 'nobody' }),
    ],

    // Guardians
    [
      'GUARDIAN_NOT_NAMED',
      'no guardian, other parent alive',
      family((w) => {
        w.guardians = { otherParentAlive: 'yes' };
      }),
    ],
    [
      'GUARDIAN_NEEDED',
      'no guardian and no other parent',
      family((w) => {
        w.guardians = { otherParentAlive: 'no' };
      }),
    ],
    [
      'GUARDIAN_NOT_A_PERSON',
      'a charity as guardian',
      family((w) => {
        w.guardians = { otherParentAlive: 'no', guardianPersonId: 'charity' };
      }),
    ],
    [
      'GUARDIAN_MINOR',
      'a child as guardian',
      family((w) => {
        w.guardians = { otherParentAlive: 'no', guardianPersonId: 'daughter' };
      }),
    ],
    [
      'GUARDIAN_ALTERNATE_SAME',
      'the same guardian twice',
      family((w) => {
        w.guardians = {
          otherParentAlive: 'no',
          guardianPersonId: 'sister',
          alternateGuardianPersonId: 'sister',
        };
      }),
    ],

    [
      'GUARDIAN_AFTER_SURVIVING_PARENT',
      'a guardian named while the other parent is alive',
      familyWill(),
    ],

    // Bequests
    [
      'DUPLICATE_BEQUEST',
      'two gifts under one id',
      simpleWill({
        bequests: [bequest(), bequest({ type: 'vehicle', description: 'my car' })],
      }),
    ],
    ['BEQUEST_NO_BENEFICIARY', 'a gift to nobody', gift({ beneficiaryPersonIds: [] })],
    ['CASH_AMOUNT_MISSING', 'a cash gift with no amount', gift({ type: 'cash' })],
    [
      'SUBSTITUTE_MISSING',
      'a substitute chosen but not named',
      gift({ ifBeneficiaryPredeceases: 'substitute' }),
    ],
    ['BARE_OWNER_MISSING', 'a usufruct with no owner', gift({ right: 'usufruct' })],
    [
      'LIMITED_RIGHT',
      'a right of habitation',
      gift({ type: 'fixed_property', right: 'habitation', bareOwnerPersonIds: ['charity'] }),
    ],
    [
      'LIMITED_RIGHT_NOT_POSSIBLE',
      'the use of a sum of money for life',
      gift({ type: 'cash', amount: 50000, right: 'usufruct', bareOwnerPersonIds: ['charity'] }),
    ],
    [
      'FARM_LAND',
      'a farm',
      gift({
        type: 'fixed_property',
        property: { bond: 'none', jointlyOwned: false, farmLand: true },
      }),
    ],
    [
      'JOINTLY_OWNED_PROPERTY',
      'a jointly owned house',
      gift({
        type: 'fixed_property',
        property: { bond: 'none', jointlyOwned: true, farmLand: false },
      }),
    ],
    [
      'BOND_SETTLED_BY_ESTATE',
      'a bond the estate settles',
      gift({
        type: 'fixed_property',
        property: { bond: 'estate_settles', jointlyOwned: false, farmLand: false },
      }),
    ],
    [
      'BOND_TAKEN_OVER_BY_HEIR',
      'a bond the heir takes over',
      gift({
        type: 'fixed_property',
        property: { bond: 'heir_takes_over', jointlyOwned: false, farmLand: false },
      }),
    ],
    ['BUSINESS_INTEREST', 'shares in a company', gift({ type: 'business_interest' })],
    ['FIREARM', 'a firearm', gift({ type: 'firearm' })],

    // Residue
    [
      'RESIDUE_EMPTY',
      'no heir for the residue',
      simple((w) => {
        w.residue.heirs = [];
      }),
    ],
    [
      'RESIDUE_NOT_100',
      'shares that add up to 80%',
      simple((w) => {
        w.residue.heirs = [
          { personId: 'sister', sharePercent: 50 },
          { personId: 'charity', sharePercent: 30 },
        ];
      }),
    ],
    [
      'RESIDUE_DUPLICATE_HEIR',
      'one heir with two shares',
      simple((w) => {
        w.residue.heirs = [
          { personId: 'sister', sharePercent: 50 },
          { personId: 'sister', sharePercent: 50 },
        ];
      }),
    ],
    [
      'NO_FINAL_FALLBACK',
      'nobody as the last resort',
      simple((w) => {
        w.residue.fallbackPersonIds = [];
      }),
    ],

    // Minors
    [
      'MINOR_PROVISION_MISSING',
      'a minor heir and no arrangement',
      familyWill({ minors: undefined }),
    ],
    [
      'POTENTIAL_MINOR_HEIRS',
      'descendants may inherit and no arrangement',
      simple((w) => {
        w.residue.ifHeirPredeceases = 'descendants';
      }),
    ],
    [
      'TRUSTEE_MISSING',
      'a trust with no trustee',
      familyWill({
        minors: { method: 'testamentary_trust', vestingAge: 21, trusteePersonIds: [] },
      }),
    ],
    [
      'TRUSTEE_NOT_A_PERSON',
      'a charity as trustee',
      familyWill({
        minors: { method: 'testamentary_trust', vestingAge: 21, trusteePersonIds: ['charity'] },
      }),
    ],
    [
      'TRUSTEE_MINOR',
      'a child as trustee',
      familyWill({
        minors: { method: 'testamentary_trust', vestingAge: 21, trusteePersonIds: ['daughter'] },
      }),
    ],
    [
      'GUARDIANS_FUND',
      'the Guardian’s Fund',
      familyWill({ minors: { method: 'guardians_fund', vestingAge: 18, trusteePersonIds: [] } }),
    ],
    [
      'GUARDIAN_HOLDS_INHERITANCE',
      'the guardian holds it',
      familyWill({ minors: { method: 'guardian_holds', vestingAge: 18, trusteePersonIds: [] } }),
    ],
    [
      'DEPENDANT_WITH_DISABILITY',
      'an heir who cannot manage their affairs',
      family((w) => {
        w.people = w.people.map((p) =>
          p.id === 'daughter' ? { ...DAUGHTER, hasDisability: true } : p,
        );
      }),
    ],

    // Circumstances
    [
      'FOREIGN_ASSETS',
      'assets abroad',
      simple((w) => {
        w.circumstances.hasForeignAssets = true;
      }),
    ],
    [
      'FOREIGN_WILL',
      'a will abroad',
      simple((w) => {
        w.circumstances.hasForeignWill = true;
      }),
    ],
    [
      'TRUST_ASSETS_OUTSIDE_WILL',
      'an interest in a trust',
      simple((w) => {
        w.circumstances.hasTrustInterests = true;
      }),
    ],
    [
      'DISINHERITANCE',
      'leaving out a child',
      simple((w) => {
        w.circumstances.wantsToDisinherit = true;
      }),
    ],
    [
      'PREVIOUS_WILL_REVOKED',
      'an earlier will',
      simple((w) => {
        w.circumstances.hasPreviousWill = true;
      }),
    ],
  ];

  it.each(cases)('%s: %s', (code, _what, answers) => {
    const assessment = assessWill(answers, TODAY);
    const issue = assessment.issues.find((i) => i.code === code);
    expect(
      issue,
      `issues raised: ${assessment.issues.map((i) => i.code).join(', ')}`,
    ).toBeDefined();
    expect(issue?.severity).toBe(WILL_ISSUES[code].severity);
    expect(issue?.detail.length).toBeGreaterThan(20);
  });

  it('has a case for every issue in the catalogue', () => {
    const covered = new Set(cases.map(([code]) => code));
    const missing = Object.keys(WILL_ISSUES).filter((code) => !covered.has(code as WillIssueCode));
    expect(missing).toEqual([]);
  });
});

describe('what an issue does to the will', () => {
  it('a blocker stops the will being issued', () => {
    const assessment = assessWill(simpleWill({ coExecutorPersonId: 'charity' }), TODAY);
    expect(assessment.canIssue).toBe(false);
  });

  it('a review makes the will complex and holds it, but does not stop the draft', () => {
    const answers = simpleWill();
    answers.circumstances.hasForeignAssets = true;
    expect(assessWill(answers, TODAY)).toMatchObject({
      complexity: 'complex',
      canIssue: true,
      heldForReview: true,
    });
  });

  it('a warning or a note changes neither', () => {
    const answers = simpleWill({ bequests: [bequest({ type: 'firearm' })] });
    answers.circumstances.hasPreviousWill = true;
    expect(assessWill(answers, TODAY)).toMatchObject({
      complexity: 'simple',
      canIssue: true,
      heldForReview: false,
    });
  });
});

describe('more than one spouse', () => {
  const twoSpouses = (marriageType: WillAnswers['marital']['marriageType']) => {
    const will = familyWill();
    will.marital = { ...will.marital, marriageType, partnerPersonIds: ['husband', 'sister'] };
    return assessWill(will, TODAY);
  };

  it('is held for an adviser in a customary or a religious marriage, never refused', () => {
    for (const marriageType of ['customary', 'religious'] as const) {
      const assessment = twoSpouses(marriageType);
      expect(assessment.issues.map((i) => i.code)).toContain('POLYGAMOUS_MARRIAGE');
      expect(assessment).toMatchObject({ canIssue: true, heldForReview: true });
    }
  });

  it('is a mistake to correct in a civil marriage or a civil union', () => {
    for (const marriageType of ['civil', 'civil_union', undefined] as const) {
      expect(twoSpouses(marriageType).canIssue).toBe(false);
    }
  });
});

describe('a reference to someone who is not listed', () => {
  const unknown = (answers: WillAnswers) =>
    assessWill(answers, TODAY)
      .issues.filter((issue) => issue.code === 'UNKNOWN_PERSON')
      .map((issue) => issue.subjectId);

  it('is caught wherever a person can be named', () => {
    const everywhere = familyWill({
      coExecutorPersonId: 'ghost-executor',
      guardians: { otherParentAlive: 'no', guardianPersonId: 'ghost-guardian' },
      bequests: [
        bequest({
          beneficiaryPersonIds: ['ghost-beneficiary'],
          ifBeneficiaryPredeceases: 'substitute',
          substitutePersonId: 'ghost-substitute',
        }),
      ],
      minors: { method: 'testamentary_trust', vestingAge: 21, trusteePersonIds: ['ghost-trustee'] },
    });
    everywhere.marital.partnerPersonIds = ['ghost-spouse'];
    everywhere.residue = {
      heirs: [{ personId: 'ghost-heir', sharePercent: 100 }],
      ifHeirPredeceases: 'other_heirs',
      substitutes: [],
      fallbackPersonIds: ['ghost-fallback'],
    };

    expect(unknown(everywhere).sort()).toEqual([
      'ghost-beneficiary',
      'ghost-executor',
      'ghost-fallback',
      'ghost-guardian',
      'ghost-heir',
      'ghost-spouse',
      'ghost-substitute',
      'ghost-trustee',
    ]);
    expect(assessWill(everywhere, TODAY).canIssue).toBe(false);
  });
});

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
