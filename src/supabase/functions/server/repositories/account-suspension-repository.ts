/**
 * An account's suspension is stored twice: the flag on `security:{id}`, which
 * the guards enforce, and `accountStatus` on the profile, which the client
 * list, the search and every mailing read. Both change together, in both
 * directions (docs/GUIDELINES.md §12.3).
 *
 * These are two writes. They are ordered so that a failure between them leaves
 * the account suspended, and so that sending the same request again finishes
 * the job.
 */
import { createKvRepository } from './kv-repository.ts';

interface SuspensionRecord {
  suspended: boolean;
  deleted?: boolean;
  /** The profile's status before the suspension. `null` when it had none. */
  previousAccountStatus?: string | null;
}
type Profile = Record<string, unknown>;

const security = createKvRepository<SuspensionRecord>('security:');
const profiles = createKvRepository<Profile>('user_profile:');
const profileId = (userId: string) => `${userId}:personal_info`;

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
    const { accountStatus: _suspended, ...rest } = profile;
    // Older suspensions stored nothing; the documented default is `approved`.
    const { previousAccountStatus: previous = 'approved' } = record;
    await profiles.put(profileId(userId), {
      ...rest,
      ...(previous ? { accountStatus: previous } : {}),
      updatedAt: new Date().toISOString(),
    });
  }

  const next = { ...record };
  if (!record.deleted) delete next.previousAccountStatus;
  await security.put(userId, next);
  return next;
}
