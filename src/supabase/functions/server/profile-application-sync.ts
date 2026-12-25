/**
 * Profile ↔ Application Data Sync Service
 *
 * Bidirectional synchronisation between:
 *   - `user_profile:{userId}:personal_info`  (the client profile)
 *   - `application:{id}.application_data`     (the onboarding application)
 *
 * Sync only applies while the application is in a pre-approval status
 * (`submitted` or `under_review`).  Once approved or declined the
 * application becomes a frozen audit record and is never mutated.
 *
 * Guidelines §5.4 — Multi-entry consistency is non-negotiable.
 */

import * as kv from './kv_store.tsx';
import { latestClientApplication } from './repositories/client-applications.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('profile-app-sync');

// ---------------------------------------------------------------------------
// Statuses for which sync is active — once outside this set the application
// is frozen and must not be modified.
// ---------------------------------------------------------------------------
const SYNCABLE_STATUSES = new Set(['submitted', 'under_review']);

// ---------------------------------------------------------------------------
// Field Map
//
// Maps profile field paths to their corresponding application_data keys.
// The profile is a flat-ish object (some nested under personalInformation
// in the skeleton, but the full profile built by buildClientProfileFromApplication
// uses top-level keys).  The application_data is always flat.
//
// Direction labels:
//   profile key  →  application_data key
//   application_data key  →  profile key
//
// Only simple 1:1 scalar fields are mapped.  Complex structures (employers,
// identityDocuments, familyMembers) are NOT sync'd because they require
// non-trivial transformation that would risk data corruption.
// ---------------------------------------------------------------------------

interface FieldMapping {
  /** Key in the profile object */
  profileKey: string;
  /** Key in application_data */
  appKey: string;
}

export const FIELD_MAP: FieldMapping[] = [
  // Personal
  { profileKey: 'title', appKey: 'title' },
  { profileKey: 'firstName', appKey: 'firstName' },
  { profileKey: 'middleName', appKey: 'middleName' },
  { profileKey: 'preferredName', appKey: 'preferredName' },
  { profileKey: 'lastName', appKey: 'lastName' },
  { profileKey: 'dateOfBirth', appKey: 'dateOfBirth' },
  { profileKey: 'gender', appKey: 'gender' },
  { profileKey: 'nationality', appKey: 'nationality' },
  { profileKey: 'taxNumber', appKey: 'taxNumber' },
  { profileKey: 'maritalStatus', appKey: 'maritalStatus' },
  { profileKey: 'maritalRegime', appKey: 'maritalRegime' },

  // Contact
  { profileKey: 'email', appKey: 'emailAddress' },
  { profileKey: 'secondaryEmail', appKey: 'alternativeEmail' },
  { profileKey: 'phoneNumber', appKey: 'cellphoneNumber' },
  { profileKey: 'alternativePhone', appKey: 'alternativeCellphone' },
  { profileKey: 'preferredContactMethod', appKey: 'preferredContactMethod' },

  // Address
  { profileKey: 'residentialAddressLine1', appKey: 'residentialAddressLine1' },
  { profileKey: 'residentialAddressLine2', appKey: 'residentialAddressLine2' },
  { profileKey: 'residentialSuburb', appKey: 'residentialSuburb' },
  { profileKey: 'residentialCity', appKey: 'residentialCity' },
  { profileKey: 'residentialProvince', appKey: 'residentialProvince' },
  { profileKey: 'residentialPostalCode', appKey: 'residentialPostalCode' },
  { profileKey: 'residentialCountry', appKey: 'residentialCountry' },

  // Employment (scalar fields only — employers array is NOT sync'd)
  { profileKey: 'employmentStatus', appKey: 'employmentStatus' },
  { profileKey: 'selfEmployedCompanyName', appKey: 'selfEmployedCompanyName' },
  { profileKey: 'selfEmployedIndustry', appKey: 'selfEmployedIndustry' },
  { profileKey: 'selfEmployedDescription', appKey: 'selfEmployedDescription' },
];

const SKELETON_FIELDS: Record<string, string> = {
  title: 'title',
  firstName: 'firstName',
  middleName: 'middleName',
  lastName: 'lastName',
  dateOfBirth: 'dateOfBirth',
  gender: 'gender',
  nationality: 'nationality',
  taxNumber: 'taxNumber',
  maritalStatus: 'maritalStatus',
  maritalRegime: 'maritalRegime',
  email: 'email',
  cellphone: 'phoneNumber',
};

