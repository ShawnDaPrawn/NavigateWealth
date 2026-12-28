/**
 * The adviser's copy of a client's profile as it goes to the server.
 *
 * Split out of `useClientProfile.ts`: plain functions, no React.
 */
import type { ProfileData } from '../../types';
import { createProfileSnapshot } from './profileSnapshot';
import {
  COMPLIANCE_DECLARATIONS_PROFILE_KEY,
  COMPLIANCE_REVIEW_PROFILE_KEY,
} from '../../../../../../shared/compliance';

const COMPLIANCE_PROFILE_KEYS = [
  COMPLIANCE_DECLARATIONS_PROFILE_KEY,
  COMPLIANCE_REVIEW_PROFILE_KEY,
] as const;

/**
 * `profile` as the server is sent it: no legacy nested `personalInformation`,
 * and the compliance record as stored now (`storedNow`), which the Compliance
 * tab owns.
 */
export function alignWithStored(
  profile: ProfileData,
  storedNow: Record<string, unknown>,
  baseline?: ProfileData,
): ProfileData {
  const { personalInformation: _legacyNestedRemoved, ...rest } = profile as ProfileData & {
    personalInformation?: unknown;
  };
  const record = rest as unknown as Record<string, unknown>;
  if (baseline) {
    // A client may have updated the same profile while the adviser was editing.
    // Take newer values for untouched fields. An upload is one edit even when
    // the replacement has the same filename or both uploaded flags are true.
    const proof = ['proofOfResidencePath', 'proofOfResidenceFileName', 'proofOfResidenceUploaded'];
    const edited = (key: string) =>
      createProfileSnapshot(record[key]) !==
      createProfileSnapshot(baseline[key as keyof ProfileData]);
    const proofChanged = proof.some(edited);
    for (const key of Object.keys(storedNow)) {
      if (!Object.hasOwn(record, key)) continue;
      if (proof.includes(key) ? !proofChanged : !edited(key)) record[key] = storedNow[key];
    }
  }
  for (const key of COMPLIANCE_PROFILE_KEYS) {
    if (key in storedNow) record[key] = storedNow[key];
    else delete record[key];
  }
  return record as unknown as ProfileData;
}

/** A profile's snapshot without the parts a save replaces from the server. */
export function comparableSnapshot(profile: ProfileData): string {
  return createProfileSnapshot(alignWithStored(profile, {}));
}
