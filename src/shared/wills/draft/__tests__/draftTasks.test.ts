/**
 * What a model is asked to write: the requirements of each gift and of the
 * rest of the estate, and what it is and is not told.
 */
import { describe, expect, it } from 'vitest';
import type { WillAnswers, WillBequest } from '../../answers';
import { assessWill } from '../../assess';
import {
  bequest,
  DAUGHTER,
  familyWill,
  HUSBAND,
  simpleWill,
  TODAY,
} from '../../__tests__/fixtures';
import { PRIMARY_EXECUTOR } from '../../willLaw';
import type { DraftedClause } from '../draftTasks';
import type { FixedClause, FixedClauseId } from '../fixedClauses';
import { planWill, type WillPlan } from '../plan';
import { createResolver, tokensIn } from '../tokens';

const plan = (answers: WillAnswers) => planWill(answers, assessWill(answers, TODAY));
const fixed = (willPlan: WillPlan, id: FixedClauseId) =>
  willPlan.clauses.find((clause): clause is FixedClause => clause.id === id);
const drafted = (willPlan: WillPlan, id: DraftedClause['id']) =>
  willPlan.clauses.find((clause): clause is DraftedClause => clause.id === id);

describe('what a model is asked to write', () => {
  const house = bequest({
    id: 'house',
    type: 'fixed_property',
    description: 'my house at 12 Jacaranda Street, Pretoria (Erf 4521)',
    beneficiaryPersonIds: ['husband'],
    right: 'usufruct',
    bareOwnerPersonIds: ['daughter'],
    ifBeneficiaryPredeceases: 'descendants',
    property: { bond: 'estate_settles', jointlyOwned: true, farmLand: false },
  });
  const cash = bequest({
    id: 'cash',
    type: 'cash',
    description: 'cash',
    amount: 150000,
    beneficiaryPersonIds: ['sister', 'charity'],
    ifBeneficiaryPredeceases: 'substitute',
    substitutePersonId: 'daughter',
  });
  const answers = familyWill({ bequests: [house, cash] });
  const willPlan = plan(answers);
  const gifts = drafted(willPlan, 'gifts');
  const requirementsOf = (id: string) =>
    gifts?.items.find((item) => item.id === id)?.requirements ?? [];
  const resolve = (lines: string[]) => lines.map(createResolver(answers, willPlan.tokens));

  it('spells out a usufruct, who owns the asset, the bond and the testator’s share', () => {
    const text = resolve(requirementsOf('bequest:house')).join(' ');
    expect(text).toContain(
      'Give Sipho Mokoena (identity number 6507125123081) a usufruct over my house at 12 Jacaranda Street, Pretoria (Erf 4521): the right to use it and to take its income for life.',
    );
    expect(text).toContain('subject to that right, to Naledi Mokoena (born on 2 April 2016).');
    expect(text).toContain('The holder does not have to give security.');
    expect(text).toContain('the testator’s own share in the property and no more');
    expect(text).toContain('The estate settles any mortgage bond');
    expect(text).toContain(
      'If that person dies before the testator, their descendants take their place.',
    );
  });

  it('writes a sum of money as a token, shares it equally and names the substitute', () => {
    const lines = requirementsOf('bequest:cash');
    expect(lines[0]).toBe('Leave [[R2]] to [[P1]] and [[P2]].');
    expect(resolve(lines)[0]).toBe(
      'Leave R150 000 (one hundred and fifty thousand rand) to Lerato Mokoena (identity number 8506150123089) and Tshwane Animal Shelter.',
    );
    expect(lines).toContain('They take it in equal shares.');
    expect(lines.join(' ')).toContain(
      'If one of them dies before the testator, [[P4]] takes their place.',
    );
    expect(lines.join(' ')).toContain(
      'For an organisation, dying before the testator means no longer existing',
    );
  });

  it.each<[Partial<WillBequest>, string]>([
    [{ type: 'firearm' }, 'Firearms Control Act 60 of 2000'],
    [
      { type: 'business_interest', buySellAgreement: true },
      'subject to the buy-and-sell agreement',
    ],
    [{ type: 'business_interest' }, 'any agreement or founding document of the business'],
    [{ type: 'digital_asset' }, 'as far as the law and the terms of the service allow'],
    [{ type: 'pet' }, 'give the animal a good home'],
    [
      {
        type: 'fixed_property',
        property: { bond: 'heir_takes_over', jointlyOwned: false, farmLand: false },
      },
      'must take over or settle that debt',
    ],
    [
      { type: 'fixed_property', right: 'habitation', bareOwnerPersonIds: ['charity'] },
      'the right to live in [[A1]] for life',
    ],
  ])('says what %o needs', (overrides, expected) => {
    const willPlan2 = plan(simpleWill({ bequests: [bequest(overrides)] }));
    expect(drafted(willPlan2, 'gifts')?.items[0].requirements.join(' ')).toContain(expected);
  });

  it('never turns a gift for use only into an outright one', () => {
    const forUseOnly = bequest({
      type: 'cash',
      amount: 50000,
      right: 'usufruct',
      bareOwnerPersonIds: ['charity'],
    });
    expect(() => plan(simpleWill({ bequests: [forUseOnly] }))).toThrow(/blocker/);
    const onAHome = bequest({
      type: 'vehicle',
      right: 'habitation',
      bareOwnerPersonIds: ['charity'],
    });
    expect(() => plan(simpleWill({ bequests: [onAHome] }))).toThrow(/blocker/);
  });

  it('gives each residuary heir a share token and says where a dead heir’s share goes', () => {
    const shared = familyWill({
      residue: {
        heirs: [
          { personId: 'husband', sharePercent: 60 },
          { personId: 'daughter', sharePercent: 40 },
        ],
        ifHeirPredeceases: 'descendants',
        substitutes: [],
        fallbackPersonIds: [],
      },
    });
    const residue = drafted(plan(shared), 'residue')?.items[0];
    expect(residue?.requirements[0]).toContain(
      'Leave the rest of the estate to [[P3]] as to [[S1]]; [[P4]] as to [[S2]].',
    );
    expect(residue?.requirements[1]).toBe(
      'If an heir dies before the testator, that heir’s descendants take the heir’s share. If the heir leaves no descendants, that heir’s share goes to the other heirs in proportion to their shares.',
    );
    expect(residue?.requirements.at(-1)).toContain(
      'the testator’s heirs under the law of intestate succession',
    );
    expect(residue?.requiredTokens).toEqual(['[[P3]]', '[[S1]]', '[[P4]]', '[[S2]]']);
    const resolve2 = createResolver(shared, plan(shared).tokens);
    expect(resolve2('[[S1]] and [[S2]]')).toBe('60% and 40%');
  });

  it('names the substitute and the last resort for a single heir, with no share to state', () => {
    const residue = drafted(plan(familyWill()), 'residue')?.items[0];
    expect(residue?.requirements).toEqual([
      'Leave the rest of the estate to [[P3]]. The rest of the estate is what remains after the testator’s debts, the costs of winding up the estate, taxes, and the gifts of particular things in this will.',
      'If [[P3]] dies before the testator, [[P4]] takes that share.',
      'If nobody named above, and nobody who takes a named person’s place, survives the testator, the rest of the estate goes to [[P1]].',
    ]);
    const simple = drafted(plan(simpleWill()), 'residue')?.items[0];
    expect(simple?.requirements).toHaveLength(2);
  });

  it('lists exactly the tokens the draft must use', () => {
    for (const item of [...(gifts?.items ?? []), ...(drafted(willPlan, 'residue')?.items ?? [])]) {
      expect(item.requiredTokens).toEqual([...new Set(tokensIn(item.requirements.join(' ')))]);
      for (const token of item.requiredTokens)
        expect(willPlan.tokens.meaning.has(token)).toBe(true);
    }
  });

  it('is told no name, number, address or description of anything', () => {
    const forTheModel = JSON.stringify(
      willPlan.clauses.filter((clause) => clause.kind === 'drafted'),
    );
    const secrets = [
      answers.testator.fullName,
      answers.testator.idNumber,
      answers.testator.address,
      ...answers.people.flatMap((each) => [
        each.fullName,
        each.idNumber,
        each.dateOfBirth,
        each.registrationNumber,
      ]),
      ...answers.bequests.map((each) => each.description),
      '150',
      'Jacaranda',
      HUSBAND.fullName.split(' ')[0],
      DAUGHTER.fullName.split(' ')[0],
    ].filter((secret): secret is string => Boolean(secret) && secret !== 'cash');
    for (const secret of secrets) expect(forTheModel).not.toContain(secret);
  });

  it('keeps the firm’s own clause out of the model’s hands', () => {
    const forTheModel = JSON.stringify(
      willPlan.clauses.filter((clause) => clause.kind === 'drafted'),
    );
    expect(forTheModel).not.toContain(PRIMARY_EXECUTOR.legalName);
    expect(fixed(willPlan, 'executor')?.paragraphs.join(' ')).toContain(PRIMARY_EXECUTOR.legalName);
  });
});
