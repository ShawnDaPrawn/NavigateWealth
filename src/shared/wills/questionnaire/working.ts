/**
 * The questionnaire's own copy of the answers, while a person is still
 * giving them.
 *
 * `WillAnswers` (`../answers.ts`) is a finished set: every field is there and
 * the right shape. A person half way through has not chosen a marital status
 * or typed an identity number yet, so the questionnaire keeps this looser
 * copy, where a choice not made is `''` and a yes-or-no not answered is
 * `null`. `reading.ts` turns it into a finished set once nothing is left
 * unanswered.
 *
 * This is what the server keeps between sittings (`POST /wills/answers`). It
 * is read back with `readWorking`, which trusts nothing about what was kept:
 * a field of the wrong type is read as not answered, so answers saved by an
 * older questionnaire open in a newer one.
 *
 * Pure: no clock, no storage.
 */
import {
  hasPartner,
  BEQUEST_TYPES,
  RELATIONSHIPS,
  WILL_ANSWERS_SCHEMA_VERSION,
  type WillAnswers,
} from '../answers.ts';
import { WILL_LAW } from '../willLaw.ts';

/** A choice that has not been made yet is `''`. */
export type Choice<T extends string> = T | '';
/** A yes-or-no that has not been answered yet is `null`. */
export type YesNo = boolean | null;

export type Relationship = (typeof RELATIONSHIPS)[number];
export type BequestType = (typeof BEQUEST_TYPES)[number];

export const ID_TYPES = ['sa_id', 'passport'] as const;
export const DOMICILES = ['south_africa', 'other'] as const;
export const MARITAL_STATUSES = [
  'single',
  'married',
  'life_partner',
  'divorced',
  'widowed',
] as const;
export const MARRIAGE_TYPES = ['civil', 'civil_union', 'customary', 'religious'] as const;
export const MARITAL_REGIMES = ['in_community', 'accrual', 'no_accrual', 'foreign'] as const;
export const OTHER_PARENT = ['yes', 'no', 'unknown'] as const;
export const BEQUEST_RIGHTS = ['ownership', 'usufruct', 'habitation'] as const;
export const IF_BENEFICIARY_DIES = ['descendants', 'substitute', 'residue'] as const;
export const BOND_CHOICES = ['none', 'heir_takes_over', 'estate_settles'] as const;
export const IF_HEIR_DIES = ['descendants', 'other_heirs', 'named_substitute'] as const;
export const MINORS_METHODS = ['testamentary_trust', 'guardian_holds', 'guardians_fund'] as const;
export const FUNERAL_CHOICES = ['burial', 'cremation', 'no_preference'] as const;

export interface WorkingPerson {
  id: string;
  kind: 'person' | 'organisation';
  fullName: string;
  relationship: Choice<Relationship>;
  idType: (typeof ID_TYPES)[number];
  idNumber: string;
  dateOfBirth: string;
  registrationNumber: string;
  hasDisability: boolean;
}

export interface WorkingBequest {
  id: string;
  type: Choice<BequestType>;
  description: string;
  amount: number | null;
  beneficiaryPersonIds: string[];
  right: (typeof BEQUEST_RIGHTS)[number];
  bareOwnerPersonIds: string[];
  ifBeneficiaryPredeceases: Choice<(typeof IF_BENEFICIARY_DIES)[number]>;
  substitutePersonId: string;
  bond: Choice<(typeof BOND_CHOICES)[number]>;
  jointlyOwned: YesNo;
  farmLand: YesNo;
  buySellAgreement: YesNo;
}

export interface WorkingHeir {
  personId: string;
  sharePercent: number | null;
}

