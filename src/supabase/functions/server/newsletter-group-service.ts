/**
 * Newsletter Group Service
 *
 * Manages the "Newsletter Contacts" communication group — a hybrid group
 * that contains both existing clients (by clientId) and external
 * contacts (by email).  This bridges the gap between the client-only
 * communication groups and the public newsletter subscription flow.
 *
 * KV key: communication:groups:{NEWSLETTER_GROUP_ID}
 *
 * The group is lazily created on first confirmed subscriber.
 */

import * as kv from './kv_store.tsx';
import * as repo from './communication-repo.ts';
import { createModuleLogger } from './stderr-logger.ts';
import type { LogContext } from './shared-logger-types.ts';
import type { ExternalContact } from './communication-types.ts';
import type { Group } from './communication-types.ts';

const log = createModuleLogger('newsletter-group');

/** Well-known ID for the Newsletter Contacts group */
const NEWSLETTER_GROUP_ID = 'sys_newsletter_contacts';
const NEWSLETTER_GROUP_NAME = 'Newsletter Contacts';
const LEGACY_BACKFILL_STATE_KEY = 'newsletter:group_backfill:legacy_subscribers';
const NEWSLETTER_PREFIX = 'newsletter:';
const NEWSLETTER_BACKFILL_BATCH_SIZE = 200;

interface NewsletterSubscriptionRecord {
  email: string;
  name?: string;
  confirmed?: boolean;
  active?: boolean;
}

