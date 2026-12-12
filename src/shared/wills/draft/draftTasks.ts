/**
 * What a model is asked to write: the gifts of particular things, and the
 * rest of the estate.
 *
 * These are the clauses that differ from one client to the next in ways a
 * template handles badly: a house with a bond left to one child with the use
 * of it to a spouse, a firearm, a share in a business. The model writes the
 * sentences; this file decides what they must say. Each requirement states one
 * thing the clause has to provide, with tokens for every person, asset, amount
 * and share, so the model is given no personal detail and no figure to copy.
 *
 * `requiredTokens` is what the draft is checked against afterwards: a clause
 * that drops a beneficiary or names one nobody asked for is refused.
 *
 * Pure.
 */
import type { WillBequest } from '../answers.ts';
import type { ClauseContext } from './fixedClauses.ts';
import { tokensIn } from './tokens.ts';
import { listOf } from './wording.ts';

export interface DraftItem {
  /**
   * `bequest:<id>` or `residue`. The `<id>` is the one the client's browser
   * gave the gift, so this is never shown to a model: whatever drafts the item
   * sends it under a label of its own.
   */
  id: string;
  /** What kind of thing the item is about, for the model's orientation. */
  about: string;
  requirements: string[];
  /** Every token the drafted text must contain; it may contain no other. */
  requiredTokens: string[];
}

export interface DraftedClause {
  id: 'gifts' | 'residue';
  kind: 'drafted';
  heading: string;
  /** One numbered paragraph group per item, in this order. */
  items: DraftItem[];
}

const ABOUT: Record<WillBequest['type'], string> = {
  cash: 'a sum of money',
  fixed_property: 'fixed property (land or a home)',
  vehicle: 'a vehicle',
  firearm: 'a firearm',
  business_interest: 'an interest in a business',
  personal_item: 'a personal item',
  digital_asset: 'a digital asset or online account',
  pet: 'a pet',
  other: 'another asset',
};

const item = (id: string, about: string, requirements: string[]): DraftItem => ({
  id,
  about,
  requirements,
  requiredTokens: [...new Set(tokensIn(requirements.join(' ')))],
});

/** Who takes a gift when the person it was left to has died first. */
function ifTheyDieFirst(bequest: WillBequest, takers: string[], context: ClauseContext): string {
  const several = takers.length > 1;
  const who = several ? 'one of them' : 'that person';
  const others = several
    ? 'that part goes to the others who receive this gift, and if none of them survives the testator, '
    : '';
  const ending = `${others}the gift becomes part of the rest of the estate.`;

  if (bequest.ifBeneficiaryPredeceases === 'descendants') {
    return `If ${who} dies before the testator, their descendants take their place. If they leave no descendants, ${ending}`;
  }
  if (bequest.ifBeneficiaryPredeceases === 'substitute' && bequest.substitutePersonId) {
    const substitute = context.tokens.person(bequest.substitutePersonId);
    return `If ${who} dies before the testator, ${substitute} takes their place. If ${substitute} has also died before the testator, ${ending}`;
  }
  return `If ${who} dies before the testator, ${ending}`;
}