// The portal can send a follow-up name-only patch. Preserve the rest of the
// nested record and keep older readers in sync with flat profile edits.
export function mergeProfileChanges(
  stored: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const updated = { ...stored, ...patch };
  const prior = stored.personalInformation;
  const incoming = patch.personalInformation;
  if (!prior && !incoming) return updated;

  const nested: Record<string, unknown> = {
    ...(typeof prior === 'object' && !Array.isArray(prior) ? prior : {}),
    ...(typeof incoming === 'object' && !Array.isArray(incoming) ? incoming : {}),
  };
  for (const [field, flat] of Object.entries(SKELETON_FIELDS)) {
    if (patch[flat] !== undefined) nested[field] = patch[flat];
  }
  if ('surname' in nested && patch.lastName !== undefined) nested.surname = patch.lastName;
  return { ...updated, personalInformation: nested };
}

// Pre-built lookup maps for O(1) access
const PROFILE_TO_APP = new Map(FIELD_MAP.map((m) => [m.profileKey, m.appKey]));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Find the application for a given userId that is still in a syncable status.
 * Returns null if no syncable application exists.
 */
async function findSyncableApplication(
  userId: string,
): Promise<{ key: string; application: Record<string, unknown> } | null> {
  // The profile stores applicationId when created by admin onboarding
  const profile = await kv.get(`user_profile:${userId}:personal_info`);
  const linkedId = (profile as Record<string, unknown>)?.applicationId;
  const id = linkedId || (await latestClientApplication(userId))?.id;
  if (typeof id !== 'string' || !id) return null;

  // Verify ownership at the key we will write, even for a stale profile link
  // or a copied record whose embedded ID refers to another client.
  const key = `application:${id}`;
  const application = (await kv.get(key)) as Record<string, unknown> | null;
  if (
    application?.user_id !== userId ||
    application.deprecated === true ||
    !SYNCABLE_STATUSES.has(application.status as string)
  )
    return null;
  return { key, application };
}

/**
 * Extract the userId from a profile KV key.
 * Expected format: `user_profile:{userId}:personal_info`
 */
export function extractUserIdFromProfileKey(key: string): string | null {
  const match = key.match(/^user_profile:([^:]+):personal_info$/);
  return match ? match[1] : null;
}

// ---------------------------------------------------------------------------
// Sync: Profile → Application
// ---------------------------------------------------------------------------

/**
 * After a profile save, push changed fields into the linked application_data.
 *
 * @param userId       The client's user ID
 * @param profileData  The full saved profile object
 * @param adminUserId  (optional) Admin who triggered the save — for audit trail
 */
export async function syncProfileToApplication(
  userId: string,
  profileData: Record<string, unknown>,
  adminUserId?: string,
): Promise<{ synced: boolean; fieldsUpdated: string[] }> {
  try {
    const found = await findSyncableApplication(userId);
    if (!found) {
      return { synced: false, fieldsUpdated: [] };
    }

    const { key: appKvKey, application } = found;
    const appData = (application.application_data || {}) as Record<string, unknown>;

    // Determine which mapped fields differ
    const updates: Record<string, unknown> = {};
    const changedFields: string[] = [];

    for (const { profileKey, appKey } of FIELD_MAP) {
      const profileVal = profileData[profileKey];
      // Skip undefined — the profile may not contain every mapped field
      if (profileVal === undefined) continue;

      const appVal = appData[appKey];
      if (JSON.stringify(profileVal) !== JSON.stringify(appVal)) {
        updates[appKey] = profileVal;
        changedFields.push(appKey);
      }
    }

    // Also check the nested personalInformation object (skeleton profiles use this)
    const personalInfo = profileData.personalInformation as Record<string, unknown> | undefined;
    if (personalInfo) {
      // Map skeleton personalInformation fields to their profile-level equivalents
      for (const [skeletonKey, profileEquiv] of Object.entries(SKELETON_FIELDS)) {
        const val = personalInfo[skeletonKey];
        if (val === undefined) continue;

        const appKey = PROFILE_TO_APP.get(profileEquiv);
        if (!appKey) continue;

        // Don't overwrite if we already have a value from the top-level profile
        if (profileData[profileEquiv] !== undefined) continue;

        const appVal = appData[appKey];
        if (JSON.stringify(val) !== JSON.stringify(appVal)) {
          updates[appKey] = val;
          changedFields.push(appKey);
        }
      }
    }

    if (changedFields.length === 0) {
      return { synced: false, fieldsUpdated: [] };
    }

    // Merge and save
    const mergedAppData = { ...appData, ...updates };
    const updatedApplication = {
      ...application,
      application_data: mergedAppData,
      updated_at: new Date().toISOString(),
      amendments: [
        ...((application.amendments as unknown[]) || []),
        {
          amended_by: adminUserId || 'profile-sync',
          amended_at: new Date().toISOString(),
          fields_changed: changedFields,
          notes: 'Auto-synced from profile update',
          source: 'profile_to_app_sync',
        },
      ],
    };

    await kv.set(appKvKey, updatedApplication);
    log.info('Profile → Application sync complete', {
      userId,
      fieldsUpdated: changedFields.length,
      fields: changedFields,
    });

    return { synced: true, fieldsUpdated: changedFields };
  } catch (err) {
    // Non-blocking: sync failure must not break the profile save
    log.error('Profile → Application sync failed (non-blocking)', err);
    return { synced: false, fieldsUpdated: [] };
  }
}

