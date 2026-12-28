import {
  PROVINCE_OPTIONS,
  RELATIONSHIP_OPTIONS,
  answerLabel,
  isMarried,
  sameAnswer,
} from '@/shared/client-profile';
import type { Beneficiary, PersonalDetails } from './WillDraftingTypes';
import { willMaritalStatus } from './willMaritalStatus';

type Stored = Record<string, unknown>;

interface FamilyMember {
  fullName?: string;
  idPassportNumber?: string;
  relationship?: string;
}

/** Which key of the Universal Key Manager holds which answer (`keyManagerConstants.ts`). */
const KEY_OF: Record<string, string> = {
  title: 'profile_title',
  firstName: 'profile_first_name',
  middleName: 'profile_middle_name',
  lastName: 'profile_last_name',
  dateOfBirth: 'profile_date_of_birth',
  idNumber: 'profile_id_number',
  maritalStatus: 'profile_marital_status',
  maritalRegime: 'profile_marital_regime',
};

/**
 * What a will draft starts with, from the client's record. An answer on the
 * profile itself is the latest one. The `personalInformation` block keeps what
 * was said at sign-up, such as "single" for somebody who has married since, and
 * the client's keys fill what neither has.
 */
export function willPrefill(
  profile: Stored | null | undefined,
  clientKeys: Stored | null | undefined,
  clientName = '',
): { personalDetails: PersonalDetails; beneficiaries: Beneficiary[] } {
  const nested = (profile?.personalInformation ?? {}) as Stored;
  const field = (name: string): string | undefined => {
    const value = profile?.[name] ?? nested[name] ?? clientKeys?.[KEY_OF[name]];
    return value == null ? undefined : String(value);
  };
  const joined = (values: unknown[], by: string) => values.filter(Boolean).join(by);

  const family = (profile?.familyMembers ?? nested.familyMembers ?? []) as FamilyMember[];
  const spouse = isMarried(field('maritalStatus'))
    ? family.find((person) => sameAnswer(person.relationship, 'spouse'))
    : undefined;

  return {
    personalDetails: {
      fullName:
        joined(['title', 'firstName', 'middleName', 'lastName'].map(field), ' ') || clientName,
      idNumber: field('idNumber') || field('idPassportNumber') || '',
      dateOfBirth: field('dateOfBirth') || '',
      maritalStatus: willMaritalStatus(field('maritalStatus'), field('maritalRegime')),
      spouseName: field('spouseName') || spouse?.fullName || '',
      spouseIdNumber: field('spouseIdNumber') || spouse?.idPassportNumber || '',
      physicalAddress: joined(
        [
          field('residentialAddressLine1'),
          field('residentialAddressLine2'),
          field('residentialSuburb'),
          field('residentialCity'),
          answerLabel(PROVINCE_OPTIONS, field('residentialProvince')),
          field('residentialPostalCode'),
          field('residentialCountry'),
        ],
        ', ',
      ),
    },
    // The family is offered as beneficiaries, without a share.
    beneficiaries: family.map((person) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: person.fullName || '',
      idNumber: person.idPassportNumber || '',
      relationship: answerLabel(RELATIONSHIP_OPTIONS, person.relationship),
      percentage: 0,
    })),
  };
}
