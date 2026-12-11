/**
 * The plan of a will: which clauses a set of answers gets, and what they say
 * once written out.
 */
import { describe, expect, it } from 'vitest';
import type { WillAnswers } from '../../answers';
import { assessWill } from '../../assess';
import { bequest, familyWill, person, simpleWill, TODAY } from '../../__tests__/fixtures';
import type { FixedClauseId } from '../fixedClauses';
import { planWill, type WillPlan } from '../plan';
import { createResolver } from '../tokens';

const plan = (answers: WillAnswers) => planWill(answers, assessWill(answers, TODAY));
const ids = (willPlan: WillPlan) => willPlan.clauses.map((clause) => clause.id);

/** The fixed clauses written out in reading order, by clause id. */
function writtenOut(answers: WillAnswers): Partial<Record<FixedClauseId, string[]>> {
  const willPlan = plan(answers);
  const resolve = createResolver(answers, willPlan.tokens);
  const text: Partial<Record<FixedClauseId, string[]>> = {};
  for (const clause of willPlan.clauses) {
    if (clause.kind === 'fixed') text[clause.id] = clause.paragraphs.map(resolve);
  }
  return text;
}
describe('which clauses a will gets', () => {
  it('gives a single adult the short will', () => {
    expect(ids(plan(simpleWill()))).toEqual([
      'revocation',
      'family',
      'executor',
      'meaning',
      'residue',
      'protection',
    ]);
  });

  it('adds the trust and the guardian for a family with a young child', () => {
    expect(ids(plan(familyWill()))).toEqual([
      'revocation',
      'family',
      'executor',
      'meaning',
      'residue',
      'young_heirs',
      'guardian',
      'protection',
    ]);
  });

  it('adds gifts and wishes only when the client gave some, and drops the protection when declined', () => {
    const answers = simpleWill({
      bequests: [bequest()],
      protectInheritances: false,
      wishes: { funeral: 'cremation' },
    });
    expect(ids(plan(answers))).toEqual([
      'revocation',
      'family',
      'executor',
      'meaning',
      'gifts',
      'residue',
      'wishes',
    ]);
    expect(ids(plan(simpleWill({ wishes: { funeral: 'no_preference' } })))).not.toContain('wishes');
  });

  it('refuses two gifts under one id, which would be written out as the same asset', () => {
    const answers = simpleWill({
      bequests: [bequest(), bequest({ type: 'vehicle', description: 'my car' })],
    });
    expect(() => plan(answers)).toThrow(/blocker/);
  });

  it('refuses to plan from answers the rules refuse', () => {
    const answers = simpleWill();
    answers.residue.heirs = [];
    expect(() => plan(answers)).toThrow(/blocker/);
  });
});

