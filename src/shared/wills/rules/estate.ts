/**
 * Rules about what is left and to whom: specific gifts, the residue, minors'
 * inheritances and the circumstances that put a will beyond self-service.
 */
import type { WillAnswers, WillBequest } from '../answers.ts';
import type { WillFacts } from '../facts.ts';
import { raise, type WillIssue } from '../issues.ts';
import { WILL_LAW } from '../willLaw.ts';

function unknownPeople(personIds: readonly string[], facts: WillFacts, where: string): WillIssue[] {
  return personIds
    .filter((personId) => !facts.byId.has(personId))
    .map((personId) =>
      raise(
        'UNKNOWN_PERSON',
        `${where} names someone who is not in your list of people.`,
        personId,
      ),
    );
}

function bequestIssuesFor(bequest: WillBequest, facts: WillFacts): WillIssue[] {
  const issues: WillIssue[] = [];
  const label = `"${bequest.description}"`;
  const beneficiaries = bequest.beneficiaryPersonIds;

  issues.push(
    ...unknownPeople(
      [
        ...beneficiaries,
        ...bequest.bareOwnerPersonIds,
        ...(bequest.substitutePersonId ? [bequest.substitutePersonId] : []),
      ],
      facts,
      `The gift of ${label}`,
    ),
  );

  if (beneficiaries.length === 0) {
    issues.push(
      raise('BEQUEST_NO_BENEFICIARY', `Nobody is named to receive ${label}.`, bequest.id),
    );
  }
  if (bequest.type === 'cash' && !bequest.amount) {
    issues.push(raise('CASH_AMOUNT_MISSING', `State the amount in rand for ${label}.`, bequest.id));
  }
  if (bequest.ifBeneficiaryPredeceases === 'substitute' && !bequest.substitutePersonId) {
    issues.push(
      raise(
        'SUBSTITUTE_MISSING',
        `You chose to name someone who inherits ${label} if your first choice dies before you, but nobody is named.`,
        bequest.id,
      ),
    );
  }

  if (
    bequest.ifBeneficiaryPredeceases === 'substitute' &&
    bequest.substitutePersonId &&
    beneficiaries.includes(bequest.substitutePersonId)
  ) {
    issues.push(
      raise(
        'BEQUEST_SUBSTITUTE_SAME',
        `Choose someone else to receive ${label} if your first choice dies before you.`,
        bequest.id,
      ),
    );
  }

  if (bequest.right !== 'ownership') {
    if (bequest.bareOwnerPersonIds.length === 0) {
      issues.push(
        raise(
          'BARE_OWNER_MISSING',
          `Someone has the use of ${label} for life. Say who owns it meanwhile and receives it afterwards.`,
          bequest.id,
        ),
      );
    }
    if (bequest.type === 'cash') {
      issues.push(
        raise(
          'LIMITED_RIGHT_NOT_POSSIBLE',
          `Money is spent when it is used, so ${label} cannot be left to one person to use and to another to own. Leave it outright, or ask an adviser about a trust.`,
          bequest.id,
        ),
      );
    } else if (bequest.right === 'habitation' && bequest.type !== 'fixed_property') {
      issues.push(
        raise(
          'LIMITED_RIGHT_NOT_POSSIBLE',
          `A right to live somewhere applies to a home. For ${label}, choose the use of it for life, or leave it outright.`,
          bequest.id,
        ),
      );
    }
    issues.push(
      raise(
        'LIMITED_RIGHT',
        `Leaving the use of ${label} to one person and ownership to another affects tax, upkeep and what either may do with it. An adviser will check the wording with you.`,
        bequest.id,
      ),
    );
  }

  if (bequest.property?.farmLand) {
    issues.push(
      raise(
        'FARM_LAND',
        beneficiaries.length > 1
          ? `Agricultural land may not be left to more than one person in undivided shares without the Minister’s consent, so the gift of ${label} to ${beneficiaries.length} people may fail. An adviser will help you restructure it.`
          : `Agricultural land may not be split between heirs without the Minister’s consent. An adviser will check that ${label} passes to one owner whatever happens.`,
        bequest.id,
      ),
    );
  }
  if (bequest.property?.jointlyOwned) {
    issues.push(
      raise(
        'JOINTLY_OWNED_PROPERTY',
        `Your will passes only your share of ${label}. The other owner keeps theirs.`,
        bequest.id,
      ),
    );
  }
  if (bequest.property?.bond === 'estate_settles') {
    issues.push(
      raise(
        'BOND_SETTLED_BY_ESTATE',
        `You want the bond on ${label} paid off so your heir receives it free of debt. If your estate is short of cash, the executor may have to sell assets, possibly this one.`,
        bequest.id,
      ),
    );
  }
  if (bequest.property?.bond === 'heir_takes_over') {
    issues.push(
      raise(
        'BOND_TAKEN_OVER_BY_HEIR',
        `Your heir receives ${label} with its bond. The bank must approve them as the new borrower; if it does not, the property may have to be sold.`,
        bequest.id,
      ),
    );
  }

  if (bequest.type === 'business_interest') {
    issues.push(
      raise(
        'BUSINESS_INTEREST',
        bequest.buySellAgreement
          ? `A buy-and-sell agreement decides who takes over ${label}, and it overrides your will. An adviser will make sure the two do not contradict each other.`
          : `Company rules, a shareholders’ agreement or your co-owners’ consent can limit who may inherit ${label}. An adviser will check before your will relies on it.`,
        bequest.id,
      ),
    );
  }
  if (bequest.type === 'firearm') {
    issues.push(
      raise(
        'FIREARM',
        `Your licence ends at your death. Whoever inherits ${label} must apply for their own licence, and the firearm is kept in safe custody until it is granted.`,
        bequest.id,
      ),
    );
  }
  return issues;
}

