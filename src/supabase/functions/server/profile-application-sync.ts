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
import type { AmendmentRecord } from './applications-types.ts';
import { buildClientProfileFromApplication } from './application-utils.ts';
import { addressOnFile } from './client-email-identity.ts';
import { latestClientApplication } from './repositories/client-applications.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type { ApplicationData } from './types.ts';
import { incomeUnderBothNames, withBothIncomes } from '../../../shared/client-profile/income.ts';
import { isAnswer } from '../../../shared/client-profile/unanswered.ts';

const log = createModuleLogger('profile-app-sync');

// ---------------------------------------------------------------------------
// Statuses for which sync is active — once outside this set the application
// is frozen and must not be modified.
// ---------------------------------------------------------------------------
const SYNCABLE_STATUSES = new Set(['submitted', 'under_review']);

/** Whether this client's application still waits for a decision. */
export function stillWaits(
  application: Record<string, unknown> | null | undefined,
  userId: string,
): application is Record<string, unknown> {
  return (
    application?.user_id === userId &&
    application.deprecated !== true &&
    SYNCABLE_STATUSES.has(application.status as string)
  );
}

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
// non-trivial transformation that would risk data corruption. The one entry
// that the application itself gives such a list does follow an amendment of the
// application (`amendedEntries`).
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

/** Every field kept in step. The application has one ID field for either kind of ID. */
function syncedFields(appData: Record<string, unknown>): FieldMapping[] {
  const profileKey = appData.idType === 'passport' ? 'passportNumber' : 'idNumber';
  return [...FIELD_MAP, { profileKey, appKey: 'idNumber' }];
}

/** The address on a file is the one mail goes to: what an application says never replaces it. */
const keepsAddress = (profileKey: string, profile: Record<string, unknown>) =>
  profileKey === 'email' && addressOnFile(profile) !== '';

/** The lists an application adds an entry to. Its entry has an id of its own (`application-utils.ts`). */
const ENTRY_LISTS = ['identityDocuments', 'familyMembers', 'employers'] as const;

type Entry = Record<string, unknown>;
const entriesOf = (list: unknown): Entry[] => (Array.isArray(list) ? list : []);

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

/** What else that block can hold. Read from there, never copied into it. */
const SKELETON_IDENTITY = { idNumber: 'idNumber', passportNumber: 'passportNumber' };