// ---------------------------------------------------------------------------
// Sync: Application → Profile
// ---------------------------------------------------------------------------

/**
 * After an application_data amendment, push changed fields into the profile.
 *
 * @param applicationId  The application ID
 * @param updatedAppData The updated application_data object
 * @param adminUserId    Admin who triggered the amendment
 */
export async function syncApplicationToProfile(
  applicationId: string,
  updatedAppData: Record<string, unknown>,
  _adminUserId?: string,
): Promise<{ synced: boolean; fieldsUpdated: string[] }> {
  try {
    const application = (await kv.get(`application:${applicationId}`)) as Record<
      string,
      unknown
    > | null;
    if (!application) {
      return { synced: false, fieldsUpdated: [] };
    }

    // Only sync for syncable statuses
    if (application.deprecated === true || !SYNCABLE_STATUSES.has(application.status as string)) {
      return { synced: false, fieldsUpdated: [] };
    }

    const userId = application.user_id as string;
    if (!userId) {
      return { synced: false, fieldsUpdated: [] };
    }

    const profileKey = `user_profile:${userId}:personal_info`;
    const profile = ((await kv.get(profileKey)) || {}) as Record<string, unknown>;

    // Determine which mapped fields changed
    const profileUpdates: Record<string, unknown> = {};
    const changedFields: string[] = [];

    for (const { profileKey: pKey, appKey } of FIELD_MAP) {
      const appVal = updatedAppData[appKey];
      if (appVal === undefined) continue;

      const profileVal = profile[pKey];
      if (JSON.stringify(appVal) !== JSON.stringify(profileVal)) {
        profileUpdates[pKey] = appVal;
        changedFields.push(pKey);
      }
    }

    if (changedFields.length === 0) {
      return { synced: false, fieldsUpdated: [] };
    }

    // Merge and save — preserve all existing profile data (policies, FNA, etc.)
    const updatedProfile = {
      ...mergeProfileChanges(profile, profileUpdates),
      updatedAt: new Date().toISOString(),
      _lastSyncedFrom: 'application_amendment',
      _lastSyncedAt: new Date().toISOString(),
    };

    await kv.set(profileKey, updatedProfile);
    log.info('Application → Profile sync complete', {
      applicationId,
      userId,
      fieldsUpdated: changedFields.length,
      fields: changedFields,
    });

    return { synced: true, fieldsUpdated: changedFields };
  } catch (err) {
    // Non-blocking: sync failure must not break the application amendment
    log.error('Application → Profile sync failed (non-blocking)', err);
    return { synced: false, fieldsUpdated: [] };
  }
}

// ---------------------------------------------------------------------------
// Merge: Approval-time profile merge (instead of overwrite)
// ---------------------------------------------------------------------------

type ProfileRecord = Record<string, unknown>;

function populated(value: unknown): boolean {
  return value !== undefined && value !== null && (typeof value !== 'string' || !!value.trim());
}

function normalized(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : '';
}

function records(value: unknown, fallback?: unknown): ProfileRecord[] {
  if (Array.isArray(value) && value.length) return value;
  return Array.isArray(fallback) ? fallback : [];
}

// The application supplies a spouse, never the complete household. Its generated
// UUID is new on every build, so match people using their recorded details.
function mergeFamilyMembers(existing: ProfileRecord[], incoming: ProfileRecord[]): ProfileRecord[] {
  const family = [...existing];
  for (const person of incoming) {
    const index = family.findIndex(
      (member) =>
        normalized(member?.relationship) === normalized(person.relationship) &&
        normalized(member?.fullName) === normalized(person.fullName) &&
        (!member.dateOfBirth || !person.dateOfBirth || member.dateOfBirth === person.dateOfBirth),
    );
    if (index === -1) family.push(person);
    else if (!family[index].dateOfBirth && person.dateOfBirth) {
      family[index] = { ...family[index], dateOfBirth: person.dateOfBirth };
    }
  }
  return family;
}

