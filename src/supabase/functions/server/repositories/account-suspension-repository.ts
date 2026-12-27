/**
 * That an account is suspended or closed is stored twice: the flag on
 * `security:{id}`, which the guards enforce, and `accountStatus` on the
 * profile, which the client list, the search and every mailing read. Both
 * change together, in both directions (docs/GUIDELINES.md §12.3).
 *
 * These are two writes. They are ordered so that a failure between them leaves
 * the account suspended or closed, and so that sending the same request again
 * finishes the job.
 */
import { createKvRepository } from './kv-repository.ts';

interface SuspensionRecord {
  suspended: boolean;
  deleted?: boolean;
  /**
   * The profile's status before it was suspended or closed, whichever came
   * first. `null` when it had none.
   */
  previousAccountStatus?: string | null;
}
type AccountRecord = Partial<SuspensionRecord> & {
  deletedAt?: string;
  wasSuspendedBeforeClosure?: boolean;
  [field: string]: unknown;
};
type Profile = Record<string, unknown>;

const security = createKvRepository<Partial<SuspensionRecord>>('security:');
const profiles = createKvRepository<Profile>('user_profile:');
const profileId = (userId: string) => `${userId}:personal_info`;

export async function readAccountRecord(userId: string): Promise<AccountRecord> {
  return ((await security.get(userId)) as AccountRecord | null) ?? {};
}

/** The profile with the status it had before. Older records stored none: `approved`. */
function withStatusBefore(profile: Profile, previous: string | null = 'approved'): Profile {
  const { accountStatus: _mark, ...rest } = profile;
  return {
    ...rest,
    ...(previous ? { accountStatus: previous } : {}),
    updatedAt: new Date().toISOString(),
  };
}

/** Store `record` as a suspension and mark the profile, remembering its status. */
export async function storeSuspension<T extends SuspensionRecord>(userId: string, record: T) {
  const profile = await profiles.get(profileId(userId));
  const status = profile?.accountStatus as string | undefined;
  // A closed account stays closed: its stored status belongs to reinstatement.
  const mark = !!profile && status !== 'suspended' && status !== 'closed';

  const next: T = mark ? { ...record, previousAccountStatus: status ?? null } : record;
  await security.put(userId, next);
  if (mark) {
    await profiles.put(profileId(userId), {
      ...profile,
      accountStatus: 'suspended',
      updatedAt: new Date().toISOString(),
    });
  }
  return next;
}

/** Store `record` as no longer suspended and give the profile its status back. */
export async function liftSuspension<T extends SuspensionRecord>(userId: string, record: T) {
  const profile = await profiles.get(profileId(userId));
  if (profile?.accountStatus === 'suspended') {
    await profiles.put(profileId(userId), withStatusBefore(profile, record.previousAccountStatus));
  }

  const next = { ...record };
  if (!record.deleted) delete next.previousAccountStatus;
  await security.put(userId, next);
  return next;
}

/** Store `record` as a closed account and mark the profile. Answers the profile. */
export async function storeClosure(userId: string, record: AccountRecord): Promise<Profile | null> {
  const profile = await profiles.get(profileId(userId));
  const status = profile?.accountStatus as string | undefined;
  // A suspension has already stored the status from before it.
  const isMarked = status === 'suspended' || status === 'closed';
  const now = new Date().toISOString();

  await security.put(userId, {
    ...record,
    ...(profile && !isMarked ? { previousAccountStatus: status ?? null } : {}),
    // Closed twice, an account would seem to have been suspended before the closing.
    ...(record.deleted
      ? {}
      : {
          wasSuspendedBeforeClosure: !!record.suspended,
          deleted: true,
          suspended: true,
          deletedAt: now,
        }),
  } as AccountRecord);
  if (!profile || status === 'closed') return profile;
  const closed = { ...profile, accountStatus: 'closed', updatedAt: now };
  await profiles.put(profileId(userId), closed);
  return closed;
}

/**
 * Store `record` as open again and give the profile its status back. An account
 * that was suspended when it was closed is suspended again, and the status from
 * before stays on record for when that is lifted. Answers the profile.
 */
export async function storeReinstatement(
  userId: string,
  record: AccountRecord,
): Promise<Profile | null> {
  const { wasSuspendedBeforeClosure, ...rest } = record;
  // Somebody may have lifted the suspension while the account was closed.
  const isSuspended = wasSuspendedBeforeClosure === true && record.suspended === true;
  const stored = await profiles.get(profileId(userId));
  const profile = stored && {
    ...withStatusBefore(stored, record.previousAccountStatus),
    ...(isSuspended ? { accountStatus: 'suspended' } : {}),
  };
  if (profile) await profiles.put(profileId(userId), profile);

  const next: AccountRecord = { ...rest, deleted: false };
  if (!isSuspended) {
    next.suspended = false;
    for (const field of ['reason', 'suspendedAt', 'suspendedBy', 'previousAccountStatus']) {
      delete next[field];
    }
  }
  await security.put(userId, next);
  return profile;
}