describe('the fixed clauses, written out', () => {
  it('opens with the testator in full', () => {
    expect(plan(simpleWill()).opening).toBe(
      'This is the last will of Thandi Mokoena (identity number 8001015009087), of 12 Jacaranda Street, Pretoria, 0181.',
    );
  });

  it('nominates the firm, fixes its fee and pays nobody else', () => {
    const [nomination, ...rest] = writtenOut(simpleWill()).executor ?? [];
    expect(nomination).toBe(
      'I nominate Wealthfront (Pty) Ltd (registration number 2024/071953/07), trading as Navigate Wealth, or its successor in title, to be the executor of my estate. It acts through the person it nominates in writing.',
    );
    const text = rest.join(' ');
    expect(text).toContain('No executor of my estate has to give security');
    expect(text).toContain(
      'an executor’s fee of 3.5% of the gross value of the assets in my estate and 6% of the income that accrues and is collected after my death, plus value-added tax where it applies',
    );
    expect(text).toContain('The whole of that fee is paid to Wealthfront (Pty) Ltd.');
    expect(text).toContain('No other executor is entitled to a share of it');
    expect(text).not.toContain('co-executor');
  });

  it('adds the co-executor the client chose, and lets the firm act alone without them', () => {
    const executor = writtenOut(simpleWill({ coExecutorPersonId: 'sister' })).executor ?? [];
    expect(executor[1]).toBe(
      'I nominate Lerato Mokoena (identity number 8506150123089) to be co-executor with Wealthfront (Pty) Ltd. If Lerato Mokoena dies before me, or cannot or will not act, Wealthfront (Pty) Ltd acts alone.',
    );
  });

  it('states the marriage and names the children', () => {
    expect(writtenOut(simpleWill()).family).toEqual(['I am not married.']);
    expect(writtenOut(familyWill()).family).toEqual([
      'I am married to Sipho Mokoena (identity number 6507125123081) out of community of property, without the accrual system.',
      'My child is Naledi Mokoena (born on 2 April 2016).',
    ]);
  });

  it('says a will made in community deals with half the joint estate', () => {
    const answers = familyWill();
    answers.marital = { ...answers.marital, marriageType: 'customary', regime: 'in_community' };
    expect(writtenOut(answers).family?.slice(0, 2)).toEqual([
      'I am married to Sipho Mokoena (identity number 6507125123081) under customary law, in community of property.',
      'This will deals with my half share of our joint estate.',
    ]);
  });

  it.each([
    ['divorced', 'I am divorced.'],
    ['widowed', 'I am widowed.'],
  ] as const)('states that the testator is %s', (status, sentence) => {
    const answers = simpleWill({
      marital: { status, partnerPersonIds: [], maintenanceOrder: false },
    });
    expect(writtenOut(answers).family).toEqual([sentence]);
  });

  it('names a life partner without calling it a marriage', () => {
    const partner = person({
      id: 'partner',
      fullName: 'Kagiso Dube',
      relationship: 'life_partner',
      dateOfBirth: '1979-05-05',
    });
    const answers = simpleWill({
      people: [...simpleWill().people, partner],
      marital: { status: 'life_partner', partnerPersonIds: ['partner'], maintenanceOrder: false },
    });
    expect(writtenOut(answers).family).toEqual([
      'I am not married. My life partner is Kagiso Dube (born on 5 May 1979).',
    ]);
  });

  it('keeps a will abroad alive when there is one', () => {
    const answers = simpleWill();
    answers.circumstances = { ...answers.circumstances, hasForeignWill: true };
    expect(writtenOut(answers).revocation).toEqual([
      'I revoke every will, codicil and other testamentary document that I made before this one, except a will that deals only with assets I own outside the Republic of South Africa.',
      'This will deals only with my assets in the Republic of South Africa.',
    ]);
    expect(writtenOut(simpleWill()).revocation).toHaveLength(1);
  });

  it('defines dying first by the survivorship period', () => {
    expect(writtenOut(simpleWill()).meaning?.[0]).toContain('within 30 days after my death');
  });

  it('holds a young heir’s inheritance in trust until the chosen age', () => {
    const trust = writtenOut(familyWill()).young_heirs ?? [];
    expect(trust[0]).toContain('is under 21 when the inheritance becomes payable');
    expect(trust[1]).toBe('The trustee is Lerato Mokoena (identity number 8506150123089).');
    expect(trust.join(' ')).toContain('When the heir turns 21, the trustees hand over');
    expect(trust.join(' ')).not.toContain('Guardian’s Fund');
  });

  it('names several trustees together', () => {
    const answers = familyWill({
      minors: {
        method: 'testamentary_trust',
        vestingAge: 25,
        trusteePersonIds: ['sister', 'husband'],
      },
    });
    const trust = writtenOut(answers).young_heirs ?? [];
    expect(trust[1]).toBe(
      'The trustees are Lerato Mokoena (identity number 8506150123089) and Sipho Mokoena.',
    );
    expect(trust[0]).toContain('is under 25');
  });

  it('pays a minor’s inheritance to the guardian or to the Guardian’s Fund when chosen', () => {
    const held = writtenOut(
      familyWill({ minors: { method: 'guardian_holds', vestingAge: 18, trusteePersonIds: [] } }),
    );
    expect(held.young_heirs?.[0]).toContain('is under 18');
    expect(held.young_heirs?.[0]).toContain('pays it to that heir’s guardian');
    const fund = writtenOut(
      familyWill({ minors: { method: 'guardians_fund', vestingAge: 18, trusteePersonIds: [] } }),
    );
    expect(fund.young_heirs?.[0]).toContain('into the Guardian’s Fund');
  });

  it('nominates a guardian only for a child with no parent left, and an alternate after them', () => {
    // The sister is the trustee one clause earlier, so she is named in full there.
    const answers = familyWill({
      people: [
        ...familyWill().people,
        person({ id: 'aunt', fullName: 'Zanele Khumalo', dateOfBirth: '1975-09-09' }),
      ],
      guardians: {
        otherParentAlive: 'yes',
        guardianPersonId: 'sister',
        alternateGuardianPersonId: 'aunt',
      },
    });
    expect(writtenOut(answers).guardian).toEqual([
      'If I die while a child of mine is under 18, and that child has no other parent or guardian alive, I nominate Lerato Mokoena to be the child’s guardian and to care for the child.',
      'If Lerato Mokoena dies before me, or cannot or will not act, I nominate Zanele Khumalo (born on 9 September 1975) instead.',
    ]);
  });

  it('writes the client’s wishes and says nothing depends on them', () => {
    const answers = simpleWill({
      wishes: {
        funeral: 'burial',
        funeralNote: 'Next to my mother in Mamelodi.',
        organDonor: true,
      },
    });
    expect(writtenOut(answers).wishes).toEqual([
      'I wish to be buried.',
      'About my funeral I add, in my own words: “Next to my mother in Mamelodi.”',
      'I wish to donate my organs and tissue after my death to help others, and I ask my family to tell my doctors so at once.',
      'These are my wishes. They guide my family and my executor, and nothing I leave in this will depends on them.',
    ]);
  });

  it('has the witnesses declare that they may witness', () => {
    const { attestation } = plan(simpleWill());
    expect(attestation.testator).toContain('each of us signs every page');
    expect(attestation.witnesses).toContain('Each of us is 14 or older.');
    expect(attestation.witnesses).toContain('Neither of us inherits under this will');
  });
});

describe('a person named more than once', () => {
  it('is identified in full the first time and by name after that', () => {
    const answers = familyWill({ coExecutorPersonId: 'sister' });
    const text = writtenOut(answers);
    const all = Object.values(text).flat().join(' ');
    expect(all.match(/Lerato Mokoena \(identity number 8506150123089\)/g)).toHaveLength(1);
    expect(text.executor?.[1]).toContain('Lerato Mokoena (identity number');
    expect(text.young_heirs?.[1]).toBe('The trustee is Lerato Mokoena.');
  });
});
