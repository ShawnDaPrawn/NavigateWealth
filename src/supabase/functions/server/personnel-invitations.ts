/**
 * Invitations to colleagues, as they stand now
 * ============================================
 *
 * An invited colleague is stored as `pending` until they accept. Supabase Auth
 * notes the moment they open the invitation, but it tells nobody, so the record
 * stayed pending for good: a colleague at work could not be given a task or
 * clients, could not be suspended, and "Cancel invitation" still deleted the
 * account they sign in with.
 *
 * Whoever reads the team, or is about to act on an invitation, asks here.
 */
import { createClient } from './supabase-sdk.ts';
import type { PersonnelProfile } from './client-management-personnel-types.ts';
import { personnelProfiles } from './repositories/client-adviser-repository.ts';
import { getErrMsg } from './shared-logger-utils.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('personnel-invitations');

/** An answer in words for the person who pressed the button. */
export const refusal = (message: string, status: number) =>
  Object.assign(new Error(message), { status });

/** Whether this person has opened their invitation. Throws when nobody can say. */
async function hasSignedIn(userId: string): Promise<boolean> {
  const { data, error } = await createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  ).auth.admin.getUserById(userId);
  // An account that is gone has never been used.
  if (error && error.status !== 404) throw error;
  return Boolean(data?.user?.last_sign_in_at);
}

/** The record as it is now. An accepted invitation is stored as accepted, once. */
async function broughtUpToDate(profile: PersonnelProfile): Promise<PersonnelProfile> {
  if (profile?.status !== 'pending' || !(await hasSignedIn(profile.id))) return profile;
  const accepted: PersonnelProfile = {
    ...profile,
    status: 'active',
    updatedAt: new Date().toISOString(),
  };
  // Never over an edit saved in the meantime: the next reader stores it then.
  await personnelProfiles.putIf(profile.id, accepted, 'status', 'pending', {
    updatedAt: profile.updatedAt ?? null,
  });
  return accepted;
}

/**
 * Everybody on the team. Whoever could not be checked keeps the status on
 * record: the list is not held up by the sign-in service.
 */
export async function listStaff(reason: string): Promise<PersonnelProfile[]> {
  const stored = await personnelProfiles.listAll(reason);
  return Promise.all(
    stored.map((profile) =>
      broughtUpToDate(profile).catch((error) => {
        log.warn('Could not check whether an invitation was accepted', {
          personnelId: profile?.id,
          error: getErrMsg(error),
        });
        return profile;
      }),
    ),
  );
}

/** The record behind an invitation that is still open. Any other is refused, in words. */
export async function openInvitation(
  personnelId: string,
  ifAccepted: string,
): Promise<PersonnelProfile> {
  const stored = await personnelProfiles.get(personnelId);
  if (!stored) throw refusal('Personnel profile not found', 404);
  const profile = await broughtUpToDate(stored);
  if (profile.status !== 'pending') throw refusal(ifAccepted, 409);
  return profile;
}