export interface WillWorking {
  schemaVersion: typeof WILL_ANSWERS_SCHEMA_VERSION;
  testator: {
    fullName: string;
    idType: (typeof ID_TYPES)[number];
    idNumber: string;
    dateOfBirth: string;
    address: string;
    domicile: Choice<(typeof DOMICILES)[number]>;
  };
  people: WorkingPerson[];
  marital: {
    status: Choice<(typeof MARITAL_STATUSES)[number]>;
    marriageType: Choice<(typeof MARRIAGE_TYPES)[number]>;
    regime: Choice<(typeof MARITAL_REGIMES)[number]>;
    partnerPersonIds: string[];
    maintenanceOrder: YesNo;
  };
  coExecutor: { wanted: YesNo; personId: string };
  guardians: {
    otherParentAlive: Choice<(typeof OTHER_PARENT)[number]>;
    guardianPersonId: string;
    alternateGuardianPersonId: string;
  };
  /** Whether there is anything particular to leave to someone. */
  hasBequests: YesNo;
  bequests: WorkingBequest[];
  residue: {
    heirs: WorkingHeir[];
    ifHeirPredeceases: Choice<(typeof IF_HEIR_DIES)[number]>;
    substitutes: Array<{ forPersonId: string; personId: string }>;
    fallbackPersonIds: string[];
  };
  minors: {
    method: Choice<(typeof MINORS_METHODS)[number]>;
    vestingAge: number | null;
    trusteePersonIds: string[];
  };
  circumstances: {
    hasForeignAssets: YesNo;
    hasForeignWill: YesNo;
    hasTrustInterests: YesNo;
    wantsToDisinherit: YesNo;
    hasPreviousWill: YesNo;
  };
  protectInheritances: YesNo;
  wishes: {
    funeral: Choice<(typeof FUNERAL_CHOICES)[number]>;
    funeralNote: string;
    organDonor: YesNo;
  };
}

/** A questionnaire nobody has answered yet. */
export function emptyWorking(): WillWorking {
  return {
    schemaVersion: WILL_ANSWERS_SCHEMA_VERSION,
    testator: {
      fullName: '',
      idType: 'sa_id',
      idNumber: '',
      dateOfBirth: '',
      address: '',
      domicile: '',
    },
    people: [],
    marital: {
      status: '',
      marriageType: '',
      regime: '',
      partnerPersonIds: [],
      maintenanceOrder: null,
    },
    coExecutor: { wanted: null, personId: '' },
    guardians: { otherParentAlive: '', guardianPersonId: '', alternateGuardianPersonId: '' },
    hasBequests: null,
    bequests: [],
    residue: { heirs: [], ifHeirPredeceases: '', substitutes: [], fallbackPersonIds: [] },
    minors: { method: '', vestingAge: null, trusteePersonIds: [] },
    circumstances: {
      hasForeignAssets: null,
      hasForeignWill: null,
      hasTrustInterests: null,
      wantsToDisinherit: null,
      hasPreviousWill: null,
    },
    protectInheritances: null,
    wishes: { funeral: '', funeralNote: '', organDonor: null },
  };
}

export function emptyPerson(id: string): WorkingPerson {
  return {
    id,
    kind: 'person',
    fullName: '',
    relationship: '',
    idType: 'sa_id',
    idNumber: '',
    dateOfBirth: '',
    registrationNumber: '',
    hasDisability: false,
  };
}

export function emptyBequest(id: string): WorkingBequest {
  return {
    id,
    type: '',
    description: '',
    amount: null,
    beneficiaryPersonIds: [],
    right: 'ownership',
    bareOwnerPersonIds: [],
    ifBeneficiaryPredeceases: '',
    substitutePersonId: '',
    bond: '',
    jointlyOwned: null,
    farmLand: null,
    buySellAgreement: null,
  };
}

// ── Reading back what was kept ───────────────────────────────────────

const MAX_ID = 40;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const list = (value: unknown, max: number): unknown[] =>
  Array.isArray(value) ? value.slice(0, max) : [];
const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : '';
const yesNo = (value: unknown): YesNo => (typeof value === 'boolean' ? value : null);
const amount = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const oneOf = <T extends string>(value: unknown, choices: readonly T[]): Choice<T> =>
  (choices as readonly unknown[]).includes(value) ? (value as T) : '';
const oneOfOr = <T extends string>(value: unknown, choices: readonly T[], otherwise: T): T =>
  oneOf(value, choices) || otherwise;
const id = (value: unknown): string => text(value, MAX_ID).trim();
const ids = (value: unknown, max: number): string[] => [
  ...new Set(list(value, max).map(id).filter(Boolean)),
];