function bequestItem(bequest: WillBequest, context: ClauseContext): DraftItem {
  const { tokens, facts } = context;
  const asset = tokens.asset(bequest.id);
  const receivers = bequest.beneficiaryPersonIds.map(tokens.person);
  const owners = bequest.bareOwnerPersonIds.map(tokens.person);
  const requirements: string[] = [];
  let takers = receivers;

  // The right is read first, so a task never leaves outright what the client
  // left for use only. The rules refuse a limited right over a sum of money
  // (LIMITED_RIGHT_NOT_POSSIBLE), so the amount is only ever left outright.
  if (bequest.right === 'ownership') {
    const what =
      bequest.type === 'cash' && bequest.amount !== undefined ? tokens.amount(bequest.id) : asset;
    requirements.push(`Leave ${what} to ${listOf(receivers)}.`);
  } else {
    const right =
      bequest.right === 'usufruct'
        ? `a usufruct over ${asset}: the right to use it and to take its income for life`
        : `the right to live in ${asset} for life (a right of habitation)`;
    requirements.push(
      `Give ${listOf(receivers)} ${right}. Leave the ownership of ${asset}, subject to that right, to ${listOf(owners)}.`,
      'The right ends when its holder dies, and the owner then has full ownership. The holder does not have to give security.',
      `If ${listOf(receivers)} ${receivers.length > 1 ? 'have all' : 'has'} died before the testator, the right does not arise and the owner takes the asset free of it.`,
    );
    takers = owners;
  }
  if (takers.length > 1) requirements.push('They take it in equal shares.');

  if (bequest.property?.jointlyOwned) {
    requirements.push('The gift is of the testator’s own share in the property and no more.');
  }
  if (bequest.property?.bond === 'heir_takes_over') {
    requirements.push(
      'The property passes subject to any mortgage bond over it. Whoever receives it must take over or settle that debt, and the estate does not pay it.',
    );
  }
  if (bequest.property?.bond === 'estate_settles') {
    requirements.push(
      'The estate settles any mortgage bond over the property from the rest of the estate, so that it passes free of the bond.',
    );
  }
  if (bequest.type === 'firearm') {
    requirements.push(
      'The firearm passes only to a person who obtains the licence the Firearms Control Act 60 of 2000 requires. Until then the executor has it kept in safe custody as that Act requires. If the person does not obtain a licence within a reasonable time, the executor disposes of the firearm lawfully and pays any proceeds to that person.',
    );
  }
  if (bequest.type === 'business_interest') {
    requirements.push(
      bequest.buySellAgreement
        ? 'The gift is subject to the buy-and-sell agreement that binds the interest, and to any other agreement or founding document of the business that does.'
        : 'The gift is subject to any agreement or founding document of the business that binds the interest.',
    );
  }
  if (bequest.type === 'digital_asset') {
    requirements.push(
      'The executor may give the person access to it, or transfer it, as far as the law and the terms of the service allow.',
    );
  }
  if (bequest.type === 'pet') {
    requirements.push('The testator asks the person to give the animal a good home.');
  }

  requirements.push(ifTheyDieFirst(bequest, takers, context));
  const takerIds =
    bequest.right === 'ownership' ? bequest.beneficiaryPersonIds : bequest.bareOwnerPersonIds;
  if (takerIds.some((personId) => facts.byId.get(personId)?.kind === 'organisation')) {
    requirements.push(
      'For an organisation, dying before the testator means no longer existing when the testator dies.',
    );
  }
  return item(`bequest:${bequest.id}`, ABOUT[bequest.type], requirements);
}

export function giftsClause(context: ClauseContext): DraftedClause | null {
  const { bequests } = context.answers;
  if (bequests.length === 0) return null;
  return {
    id: 'gifts',
    kind: 'drafted',
    heading: 'Gifts of particular things',
    items: bequests.map((bequest) => bequestItem(bequest, context)),
  };
}

export function residueClause({ answers, tokens }: ClauseContext): DraftedClause {
  const { residue } = answers;
  const several = residue.heirs.length > 1;
  const heirs = several
    ? residue.heirs.map(
        (heir) => `${tokens.person(heir.personId)} as to ${tokens.share(heir.personId)}`,
      )
    : residue.heirs.map((heir) => tokens.person(heir.personId));
  const requirements = [
    `Leave the rest of the estate to ${several ? heirs.join('; ') : heirs[0]}. The rest of the estate is what remains after the testator’s debts, the costs of winding up the estate, taxes, and the gifts of particular things in this will.`,
  ];

  const toTheOthers = several
    ? 'that heir’s share goes to the other heirs in proportion to their shares.'
    : null;
  if (residue.ifHeirPredeceases === 'descendants') {
    requirements.push(
      `If ${several ? 'an heir' : 'the heir'} dies before the testator, that heir’s descendants take the heir’s share.${toTheOthers ? ` If the heir leaves no descendants, ${toTheOthers}` : ''}`,
    );
  } else if (residue.ifHeirPredeceases === 'named_substitute') {
    for (const substitute of residue.substitutes) {
      requirements.push(
        `If ${tokens.person(substitute.forPersonId)} dies before the testator, ${tokens.person(substitute.personId)} takes that share.`,
      );
    }
    if (toTheOthers) {
      requirements.push(
        `If an heir dies before the testator and has no substitute named here, or the substitute has also died before the testator, ${toTheOthers}`,
      );
    }
  } else if (toTheOthers) {
    requirements.push(`If an heir dies before the testator, ${toTheOthers}`);
  }

  const fallback = residue.fallbackPersonIds.map(tokens.person);
  const nobodyLeft =
    'If nobody named above, and nobody who takes a named person’s place, survives the testator, the rest of the estate goes to';
  requirements.push(
    fallback.length > 0
      ? `${nobodyLeft} ${listOf(fallback)}${fallback.length > 1 ? ' in equal shares' : ''}.`
      : `${nobodyLeft} the testator’s heirs under the law of intestate succession.`,
  );

  return {
    id: 'residue',
    kind: 'drafted',
    heading: 'The rest of my estate',
    items: [item('residue', 'the rest of the estate', requirements)],
  };
}
