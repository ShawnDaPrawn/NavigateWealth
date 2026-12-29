import { removeNewsletterSubscriber } from './newsletter-group-service.ts';
import { newsletterSubscriberRecords } from './repositories/newsletter-studio-repository.ts';

/**
 * Records that somebody wants no more emails, also when they never stood on the
 * list: a group can hold their address without a record, and the record keeps a
 * later sync from adding them.
 */
export async function recordOptOut(
  email: string,
  { name, source, removedBy }: { name?: string; source: string; removedBy: string },
): Promise<void> {
  const now = new Date().toISOString();
  const existing = await newsletterSubscriberRecords.get(email);
  await newsletterSubscriberRecords.put(email, {
    ...(existing ?? {
      email,
      name: name || undefined,
      source,
      subscribedAt: now,
      confirmed: true,
    }),
    email,
    active: false,
    unsubscribedAt: now,
    removedBy,
  });
  await removeNewsletterSubscriber(email);
}