function readPerson(stored: unknown): WorkingPerson | null {
  const from = record(stored);
  const personId = id(from.id);
  if (!personId) return null;
  return {
    id: personId,
    kind: oneOfOr(from.kind, ['person', 'organisation'] as const, 'person'),
    fullName: text(from.fullName, 120),
    relationship: oneOf(from.relationship, RELATIONSHIPS),
    idType: oneOfOr(from.idType, ID_TYPES, 'sa_id'),
    idNumber: text(from.idNumber, 30),
    dateOfBirth: text(from.dateOfBirth, 10),
    registrationNumber: text(from.registrationNumber, 40),
    hasDisability: from.hasDisability === true,
  };
}

function readBequest(stored: unknown): WorkingBequest | null {
  const from = record(stored);
  const bequestId = id(from.id);
  if (!bequestId) return null;
  return {
    id: bequestId,
    type: oneOf(from.type, BEQUEST_TYPES),
    description: text(from.description, 300),
    amount: amount(from.amount),
    beneficiaryPersonIds: ids(from.beneficiaryPersonIds, 10),
    right: oneOfOr(from.right, BEQUEST_RIGHTS, 'ownership'),
    bareOwnerPersonIds: ids(from.bareOwnerPersonIds, 10),
    ifBeneficiaryPredeceases: oneOf(from.ifBeneficiaryPredeceases, IF_BENEFICIARY_DIES),
    substitutePersonId: id(from.substitutePersonId),
    bond: oneOf(from.bond, BOND_CHOICES),
    jointlyOwned: yesNo(from.jointlyOwned),
    farmLand: yesNo(from.farmLand),
    buySellAgreement: yesNo(from.buySellAgreement),
  };
}

