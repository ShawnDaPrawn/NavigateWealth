/**
 * A questionnaire started from what the client's profile already says, so
 * nobody types their own name and address a second time.
 *
 * Only what the profile states is carried over, and only where it means the
 * same thing in a will. A question the profile cannot answer stays
 * unanswered: where the person's permanent home is, how they were married, a
 * relationship the profile calls "other". Nothing here is drafted from until
 * the person has been through each step and seen it.
 *
 * Pure. Every field of the profile is read as possibly missing, because a
 * profile saved years ago does not have the fields added since.
 */
import { WillTestatorSchema } from '../../shared/wills/answers';
import {
  emptyPerson,
  emptyWorking,
  type WillWorking,
  type WorkingPerson,
} from '../../shared/wills/questionnaire/working';
import { readSaId } from '../../shared/wills/saId';

/** The parts of the client profile a will can use. */
export interface ProfileForWill {
  firstName?: unknown;
  middleName?: unknown;
  lastName?: unknown;
  dateOfBirth?: unknown;
  idNumber?: unknown;
  passportNumber?: unknown;
  maritalStatus?: unknown;
  maritalRegime?: unknown;
  residentialAddressLine1?: unknown;
  residentialAddressLine2?: unknown;
  residentialSuburb?: unknown;
  residentialCity?: unknown;
  residentialProvince?: unknown;
  residentialPostalCode?: unknown;
  residentialCountry?: unknown;
  familyMembers?: unknown;
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const date = (value: unknown): string =>
  WillTestatorSchema.shape.dateOfBirth.safeParse(text(value)).success ? text(value) : '';

const MARITAL_STATUS: Record<string, WillWorking['marital']['status']> = {
  single: 'single',
  married: 'married',
  divorced: 'divorced',
  widowed: 'widowed',
  'life-partner': 'life_partner',
};

/** The profile's "customary marriage" is a kind of marriage, not a property arrangement. */
const MARITAL_REGIME: Record<string, WillWorking['marital']['regime']> = {
  'community-of-property': 'in_community',
  antenuptial: 'no_accrual',
  'antenuptial-with-accrual': 'accrual',
};

const RELATIONSHIP: Record<string, WorkingPerson['relationship']> = {
  child: 'child',
  parent: 'parent',
  sibling: 'sibling',
};

function familyMember(
  stored: unknown,
  id: string,
  partner: 'spouse' | 'life_partner' | '',
): WorkingPerson | null {
  if (!stored || typeof stored !== 'object') return null;
  const member = stored as Record<string, unknown>;
  const fullName = text(member.fullName);
  if (fullName.length < 2) return null;

  const relationship = text(member.relationship);
  const idNumber = text(member.idPassportNumber);
  return {
    ...emptyPerson(id),
    fullName: fullName.slice(0, 120),
    // A "spouse" on the profile of someone with a life partner is that partner.
    relationship: relationship === 'spouse' ? partner : (RELATIONSHIP[relationship] ?? ''),
    idType: idNumber && !readSaId(idNumber).valid ? 'passport' : 'sa_id',
    idNumber: idNumber.slice(0, 30),
    dateOfBirth: date(member.dateOfBirth),
  };
}

export function prefillFromProfile(profile: ProfileForWill | null | undefined): WillWorking {
  const working = emptyWorking();
  if (!profile) return working;

  const idNumber = text(profile.idNumber);
  const passportNumber = text(profile.passportNumber);
  const address = [
    profile.residentialAddressLine1,
    profile.residentialAddressLine2,
    profile.residentialSuburb,
    profile.residentialCity,
    profile.residentialProvince,
    profile.residentialPostalCode,
    profile.residentialCountry,
  ]
    .map(text)
    .filter(Boolean)
    .join(', ');

  working.testator = {
    ...working.testator,
    fullName: [profile.firstName, profile.middleName, profile.lastName]
      .map(text)
      .filter(Boolean)
      .join(' ')
      .slice(0, 120),
    idType: !idNumber && passportNumber ? 'passport' : 'sa_id',
    idNumber: (idNumber || passportNumber).slice(0, 30),
    dateOfBirth: date(profile.dateOfBirth),
    address: address.slice(0, 300),
  };

  const status = MARITAL_STATUS[text(profile.maritalStatus)] ?? '';
  const married = status === 'married';
  const partner = married ? 'spouse' : status === 'life_partner' ? 'life_partner' : '';
  const regime = text(profile.maritalRegime);

  const members = Array.isArray(profile.familyMembers) ? profile.familyMembers.slice(0, 60) : [];
  working.people = members.flatMap((member, index) => {
    const person = familyMember(member, `person-${index + 1}`, partner);
    return person ? [person] : [];
  });

  working.marital = {
    ...working.marital,
    status,
    marriageType: married && regime === 'customary-marriage' ? 'customary' : '',
    regime: married ? (MARITAL_REGIME[regime] ?? '') : '',
    partnerPersonIds: working.people
      .filter((person) => partner && person.relationship === partner)
      .map((person) => person.id)
      .slice(0, 6),
  };

  return working;
}

/** Whether a working copy holds anything a person would mind losing. */
export function hasAnswers(working: WillWorking): boolean {
  return JSON.stringify(working) !== JSON.stringify(emptyWorking());
}
