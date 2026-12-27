/**
 * Closed and suspended clients, for the senders that work from newsletter
 * subscriptions. No bulk email goes to them (docs/GUIDELINES.md §25.3), but
 * their subscription can still be active: suspending an account does not end
 * it, and one can be closed before it was ever subscribed.
 */
import { clientProfiles } from './repositories/client-adviser-repository.ts';

interface ProfileRow {
  accountStatus?: unknown;
  email?: string;
  personalInformation?: { email?: string };
  contactDetails?: { email?: string };
}

export function isClosedOrSuspended(profile: ProfileRow): boolean {
  return profile.accountStatus === 'closed' || profile.accountStatus === 'suspended';
}

/** Their addresses, except one that a client in good standing shares. */
export async function listClosedClientEmails(): Promise<Set<string>> {
  const closed = new Set<string>();
  const open = new Set<string>();
  const profiles = (await clientProfiles.listAll('bulk email audience')) as ProfileRow[];
  for (const profile of profiles) {
    const email =
      profile?.email || profile?.personalInformation?.email || profile?.contactDetails?.email;
    if (email) (isClosedOrSuspended(profile) ? closed : open).add(email.trim().toLowerCase());
  }
  return new Set([...closed].filter((email) => !open.has(email)));
}
