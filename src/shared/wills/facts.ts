/**
 * What the answers imply: who is a minor, who inherits, who the children are.
 *
 * Every rule asks these questions, so they are answered once, here, and the
 * rules stay readable. Pure: the caller passes today's date as YYYY-MM-DD.
 */
import type { WillAnswers, WillPerson } from './answers.ts';
import { birthDateFromSaId } from './saId.ts';
import { WILL_LAW } from './willLaw.ts';

/** Whole years between two YYYY-MM-DD dates. */
export function ageOn(dateOfBirth: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return today.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

/** A person's date of birth: as given, or read from a South African identity number. */
export function birthDateOf(person: WillPerson, today: string): string | null {
  if (person.dateOfBirth) return person.dateOfBirth;
  if (person.idType === 'sa_id' && person.idNumber) {
    return birthDateFromSaId(person.idNumber, today);
  }
  return null;
}

export interface WillFacts {
  today: string;
  testatorAge: number;
  byId: ReadonlyMap<string, WillPerson>;
  /** Age in whole years, for each natural person whose date of birth is known. */
  ages: ReadonlyMap<string, number>;
  /** The testator's own children who are under 18. */
  minorChildIds: readonly string[];
  /** Everyone who receives something: a bequest, the use of an asset, or a share of the residue. */
  beneficiaryIds: ReadonlySet<string>;
  /** Beneficiaries, and everyone named to inherit in a beneficiary's place. */
  possibleBeneficiaryIds: ReadonlySet<string>;
  /** People under 18 today who inherit, or are named to inherit in someone's place. */
  minorBeneficiaryIds: readonly string[];
  /** Descendants not named in the will can inherit in an heir's place. */
  descendantsMayInherit: boolean;
}

export function deriveFacts(answers: WillAnswers, today: string): WillFacts {
  const byId = new Map(answers.people.map((person) => [person.id, person]));

  const ages = new Map<string, number>();
  for (const person of answers.people) {
    if (person.kind !== 'person') continue;
    const born = birthDateOf(person, today);
    if (born) ages.set(person.id, ageOn(born, today));
  }
  const isMinor = (personId: string) => (ages.get(personId) ?? Infinity) < WILL_LAW.majorityAge;

  const beneficiaryIds = new Set<string>();
  for (const bequest of answers.bequests) {
    for (const personId of bequest.beneficiaryPersonIds) beneficiaryIds.add(personId);
    for (const personId of bequest.bareOwnerPersonIds) beneficiaryIds.add(personId);
  }
  for (const heir of answers.residue.heirs) beneficiaryIds.add(heir.personId);

  const possibleBeneficiaryIds = new Set(beneficiaryIds);
  for (const bequest of answers.bequests) {
    if (bequest.substitutePersonId) possibleBeneficiaryIds.add(bequest.substitutePersonId);
  }
  for (const substitute of answers.residue.substitutes) {
    possibleBeneficiaryIds.add(substitute.personId);
  }
  for (const personId of answers.residue.fallbackPersonIds) possibleBeneficiaryIds.add(personId);

  return {
    today,
    testatorAge: ageOn(answers.testator.dateOfBirth, today),
    byId,
    ages,
    minorChildIds: answers.people
      .filter((person) => person.relationship === 'child' && isMinor(person.id))
      .map((person) => person.id),
    beneficiaryIds,
    possibleBeneficiaryIds,
    minorBeneficiaryIds: [...possibleBeneficiaryIds].filter(isMinor),
    descendantsMayInherit:
      answers.residue.ifHeirPredeceases === 'descendants' ||
      answers.bequests.some((bequest) => bequest.ifBeneficiaryPredeceases === 'descendants'),
  };
}