interface NewsletterGroupBackfillState {
  completedAt: string;
  subscriberCount: number;
  batchCount: number;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Ensure the "Newsletter Contacts" system group exists.
 * Creates it idempotently if missing.
 */
async function ensureNewsletterGroup(): Promise<Group> {
  let group = await repo.getGroupById(NEWSLETTER_GROUP_ID);

  if (!group) {
    log.info('Creating Newsletter Contacts system group');

    const now = new Date().toISOString();
    group = {
      id: NEWSLETTER_GROUP_ID,
      name: NEWSLETTER_GROUP_NAME,
      description:
        'Auto-managed group of confirmed newsletter subscribers. Includes both existing clients and external website visitors.',
      color: '#6d28d9',
      type: 'system' as const,
      clientIds: [],
      externalContacts: [],
      filterConfig: {},
      clientCount: 0,
      createdBy: 'system',
      createdAt: now,
      updatedAt: now,
    };

    await kv.set(`communication:groups:${NEWSLETTER_GROUP_ID}`, group);
    log.info('Newsletter Contacts group created', { id: NEWSLETTER_GROUP_ID });
  }

  return group;
}

/**
 * The clients behind the subscribers' addresses. Read before the group itself: this takes
 * a while, and a group that was read first would be written back without whoever
 * subscribed meanwhile.
 */
async function clientsByEmail(): Promise<Map<string, string[]>> {
  const clients = new Map<string, string[]>();
  try {
    for (const profile of await kv.getByPrefix('user_profile:')) {
      const email = emailKey(
        profile?.email || profile?.personalInformation?.email || profile?.contactDetails?.email,
      );
      const id = profile?.userId || profile?.id;
      if (email && id) clients.set(email, [...(clients.get(email) ?? []), id]);
    }
  } catch (error) {
    log.error('Client lookup for newsletter subscribers failed (non-blocking)', error);
  }
  return clients;
}

const emailKey = (email: unknown) => (typeof email === 'string' ? email.trim().toLowerCase() : '');

/** The contacts who do not stand in the group as a client already. */
const notAlsoClients = (
  contacts: ExternalContact[],
  clientIds: string[],
  clients: Map<string, string[]>,
) => contacts.filter((c) => !clients.get(emailKey(c.email))?.some((id) => clientIds.includes(id)));

async function writeMembers(
  group: Group,
  clientIds: string[],
  externalContacts: ExternalContact[],
): Promise<void> {
  await kv.set(`communication:groups:${NEWSLETTER_GROUP_ID}`, {
    ...group,
    clientIds,
    externalContacts,
    clientCount: clientIds.length + externalContacts.length,
    updatedAt: new Date().toISOString(),
  });
}

export async function getNewsletterGroupBackfillState(): Promise<NewsletterGroupBackfillState | null> {
  return (await kv.get(LEGACY_BACKFILL_STATE_KEY)) as NewsletterGroupBackfillState | null;
}

// ── Public API ───────────────────────────────────────────────────────────────

/** Add one confirmed subscriber; see `addNewsletterSubscribersBulk`. */
export async function addNewsletterSubscriber(email: string, name?: string): Promise<void> {
  await addNewsletterSubscribersBulk([{ email, name }]);
}

/**
 * Add confirmed newsletter subscribers to the Newsletter Contacts group: a subscriber who
 * is a client as that client, anybody else as an external contact. Someone who subscribed
 * first and became a client later stood in the group as both, and was counted twice.
 *
 * The clients are read once for all of them. Never blocks the subscription itself.
 */
export async function addNewsletterSubscribersBulk(
  entries: { email: string; name?: string }[],
): Promise<void> {
  if (entries.length === 0) return;

  try {
    const clients = await clientsByEmail();
    const group = await ensureNewsletterGroup();
    const clientIds = [...(group.clientIds || [])];
    const added: ExternalContact[] = [];
    const known = new Set((group.externalContacts || []).map((c) => emailKey(c.email)));

    for (const { email, name } of entries) {
      const address = emailKey(email);
      const [clientId] = clients.get(address) ?? [];
      if (clientId) {
        if (!clientIds.includes(clientId)) clientIds.push(clientId);
      } else if (!known.has(address)) {
        known.add(address);
        added.push({
          email: address,
          name: name || undefined,
          source: 'newsletter',
          subscribedAt: new Date().toISOString(),
        });
      }
    }

    const externalContacts = notAlsoClients(
      [...(group.externalContacts || []), ...added],
      clientIds,
      clients,
    );
    if (
      clientIds.length === (group.clientIds || []).length &&
      externalContacts.length === (group.externalContacts || []).length &&
      added.length === 0
    ) {
      return;
    }

    await writeMembers(group, clientIds, externalContacts);
    log.info('Newsletter Contacts group updated', {
      clientCount: clientIds.length + externalContacts.length,
      newEntries: entries.length,
    });
  } catch (error) {
    log.error('Failed to add subscribers to Newsletter Contacts group', error);
    // Non-blocking — the subscriptions themselves should still succeed
  }
}

/**
 * Remove a subscriber from the Newsletter Contacts group (unsubscribe).
 */
export async function removeNewsletterSubscriber(email: string): Promise<void> {
  try {
    const address = emailKey(email);
    const clients = await clientsByEmail();
    const leaving = clients.get(address) ?? [];
    const group = await repo.getGroupById(NEWSLETTER_GROUP_ID);
    if (!group) return;

    const clientIds = (group.clientIds || []).filter((id) => !leaving.includes(id));
    const contacts = (group.externalContacts || []).filter((c) => emailKey(c.email) !== address);
    await writeMembers(group, clientIds, notAlsoClients(contacts, clientIds, clients));
    log.info('Subscriber removed from Newsletter Contacts group');
  } catch (error) {
    log.error('Failed to remove subscriber from Newsletter Contacts group', error);
  }
}

/**
 * Update a newsletter subscriber contact inside the Newsletter Contacts group.
 *
 * - If the email changed, removes the previous email and adds the new one.
 * - If only the name changed and the subscriber is an external contact,
 *   updates it in-place.
 * - If no matching external contact exists, falls back to add flow.
 */
export async function updateNewsletterSubscriberContact(
  previousEmail: string,
  nextEmail: string,
  name?: string,
): Promise<void> {
  const normPrevious = previousEmail.trim().toLowerCase();
  const normNext = nextEmail.trim().toLowerCase();
  const nextName = name?.trim() || undefined;

  if (!normPrevious || !normNext) return;

  if (normPrevious !== normNext) {
    await removeNewsletterSubscriber(normPrevious);
    await addNewsletterSubscriber(normNext, nextName);
    return;
  }

  try {
    const group = await repo.getGroupById(NEWSLETTER_GROUP_ID);
    if (!group) {
      await addNewsletterSubscriber(normNext, nextName);
      return;
    }

    const externalContacts: ExternalContact[] = [...(group.externalContacts || [])];
    const existingIndex = externalContacts.findIndex(
      (c: ExternalContact) => c.email.toLowerCase() === normNext,
    );

    if (existingIndex === -1) {
      await addNewsletterSubscriber(normNext, nextName);
      return;
    }

    externalContacts[existingIndex] = {
      ...externalContacts[existingIndex],
      name: nextName,
    };

    await writeMembers(group, group.clientIds || [], externalContacts);
    log.info('Updated Newsletter Contacts external subscriber details');
  } catch (error) {
    log.error('Failed to update subscriber in Newsletter Contacts group', error);
  }
}

/**
 * Backfill older confirmed active newsletter KV records into the Newsletter
 * Contacts group as external contacts.
 *
 * This intentionally avoids profile/client matching so the repair stays fast
 * and bounded even when the KV table is large. Recipient de-duplication is
 * still handled by email when campaigns are queued.
 */
export async function backfillLegacyNewsletterSubscribersToGroup(): Promise<NewsletterGroupBackfillState> {
  const existingState = await getNewsletterGroupBackfillState();
  if (existingState) {
    return existingState;
  }

  const group = await ensureNewsletterGroup();
  const externalContacts: ExternalContact[] = [...(group.externalContacts || [])];
  const existingEmails = new Set(externalContacts.map((contact) => contact.email.toLowerCase()));

  let lastKey: string | undefined;
  let batchCount = 0;
  let subscriberCount = 0;

  while (true) {
    const rows = await kv.listByPrefix(NEWSLETTER_PREFIX, {
      limit: NEWSLETTER_BACKFILL_BATCH_SIZE,
      startAfter: lastKey,
    });

    if (rows.length === 0) {
      break;
    }

    batchCount++;

    for (const row of rows) {
      const subscription = row.value as NewsletterSubscriptionRecord | null;
      const email = subscription?.email?.trim().toLowerCase();
      if (!email || !subscription?.confirmed || subscription.active === false) continue;
      if (existingEmails.has(email)) continue;

      existingEmails.add(email);
      subscriberCount++;
      externalContacts.push({
        email,
        name: subscription.name?.trim() || undefined,
        source: 'newsletter-legacy-backfill',
        subscribedAt: new Date().toISOString(),
      });
    }

    if (rows.length < NEWSLETTER_BACKFILL_BATCH_SIZE) {
      break;
    }

    lastKey = rows[rows.length - 1]?.key;
  }

  const now = new Date().toISOString();
  if (subscriberCount > 0) {
    await kv.set(`communication:groups:${NEWSLETTER_GROUP_ID}`, {
      ...group,
      externalContacts,
      clientCount: (group.clientIds || []).length + externalContacts.length,
      updatedAt: now,
    });
  }

  const state: NewsletterGroupBackfillState = {
    completedAt: now,
    subscriberCount,
    batchCount,
  };

  await kv.set(LEGACY_BACKFILL_STATE_KEY, state);
  log.info('Legacy newsletter subscriber backfill completed', state as unknown as LogContext);
  return state;
}