export function bequestIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  const issues: WillIssue[] = [];
  const seen = new Set<string>();
  for (const bequest of answers.bequests) {
    // The will refers to a gift by its id, so two gifts cannot share one.
    if (seen.has(bequest.id)) {
      issues.push(
        raise(
          'DUPLICATE_BEQUEST',
          `“${bequest.description}” shares its entry with another gift. Remove it and add it again.`,
          bequest.id,
        ),
      );
    }
    seen.add(bequest.id);
    issues.push(...bequestIssuesFor(bequest, facts));
  }
  return issues;
}

/** A last resort can inherit only if no heir or named substitute survives. */
export function canInheritLast(
  residue: {
    heirs: ReadonlyArray<{ personId: string }>;
    ifHeirPredeceases: WillAnswers['residue']['ifHeirPredeceases'] | '';
    substitutes: ReadonlyArray<{ personId: string }>;
  },
  personId: string,
): boolean {
  return (
    !residue.heirs.some((heir) => heir.personId === personId) &&
    !(
      residue.ifHeirPredeceases === 'named_substitute' &&
      residue.substitutes.some((substitute) => substitute.personId === personId)
    )
  );
}

export function residueIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  const { residue } = answers;
  if (residue.heirs.length === 0) {
    return [
      raise(
        'RESIDUE_EMPTY',
        'Whatever is left after debts, costs and specific gifts is the residue. Without an heir for it, that part of your estate is divided by the law of intestacy, not by your will.',
      ),
    ];
  }

  const issues: WillIssue[] = [];
  const heirIds = residue.heirs.map((heir) => heir.personId);
  issues.push(
    ...unknownPeople(
      [...heirIds, ...residue.substitutes.map((s) => s.personId), ...residue.fallbackPersonIds],
      facts,
      'The rest of your estate',
    ),
  );

  if (new Set(heirIds).size !== heirIds.length) {
    issues.push(
      raise('RESIDUE_DUPLICATE_HEIR', 'Give each heir one share of the rest of your estate.'),
    );
  }
  const total = residue.heirs.reduce((sum, heir) => sum + heir.sharePercent, 0);
  if (Math.abs(total - 100) > 0.005) {
    issues.push(
      raise(
        'RESIDUE_NOT_100',
        `The shares add up to ${Number(total.toFixed(2))}%. They must add up to exactly 100% so that nothing is left over and nothing is promised twice.`,
      ),
    );
  }

  if (residue.ifHeirPredeceases === 'named_substitute') {
    for (const personId of heirIds) {
      const choices = residue.substitutes.filter(
        (substitute) => substitute.forPersonId === personId,
      );
      if (choices.length === 1 && choices[0].personId !== personId) continue;
      issues.push(
        raise(
          'RESIDUE_SUBSTITUTE_MISSING',
          `Choose someone else to inherit the share of ${facts.byId.get(personId)?.fullName ?? 'this heir'} if they die before you.`,
          personId,
        ),
      );
    }
  }

  for (const personId of residue.fallbackPersonIds) {
    if (!canInheritLast(residue, personId)) {
      issues.push(
        raise(
          'RESIDUE_FALLBACK_CONFLICT',
          `${facts.byId.get(personId)?.fullName ?? 'This person'} is already an heir or a substitute. Remove them from the last choice.`,
          personId,
        ),
      );
    }
  }
  if (residue.fallbackPersonIds.length === 0) {
    issues.push(
      raise(
        'NO_FINAL_FALLBACK',
        'If every heir you have named, and anyone inheriting in their place, dies before you, the rest of your estate goes to your nearest relatives in the order the law sets. Name a person or a charity if you would prefer otherwise.',
      ),
    );
  }
  return issues;
}