// The profile editor permits one document of each type. A changed number
// requires an explicit identity edit. Never move verification to a new number
// or discard the existing file, history, expiry or ID on a matching number.
function mergeIdentity(
  existing: ProfileRecord,
  personal: ProfileRecord,
  incoming: ProfileRecord[],
): ProfileRecord {
  const patch: ProfileRecord = {};
  const nested = records(personal.identityDocuments);
  const result = [...records(existing.identityDocuments, nested)];
  for (const document of incoming) {
    const flat = result.find((item) => item?.type === document.type);
    // An unrelated flat ID can coexist with a passport stored only in the
    // older nested profile. Retain the original record, including its history.
    const legacy = nested.find((item) => item?.type === document.type);
    const prior = flat ?? legacy;
    const [number, country] =
      document.type === 'passport'
        ? ['passportNumber', 'passportCountry']
        : ['idNumber', 'idCountry'];
    if (
      [prior?.number, legacy?.number, existing[number], personal[number]].some(
        (value) => populated(value) && normalized(value) !== normalized(document.number),
      )
    ) {
      log.warn(
        'Existing identity retained during approval. Review the differing document separately.',
      );
      continue;
    }
    if (!flat) result.push(prior ?? document);
    if (prior && !populated(prior.number)) continue;
    if (!populated(existing[number])) patch[number] = prior?.number || document.number;
    const issuingCountry = prior?.countryOfIssue || document.countryOfIssue;
    if (!populated(existing[country]) && issuingCountry) patch[country] = issuingCountry;
  }
  if (result.length) patch.identityDocuments = result;
  return patch;
}

/**
 * Staff imports supply the authoritative mapped fields. Self-service and
 * invited clients may have edited their signup profile since submission.
 * Never copy blank template sections, generated defaults or unrelated fields.
 */
export function mergeProfileOnApproval(
  existingProfile: ProfileRecord,
  appProfile: ProfileRecord,
  mode: 'staff-import' | 'fill-missing' = 'staff-import',
): ProfileRecord {
  const fillOnly = mode === 'fill-missing';
  const personal = (existingProfile.personalInformation ?? {}) as ProfileRecord;
  const patch: ProfileRecord = {};
  for (const { profileKey } of FIELD_MAP) {
    const value = appProfile[profileKey];
    if (!populated(value)) continue;
    if (fillOnly) {
      if (populated(existingProfile[profileKey])) continue;
      const nested = personal[profileKey === 'phoneNumber' ? 'cellphone' : profileKey];
      // These two values come from auth-signup even before a client fills out the form.
      const signupDefault =
        (profileKey === 'maritalStatus' && nested === 'single') ||
        (profileKey === 'nationality' && nested === 'South Africa');
      if (populated(nested) && !signupDefault) {
        patch[profileKey] = nested;
        continue;
      }
    }
    patch[profileKey] = value;
  }

  const submittedDocuments = records(appProfile.identityDocuments);
  if (submittedDocuments.length) {
    Object.assign(patch, mergeIdentity(existingProfile, personal, submittedDocuments));
    // Fill the empty signup array for legacy readers. Never replace nonempty
    // nested history with a potentially different set of flat documents.
    if (
      Array.isArray(personal.identityDocuments) &&
      !personal.identityDocuments.length &&
      patch.identityDocuments
    ) {
      patch.personalInformation = { identityDocuments: patch.identityDocuments };
    }
  }

  // Match prefill's legacy fallback without restoring explicitly cleared family lists.
  const family =
    Array.isArray(existingProfile.familyMembers) || Array.isArray(personal.familyMembers)
      ? records(existingProfile.familyMembers, personal.familyMembers)
      : records(existingProfile.dependants, personal.dependants);
  const spouse = records(appProfile.familyMembers);
  const maritalStatus = patch.maritalStatus ?? existingProfile.maritalStatus;
  if (
    spouse.length &&
    (!fillOnly || normalized(maritalStatus) === normalized(appProfile.maritalStatus))
  ) {
    patch.familyMembers = mergeFamilyMembers(family, spouse);
  }

  const employers = records(existingProfile.employers, personal.employers);
  if (records(appProfile.employers).length && (!fillOnly || !employers.length)) {
    patch.employers = appProfile.employers;
  }

  const merged = mergeProfileChanges(existingProfile, patch);
  if (fillOnly) return merged;

  // Update metadata timestamp
  if (merged.metadata && typeof merged.metadata === 'object') {
    merged.metadata = {
      ...(merged.metadata as Record<string, unknown>),
      updatedAt: new Date().toISOString(),
      lastMergedFromApplication: new Date().toISOString(),
    };
  }

  // Carry over _applicationMeta from the app profile
  if (appProfile._applicationMeta) {
    merged._applicationMeta = appProfile._applicationMeta;
  }

  return merged;
}