// The portal can send a follow-up name-only patch. Preserve the rest of the
// nested record and keep older readers in sync with flat profile edits.
export function mergeProfileChanges(
  stored: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const updated = withBothIncomes({ ...stored, ...incomeUnderBothNames(patch) });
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

/**
 * The profile with its answers where every screen reads them. A record made at
 * sign-up or by an import keeps the client's first details only under
 * `personalInformation`, the phone number as `cellphone`. Read as stored, those
 * fields looked blank, and an editor that saves its whole form blanked them.
 */
export function flatProfile(profile: Record<string, unknown>): Record<string, unknown> {
  const nested = (profile.personalInformation ?? {}) as Record<string, unknown>;
  const flat = { ...profile };
  for (const [field, key] of Object.entries({ ...SKELETON_FIELDS, ...SKELETON_IDENTITY })) {
    const value = nested[field];
    // Until 2026-12 a sign-up stored "single" for everybody.
    const signUpsOwn = key === 'maritalStatus' && !isAnswer(key, value);
    if (flat[key] === undefined && value != null && value !== '' && !signUpsOwn) flat[key] = value;
  }
  return withBothIncomes(flat);
}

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
  return stillWaits(application, userId) ? { key, application } : null;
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
 * When each synced answer was last changed on the profile, by field. It is saved
 * in one write with the answers, so a copy to the application that failed or was
 * cut off is known of later: the next save makes it, or else the approval does.
 */
export const ANSWERS_CHANGED_AT = '_answersChangedAt';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The `ANSWERS_CHANGED_AT` of a profile that is about to be saved.
 *
 * The profile usually holds less than the application does, and the editor
 * sends its whole form. So a blank or a form default in a field the profile
 * never held is not a change: it must not replace what the client answered.
 *
 * `shown` holds the answers the editor did show although they stand only on the
 * application (`answersToCome`). Whatever differs from those was changed, also
 * when it is blank now. An entry of the application's that was taken off a list
 * is noted by its id.
 */
export function changeTimes(
  saved: Record<string, unknown>,
  previous: Record<string, unknown>,
  shown: Record<string, unknown> = {},
): Record<string, string> {
  const before = flatProfile({ ...previous, ...shown });
  const after = flatProfile(saved);
  const now = String(saved.updatedAt);
  const times = { ...(previous[ANSWERS_CHANGED_AT] as Record<string, string>) };
  for (const key of [...FIELD_MAP.map((field) => field.profileKey), 'idNumber', 'passportNumber']) {
    if (same(after[key], before[key])) continue;
    if (key in shown || isAnswer(key, after[key]) || isAnswer(key, before[key])) times[key] = now;
  }
  for (const list of ENTRY_LISTS) {
    const kept = new Set(entriesOf(after[list]).map((entry) => entry.id));
    for (const { id } of entriesOf(before[list])) {
      if (String(id).startsWith('application-') && !kept.has(id)) times[String(id)] = now;
    }
  }
  return times;
}

/** Whether an answer was changed on the profile after the application was last given it. */
function changedSince(
  profile: Record<string, unknown>,
  application: Record<string, unknown>,
  name: string,
  appKey?: string,
): boolean {
  const changed = (profile[ANSWERS_CHANGED_AT] as Record<string, string> | undefined)?.[name];
  if (!changed) return false;
  const amendments = (application.amendments || []) as Partial<AmendmentRecord>[];
  const answered = [
    application.submitted_at,
    ...amendments
      .filter((made) => appKey && made.fields_changed?.includes(appKey))
      .map((made) => made.amended_at),
  ];
  return !answered.some((at) => Date.parse(String(at)) > Date.parse(changed));
}

/**
 * The answers on the profile that are newer than the application's, by the
 * application's own field names. One it was sent or amended with later stays.
 */
export function answersToCopy(
  profile: Record<string, unknown>,
  application: Record<string, unknown>,
): Record<string, unknown> {
  const appData = (application.application_data || {}) as Record<string, unknown>;
  const answers = flatProfile(profile);
  const updates: Record<string, unknown> = {};
  for (const { profileKey, appKey } of syncedFields(appData)) {
    const value = answers[profileKey];
    if (value === undefined || same(value, appData[appKey])) continue;
    if (changedSince(profile, application, profileKey, appKey)) updates[appKey] = value;
  }
  return updates;
}

/**
 * After a profile save, push the answers it changed into the linked
 * application_data, with those of an earlier save that never got there.
 *
 * @param userId       The client's user ID
 * @param profileData  The full saved profile object, with its `changeTimes`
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
    const updates = answersToCopy(profileData, application);
    const changedFields = Object.keys(updates);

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
          // When the answers were given, not when this copy was made: a change
          // saved in between is newer than the copy, and has to follow it.
          amended_at: profileData.updatedAt || new Date().toISOString(),
          fields_changed: changedFields,
          notes: 'Auto-synced from profile update',
          source: 'profile_to_app_sync',
        },
      ],
    };

    // Only while it still has the status read above: this writes the whole
    // record back, and would undo an approval made in the meantime.
    const status = String(application.status);
    if (!(await kv.setIfFieldEquals(appKvKey, updatedApplication, 'status', status))) {
      return { synced: false, fieldsUpdated: [] };
    }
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
 * The profile's lists on which an entry of the application's has to follow an
 * amendment: a save of the client's file stores the entry with the rest of it.
 *
 * A detail follows while the profile still says what the application said
 * before. One that was changed on the profile stays. An entry that the
 * application no longer gives goes, unless something was added to it.
 */
function amendedEntries(
  profile: Record<string, unknown>,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, Entry[]> {
  const said = buildClientProfileFromApplication(before as unknown as ApplicationData);
  const says = buildClientProfileFromApplication(after as unknown as ApplicationData);
  const lists: Record<string, Entry[]> = {};
  for (const list of ENTRY_LISTS) {
    const held = entriesOf(profile[list]);
    const next = held.flatMap((entry) => {
      const was = entriesOf(said[list]).find(({ id }) => id === entry.id);
      if (!was) return [entry];
      const untouched = (key: string) => same(entry[key], was[key]);
      const is = entriesOf(says[list]).find(({ id }) => id === entry.id);
      if (!is) return Object.keys({ ...was, ...entry }).every(untouched) ? [] : [entry];
      const amended = Object.entries(is).filter(([key]) => untouched(key));
      return [{ ...entry, ...Object.fromEntries(amended) }];
    });
    if (!same(next, held)) lists[list] = next;
  }
  return lists;
}

/**
 * After an application_data amendment, push changed fields into the profile.
 *
 * @param applicationId  The application ID
 * @param updatedAppData The updated application_data object
 * @param earlierAppData What it held before the amendment
 */
export async function syncApplicationToProfile(
  applicationId: string,
  updatedAppData: Record<string, unknown>,
  earlierAppData: Record<string, unknown> = updatedAppData,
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

    for (const { profileKey: pKey, appKey } of syncedFields(updatedAppData)) {
      const appVal = updatedAppData[appKey];
      if (appVal === undefined || keepsAddress(pKey, profile)) continue;

      const profileVal = profile[pKey];
      if (JSON.stringify(appVal) !== JSON.stringify(profileVal)) {
        profileUpdates[pKey] = appVal;
        changedFields.push(pKey);
      }
    }
    const lists = amendedEntries(profile, earlierAppData, updatedAppData);
    Object.assign(profileUpdates, lists);
    changedFields.push(...Object.keys(lists));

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

/**
 * `held`, plus each entry of `added` that is not on the list yet: neither its
 * `field` nor its id. An entry of the application's that was corrected on the
 * profile has the id alone, and must not come back beside the correction.
 */
function addMissing(held: unknown, added: unknown, field: string): unknown[] {
  const list = entriesOf(held);
  const name = (item: Entry) => String(item[field] ?? '').toLowerCase();
  const known = new Set(list.map(name));
  const ids = new Set(list.map((item) => item.id));
  return [
    ...list,
    ...entriesOf(added).filter((item) => !known.has(name(item)) && !ids.has(item.id)),
  ];
}

/** The income a profile gets from an import that gave the amount. */
const INCOME_FIELDS = ['grossIncome', 'grossMonthlyIncome', 'grossAnnualIncome'] as const;

/** The two kinds of ID: the document that shows one, and the field its number is kept in. */
const ID_NUMBER_FIELDS = { 'national-id': 'idNumber', passport: 'passportNumber' };

/**
 * The ID numbers a profile holds, by field: as an answer, or else on the
 * document. A field that was changed to a blank was cleared, and stays so.
 */
function heldIdNumbers(profile: Record<string, unknown>): Record<string, unknown> {
  const changed = (profile[ANSWERS_CHANGED_AT] ?? {}) as Record<string, string>;
  const onDocument = (type: string) =>
    entriesOf(profile.identityDocuments).find((document) => document.type === type)?.number;
  return Object.fromEntries(
    Object.entries(ID_NUMBER_FIELDS).map(([type, field]) => [
      field,
      profile[field] || (changed[field] ? undefined : onDocument(type)),
    ]),
  );
}

/**
 * What an application says about the client, as a profile: with the answers that
 * were changed on the client's profile since, and without an entry that was
 * taken off a list there.
 */
export function applicationAsProfile(
  application: Record<string, unknown>,
  profile: Record<string, unknown>,
): Record<string, unknown> {
  const said = buildClientProfileFromApplication({
    ...(application.application_data as Record<string, unknown>),
    ...answersToCopy(profile, application),
  } as unknown as ApplicationData);
  for (const list of ENTRY_LISTS) {
    said[list] = entriesOf(said[list]).filter(
      ({ id }) => !changedSince(profile, application, String(id)),
    );
  }
  return said;
}

/**
 * The answers that stand only on the client's application: what its approval
 * would add to the profile. An import writes the ID number, the address and the
 * work there and nowhere else, and so does a person who applies on the website.
 */
export function answersToCome(
  profile: Record<string, unknown>,
  application: Record<string, unknown>,
): Record<string, unknown> {
  const held = flatProfile(profile);
  const approved = mergeProfileOnApproval(
    profile,
    applicationAsProfile(application, profile),
    true,
  );
  const names = [
    ...FIELD_MAP.map((field) => field.profileKey),
    ...['idNumber', 'idCountry', 'passportNumber', 'passportCountry'],
    ...INCOME_FIELDS,
    ...ENTRY_LISTS,
  ];
  const added = (name: string) => {
    const answer = approved[name];
    if (Array.isArray(answer) ? answer.length === 0 : !answer) return false;
    return !same(answer, held[name]);
  };
  return Object.fromEntries(names.filter(added).map((name) => [name, approved[name]]));
}

/**
 * Merge application data into the existing profile at approval time.
 *
 * Unlike a full overwrite, this preserves any profile fields that were
 * enriched by the admin (policies, FNA results, adviser notes, bank accounts,
 * assets, liabilities, etc.) while updating the core personal/contact/address
 * fields from the (now-authoritative) application data.
 *
 * An adviser may have recorded documents, family and employers on the profile
 * alone, and an ID number before the sync carried it. Those stay, and the
 * application only adds what is missing. An ID number the profile holds is
 * also the one on a document that is added, so that it never shows two.
 *
 * @param existingProfile  The current profile from KV (may be skeleton or enriched)
 * @param appProfile       The profile built by buildClientProfileFromApplication()
 * @param fillGapsOnly     Keep every answer recorded on the profile since sign-up
 * @returns                The merged profile
 */
export function mergeProfileOnApproval(
  existingProfile: Record<string, unknown>,
  appProfile: Record<string, unknown>,
  fillGapsOnly = false,
): Record<string, unknown> {
  const held = heldIdNumbers(existingProfile);
  const documents = (appProfile.identityDocuments ?? []) as Record<string, unknown>[];
  const updates: Record<string, unknown> = {
    identityDocuments: addMissing(
      existingProfile.identityDocuments,
      documents.map((document) => ({
        ...document,
        number:
          held[ID_NUMBER_FIELDS[document.type as keyof typeof ID_NUMBER_FIELDS]] || document.number,
      })),
      'type',
    ),
    familyMembers: addMissing(
      existingProfile.familyMembers,
      appProfile.familyMembers,
      'relationship',
    ),
    employers: addMissing(existingProfile.employers, appProfile.employers, 'employerName'),
  };

  for (const key of ['idNumber', 'idCountry', 'passportNumber', 'passportCountry']) {
    if (!isAnswer(key, existingProfile[key])) updates[key] = held[key] || appProfile[key];
  }
  for (const { profileKey } of FIELD_MAP) {
    // Only overwrite if the application has a non-empty value
    const answer = appProfile[profileKey];
    if (answer == null || answer === '') continue;
    // What sign-up stored (`personalInformation`) the client gave earlier than
    // the application, so only an answer recorded on the profile itself counts.
    if (fillGapsOnly && isAnswer(profileKey, existingProfile[profileKey])) continue;
    if (keepsAddress(profileKey, existingProfile)) continue;
    updates[profileKey] = answer;
  }

  // Start from the existing profile to preserve all enriched data
  const profile = flatProfile(existingProfile);
  // R0 on the profile counts too: it is what a client has whose income was taken out.
  if (appProfile.grossIncome && INCOME_FIELDS.every((field) => profile[field] === undefined)) {
    for (const field of INCOME_FIELDS) updates[field] = appProfile[field];
  }
  const merged = mergeProfileChanges(profile, updates);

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
    merged._applicationMeta = {
      ...(appProfile._applicationMeta as Record<string, unknown>),
      ...(fillGapsOnly ? (existingProfile._applicationMeta as Record<string, unknown>) : {}),
    };
  }

  return merged;
}