export function minorIssues(answers: WillAnswers, facts: WillFacts): WillIssue[] {
  const issues: WillIssue[] = [];
  const { minors } = answers;
  const namedMinor = facts.minorBeneficiaryIds.length > 0;

  for (const personId of facts.possibleBeneficiaryIds) {
    const person = facts.byId.get(personId);
    if (person?.hasDisability) {
      issues.push(
        raise(
          'DEPENDANT_WITH_DISABILITY',
          `An inheritance paid straight to ${person.fullName} may not be managed in their interest and can affect a grant they receive. A trust for their benefit is usually the right answer, and an adviser will set it up with you.`,
          personId,
        ),
      );
    }
  }

  if (!minors) {
    if (namedMinor) {
      issues.push(
        raise(
          'MINOR_PROVISION_MISSING',
          'One of your heirs is under 18 and cannot receive an inheritance directly. Choose how it should be looked after until they are older.',
        ),
      );
    } else if (facts.descendantsMayInherit) {
      issues.push(
        raise(
          'POTENTIAL_MINOR_HEIRS',
          'If an heir dies before you, their children inherit in their place and may still be minors. Choose how a child’s inheritance should be looked after, so the choice is yours and not the default.',
        ),
      );
    }
    return issues;
  }

  if (minors.method === 'testamentary_trust') {
    if (minors.trusteePersonIds.length === 0) {
      issues.push(
        raise(
          'TRUSTEE_MISSING',
          'A trust needs someone to run it. Name one to three people you trust to manage a child’s inheritance.',
        ),
      );
    }
    for (const personId of minors.trusteePersonIds) {
      const person = facts.byId.get(personId);
      if (!person) {
        issues.push(raise('UNKNOWN_PERSON', 'A trustee is not in your list of people.', personId));
      } else if (person.kind !== 'person') {
        issues.push(
          raise(
            'TRUSTEE_NOT_A_PERSON',
            'Name an individual as trustee, not an organisation.',
            personId,
          ),
        );
      } else if ((facts.ages.get(personId) ?? Infinity) < WILL_LAW.majorityAge) {
        issues.push(
          raise(
            'TRUSTEE_MINOR',
            `${person.fullName} is under 18 and cannot be a trustee.`,
            personId,
          ),
        );
      }
    }
  } else if (namedMinor && minors.method === 'guardians_fund') {
    issues.push(
      raise(
        'GUARDIANS_FUND',
        'The executor will turn the child’s inheritance into cash and pay it to the Guardian’s Fund, run by the Master of the High Court. It is released in full when the child turns 18, and the guardian must apply for anything needed before then.',
      ),
    );
  } else if (namedMinor) {
    issues.push(
      raise(
        'GUARDIAN_HOLDS_INHERITANCE',
        'The child’s guardian will receive and manage the inheritance. Nothing keeps it separate from the guardian’s own money, and the Master may first require the guardian to give security.',
      ),
    );
  }
  return issues;
}

export function circumstanceIssues(answers: WillAnswers): WillIssue[] {
  const issues: WillIssue[] = [];
  const { circumstances } = answers;

  if (circumstances.hasForeignAssets) {
    issues.push(
      raise(
        'FOREIGN_ASSETS',
        'Another country’s rules on inheritance, tax and probate apply to assets held there. An adviser will check whether this will can deal with them or whether you need a second will in that country.',
      ),
    );
  }
  if (circumstances.hasForeignWill) {
    issues.push(
      raise(
        'FOREIGN_WILL',
        'A South African will normally cancels every earlier will. Yours must leave the foreign will standing, and an adviser will check that the two fit together.',
      ),
    );
  }
  if (circumstances.wantsToDisinherit) {
    issues.push(
      raise(
        'DISINHERITANCE',
        'You are free to choose your heirs, but a spouse and a child who still needs support can claim maintenance from your estate. An adviser will explain the claim and how to word your wishes.',
      ),
    );
  }
  if (circumstances.hasTrustInterests) {
    issues.push(
      raise(
        'TRUST_ASSETS_OUTSIDE_WILL',
        'What a trust owns belongs to the trust and is dealt with under its deed. Only what the trust owes you, such as a loan account, forms part of your estate.',
      ),
    );
  }
  if (circumstances.hasPreviousWill) {
    issues.push(
      raise(
        'PREVIOUS_WILL_REVOKED',
        'Until you sign this will in front of two witnesses, your earlier will stays in force. Once this one is signed, destroy the old original and every copy.',
      ),
    );
  }
  return issues;
}
