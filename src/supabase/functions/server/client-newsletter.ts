/**
 * What a client says on their profile, carried to the newsletter's list
 * =====================================================================
 *
 * Under "Consents" on their profile a client agrees to marketing or refuses it,
 * and staff can record the answer for them. Whatever the firm sends without
 * being asked looks at the newsletter's records (`newsletter-consent.ts`), so
 * the answer is written there too. Nobody did, and a client who had refused
 * went on getting newsletters and articles.
 *
 * It is carried over when it is given, and the last word counts: a new sign-up
 * on the website after a "no" stands. A "yes" on the profile brings back only
 * what a "no" there had ended, not somebody who used the unsubscribe link of an
 * email.
 *
 * A mailbox can belong to a family. It leaves the list when nobody there wants
 * the emails. A birthday wish goes by the person's own answer
 * (`clientConsents`).
 *
 * The records stand under the address, so they follow a client to a new one. A
 * client who refused the emails takes that along, and not what a family's
 * mailbox is on the list for.
 */
import { marketingAnswer, type OwnAnswer } from '../../../shared/compliance/clientConsents.ts';
import {
  resolveClientFirstName,
  resolveClientFullName,
  resolveClientLastName,
} from './client-display-name.ts';
import { clientAddress, isClosedOrSuspended } from './closed-client-emails.ts';
import { hasLeftNewsletter } from './newsletter-consent.ts';
import { addNewsletterSubscriber, removeNewsletterSubscriber } from './newsletter-group-service.ts';
import { recordOptOut } from './newsletter-opt-out.ts';
import { autoSubscribeClient, resubscribeByEmail } from './newsletter-service.ts';
import {
  clientIdOfProfileKey,
  clientProfileId,
  clientProfiles,
} from './repositories/client-adviser-repository.ts';
import {
  newsletterSubscriberRecords,
  type NewsletterSubscriberRecord,
} from './repositories/newsletter-studio-repository.ts';

/** Stands on a record that the answer on the profile has ended. */
const BY_THE_PROFILE = 'profile';

/** What the other open clients who get their mail at this address said about the emails. */
async function answersOfOthersAt(address: string, clientId: string): Promise<string[]> {
  const profiles = await clientProfiles.listWithKeys('who shares a mailbox');
  return profiles
    .filter(({ key, value }) => {
      const id = clientIdOfProfileKey(key);
      return (
        id !== null &&
        id !== clientId &&
        clientAddress(value) === address &&
        !isClosedOrSuspended(value)
      );
    })
    .map(({ value }) => marketingAnswer(value).status);
}
const wantsThem = (answer: string) => answer !== 'declined';

/** Called before the profile is stored: a "no" that could not be recorded must not look saved. */
export async function carryMarketingAnswer(
  clientId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Promise<void> {
  const { status, recordedAt } = marketingAnswer(after);
  const earlier = marketingAnswer(before);
  if (!status || (status === earlier.status && recordedAt === earlier.recordedAt)) return;

  const address = clientAddress(after) || clientAddress(before);
  if (!address) return;
  const record = await newsletterSubscriberRecords.get(address);

  if (status === 'granted') {
    if (!record) {
      await autoSubscribeClient(
        address,
        resolveClientFirstName(after, undefined),
        resolveClientLastName(after, undefined),
      );
    } else if (hasLeftNewsletter(record) && record.removedBy === BY_THE_PROFILE) {
      await resubscribeByEmail(address, BY_THE_PROFILE);
    }
    return;
  }

  if (hasLeftNewsletter(record)) return;
  if ((await answersOfOthersAt(address, clientId)).some(wantsThem)) return;
  await recordOptOut(address, {
    name: resolveClientFullName(after, undefined, ''),
    source: 'Client Profile',
    removedBy: BY_THE_PROFILE,
  });
}

/** A family's mailbox is listed under one name, which need not be that of the client who leaves it. */
function ownName(
  profile: Record<string, unknown> | null | undefined,
): Pick<NewsletterSubscriberRecord, 'name' | 'firstName' | 'surname'> {
  const firstName = resolveClientFirstName(profile, undefined);
  const surname = resolveClientLastName(profile, undefined);
  return firstName ? { name: `${firstName} ${surname}`.trim(), firstName, surname } : {};
}

/** Whether a client has refused the emails and has not signed up for them again since. */
function stillRefuses(
  { status, recordedAt }: OwnAnswer,
  signUp: NewsletterSubscriberRecord | null | undefined,
): boolean {
  const dates = signUp?.active
    ? [signUp.subscribedAt, signUp.confirmedAt, signUp.resubscribedAt]
    : [];
  return status === 'declined' && !dates.some((at) => typeof at === 'string' && at > recordedAt);
}

/**
 * Called when a client's address has changed. A subscription goes along, and so
 * does an opt-out. What was said at the new address before stands, unless the
 * client has refused the emails on their profile since.
 */
export async function followNewAddress(clientId: string, from: string, to: string): Promise<void> {
  const oldAddress = from.trim().toLowerCase();
  const newAddress = to.trim().toLowerCase();
  if (oldAddress === newAddress) return;
  const profile = await clientProfiles.get(clientProfileId(clientId));
  const others = await answersOfOthersAt(oldAddress, clientId);
  const record = await newsletterSubscriberRecords.get(oldAddress);
  const copy = { ...record, ...ownName(profile), email: newAddress };
  if (hasLeftNewsletter(record)) await newsletterSubscriberRecords.putIfAbsent(newAddress, copy);

  // A sign-up in a family's mailbox can be that of somebody else there.
  const there = await newsletterSubscriberRecords.get(newAddress);
  const ownSignUp = there ?? (others.length > 0 ? null : record);
  const refused = stillRefuses(marketingAnswer(profile), ownSignUp);
  if (refused && !hasLeftNewsletter(there)) {
    await recordOptOut(newAddress, {
      name: resolveClientFullName(profile, undefined, ''),
      source: 'Client Profile',
      removedBy: BY_THE_PROFILE,
    });
  }

  if (!record || record.active === false) return;
  if (!refused && (await newsletterSubscriberRecords.putIfAbsent(newAddress, copy))) {
    await addNewsletterSubscriber(newAddress, copy.name);
  }
  if (others.some(wantsThem)) return;
  if (others.length > 0) {
    await recordOptOut(oldAddress, { source: 'Client Profile', removedBy: BY_THE_PROFILE });
  } else {
    await newsletterSubscriberRecords.remove(oldAddress);
    await removeNewsletterSubscriber(oldAddress);
  }
}