/** Rows with an id, the first of each id only. */
function unique<T extends { id: string }>(rows: Array<T | null>): T[] {
  const seen = new Set<string>();
  return rows.filter((row): row is T => {
    if (!row || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

/**
 * What was kept, as a working copy. Anything missing, or of the wrong type,
 * is read as not answered; nothing is thrown.
 */
export function readWorking(stored: unknown): WillWorking {
  const from = record(stored);
  const testator = record(from.testator);
  const marital = record(from.marital);
  const coExecutor = record(from.coExecutor);
  const guardians = record(from.guardians);
  const residue = record(from.residue);
  const minors = record(from.minors);
  const circumstances = record(from.circumstances);
  const wishes = record(from.wishes);
  const status = oneOf(marital.status, MARITAL_STATUSES);
  const guardianPersonId = id(guardians.guardianPersonId);
  const vestingAge = amount(minors.vestingAge);

  return {
    schemaVersion: WILL_ANSWERS_SCHEMA_VERSION,
    testator: {
      fullName: text(testator.fullName, 120),
      idType: oneOfOr(testator.idType, ID_TYPES, 'sa_id'),
      idNumber: text(testator.idNumber, 30),
      dateOfBirth: text(testator.dateOfBirth, 10),
      address: text(testator.address, 300),
      domicile: oneOf(testator.domicile, DOMICILES),
    },
    people: unique(list(from.people, 60).map(readPerson)),
    marital: {
      status,
      marriageType: oneOf(marital.marriageType, MARRIAGE_TYPES),
      regime: oneOf(marital.regime, MARITAL_REGIMES),
      partnerPersonIds: hasPartner(status) ? ids(marital.partnerPersonIds, 6) : [],
      maintenanceOrder: yesNo(marital.maintenanceOrder),
    },
    coExecutor: { wanted: yesNo(coExecutor.wanted), personId: id(coExecutor.personId) },
    guardians: {
      otherParentAlive: oneOf(guardians.otherParentAlive, OTHER_PARENT),
      guardianPersonId,
      alternateGuardianPersonId: guardianPersonId ? id(guardians.alternateGuardianPersonId) : '',
    },
    hasBequests: yesNo(from.hasBequests),
    bequests: unique(list(from.bequests, 40).map(readBequest)),
    residue: {
      heirs: list(residue.heirs, 20)
        .map((heir) => {
          const row = record(heir);
          return { personId: id(row.personId), sharePercent: amount(row.sharePercent) };
        })
        .filter((heir) => heir.personId),
      ifHeirPredeceases: oneOf(residue.ifHeirPredeceases, IF_HEIR_DIES),
      substitutes: list(residue.substitutes, 20)
        .map((substitute) => {
          const row = record(substitute);
          return { forPersonId: id(row.forPersonId), personId: id(row.personId) };
        })
        .filter((substitute) => substitute.forPersonId),
      fallbackPersonIds: ids(residue.fallbackPersonIds, 10),
    },
    minors: {
      method: oneOf(minors.method, MINORS_METHODS),
      vestingAge:
        vestingAge !== null && (WILL_LAW.vestingAges as readonly number[]).includes(vestingAge)
          ? vestingAge
          : null,
      trusteePersonIds: ids(minors.trusteePersonIds, 3),
    },
    circumstances: {
      hasForeignAssets: yesNo(circumstances.hasForeignAssets),
      hasForeignWill: yesNo(circumstances.hasForeignWill),
      hasTrustInterests: yesNo(circumstances.hasTrustInterests),
      wantsToDisinherit: yesNo(circumstances.wantsToDisinherit),
      hasPreviousWill: yesNo(circumstances.hasPreviousWill),
    },
    protectInheritances: yesNo(from.protectInheritances),
    wishes: {
      funeral: oneOf(wishes.funeral, FUNERAL_CHOICES),
      funeralNote: text(wishes.funeralNote, 500),
      organDonor: yesNo(wishes.organDonor),
    },
  };
}

/**
 * A finished set of answers, as a working copy: where a person starts when
 * they come back to change a will they have already made.
 */
export function workingFromAnswers(answers: WillAnswers): WillWorking {
  const empty = emptyWorking();
  return {
    schemaVersion: WILL_ANSWERS_SCHEMA_VERSION,
    testator: { ...answers.testator },
    people: answers.people.map((person) => ({
      ...emptyPerson(person.id),
      kind: person.kind,
      fullName: person.fullName,
      relationship: person.relationship,
      idType: person.idType ?? 'sa_id',
      idNumber: person.idNumber ?? '',
      dateOfBirth: person.dateOfBirth ?? '',
      registrationNumber: person.registrationNumber ?? '',
      hasDisability: person.hasDisability === true,
    })),
    marital: {
      status: answers.marital.status,
      marriageType: answers.marital.marriageType ?? '',
      regime: answers.marital.regime ?? '',
      partnerPersonIds: [...answers.marital.partnerPersonIds],
      maintenanceOrder: answers.marital.maintenanceOrder,
    },
    coExecutor: {
      wanted: Boolean(answers.coExecutorPersonId),
      personId: answers.coExecutorPersonId ?? '',
    },
    guardians: answers.guardians
      ? {
          otherParentAlive: answers.guardians.otherParentAlive,
          guardianPersonId: answers.guardians.guardianPersonId ?? '',
          alternateGuardianPersonId: answers.guardians.alternateGuardianPersonId ?? '',
        }
      : empty.guardians,
    hasBequests: answers.bequests.length > 0,
    bequests: answers.bequests.map((bequest) => ({
      ...emptyBequest(bequest.id),
      type: bequest.type,
      description: bequest.description,
      amount: bequest.amount ?? null,
      beneficiaryPersonIds: [...bequest.beneficiaryPersonIds],
      right: bequest.right,
      bareOwnerPersonIds: [...bequest.bareOwnerPersonIds],
      ifBeneficiaryPredeceases: bequest.ifBeneficiaryPredeceases,
      substitutePersonId: bequest.substitutePersonId ?? '',
      bond: bequest.property?.bond ?? '',
      jointlyOwned: bequest.property?.jointlyOwned ?? null,
      farmLand: bequest.property?.farmLand ?? null,
      buySellAgreement: bequest.buySellAgreement ?? null,
    })),
    residue: {
      heirs: answers.residue.heirs.map((heir) => ({ ...heir })),
      ifHeirPredeceases: answers.residue.ifHeirPredeceases,
      substitutes: answers.residue.substitutes.map((substitute) => ({ ...substitute })),
      fallbackPersonIds: [...answers.residue.fallbackPersonIds],
    },
    minors: answers.minors
      ? {
          method: answers.minors.method,
          vestingAge: answers.minors.vestingAge,
          trusteePersonIds: [...answers.minors.trusteePersonIds],
        }
      : empty.minors,
    circumstances: { ...answers.circumstances },
    protectInheritances: answers.protectInheritances,
    wishes: answers.wishes
      ? {
          funeral: answers.wishes.funeral,
          funeralNote: answers.wishes.funeralNote ?? '',
          organDonor: answers.wishes.organDonor ?? null,
        }
      : empty.wishes,
  };
}

// ── Changing it ──────────────────────────────────────────────────────

/** An id no row in `taken` has: `person-1`, `person-2`, and so on. */
export function nextId(prefix: string, taken: ReadonlyArray<{ id: string }>): string {
  const used = new Set(taken.map((row) => row.id));
  let number = taken.length + 1;
  while (used.has(`${prefix}-${number}`)) number += 1;
  return `${prefix}-${number}`;
}

/**
 * The working copy without one person, and without any mention of them: a
 * will must never name someone who was taken off the list.
 */
export function withoutPerson(working: WillWorking, personId: string): WillWorking {
  const not = (other: string) => other !== personId;
  const cleared = (other: string) => (other === personId ? '' : other);
  const guardianPersonId = cleared(working.guardians.guardianPersonId);
  const heirs = working.residue.heirs.filter((heir) => heir.personId !== personId);
  return {
    ...working,
    people: working.people.filter((person) => person.id !== personId),
    marital: {
      ...working.marital,
      partnerPersonIds: working.marital.partnerPersonIds.filter(not),
    },
    coExecutor: { ...working.coExecutor, personId: cleared(working.coExecutor.personId) },
    guardians: {
      ...working.guardians,
      guardianPersonId,
      alternateGuardianPersonId: guardianPersonId
        ? cleared(working.guardians.alternateGuardianPersonId)
        : '',
    },
    bequests: working.bequests.map((bequest) => ({
      ...bequest,
      beneficiaryPersonIds: bequest.beneficiaryPersonIds.filter(not),
      bareOwnerPersonIds: bequest.bareOwnerPersonIds.filter(not),
      substitutePersonId: cleared(bequest.substitutePersonId),
    })),
    residue: {
      ...working.residue,
      // One heir left takes everything, as when the heirs are chosen; several
      // keep their shares for the person to settle.
      heirs:
        heirs.length === 1 && heirs.length < working.residue.heirs.length
          ? [{ ...heirs[0], sharePercent: 100 }]
          : heirs,
      substitutes: working.residue.substitutes.filter(
        (substitute) => substitute.forPersonId !== personId && substitute.personId !== personId,
      ),
      fallbackPersonIds: working.residue.fallbackPersonIds.filter(not),
    },
    minors: {
      ...working.minors,
      trusteePersonIds: working.minors.trusteePersonIds.filter(not),
    },
  };
}

/** Everywhere the will mentions a person, in the questionnaire's own words. */
export function mentionsOf(working: WillWorking, personId: string): string[] {
  const mentions: string[] = [];
  if (working.marital.partnerPersonIds.includes(personId)) mentions.push('your spouse or partner');
  if (working.coExecutor.personId === personId) mentions.push('your co-executor');
  if (working.guardians.guardianPersonId === personId) mentions.push('guardian of your children');
  if (working.guardians.alternateGuardianPersonId === personId) {
    mentions.push('alternate guardian of your children');
  }
  const inGift = working.bequests.some(
    (bequest) =>
      bequest.beneficiaryPersonIds.includes(personId) ||
      bequest.bareOwnerPersonIds.includes(personId) ||
      bequest.substitutePersonId === personId,
  );
  if (inGift) mentions.push('named in a gift');
  const inResidue =
    working.residue.heirs.some((heir) => heir.personId === personId) ||
    working.residue.substitutes.some(
      (substitute) => substitute.forPersonId === personId || substitute.personId === personId,
    ) ||
    working.residue.fallbackPersonIds.includes(personId);
  if (inResidue) mentions.push('an heir to the rest of your estate');
  if (working.minors.trusteePersonIds.includes(personId)) mentions.push('a trustee');
  return mentions;
}
