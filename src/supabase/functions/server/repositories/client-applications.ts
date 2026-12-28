import * as kv from '../kv_store.tsx';
import { createKvRepository } from './kv-repository.ts';

type Application = Record<string, unknown>;
const applications = createKvRepository<Application>('application:');

/** Every application on file for a client, also those that were set aside. */
async function applicationsOf(userId: string): Promise<Application[]> {
  const entries: Application[] = await kv.getByPrefixWhereFieldEquals(
    'application:',
    'user_id',
    userId,
  );
  return entries.filter((entry) => entry?.user_id === userId && !('stepNumber' in entry));
}

// Resume and profile sync must pick the same record. Prefix queries return
// values in key order, which is unrelated to the application creation date.
export async function latestClientApplication(userId: string): Promise<Application | null> {
  const records = (await applicationsOf(userId)).filter((entry) => entry.deprecated !== true);
  const created = (entry: Record<string, unknown>) =>
    Date.parse(String(entry.created_at ?? entry.createdAt)) || 0;
  return records.sort((a, b) => created(b) - created(a))[0] ?? null;
}

/** How many clients are looked up at the same time: each of them is a query. */
const LOOKUPS_AT_ONCE = 10;

/** The latest application of each of these clients who has one. */
export async function latestClientApplications(
  userIds: string[],
): Promise<Map<string, Application>> {
  const latest = new Map<string, Application>();
  for (let start = 0; start < userIds.length; start += LOOKUPS_AT_ONCE) {
    await Promise.all(
      userIds.slice(start, start + LOOKUPS_AT_ONCE).map(async (userId) => {
        const application = await latestClientApplication(userId);
        if (application) latest.set(userId, application);
      }),
    );
  }
  return latest;
}

const byId = (application: Application) => [String(application.id), application] as const;

/** Take a client's applications out of every list, because the account was closed. */
export async function setAsideApplications(userId: string, reason: string): Promise<number> {
  const open = (await applicationsOf(userId)).filter((entry) => entry.deprecated !== true);
  const mark = {
    deprecated: true,
    deprecated_at: new Date().toISOString(),
    deprecated_reason: reason,
  };
  await applications.putMany(open.map((entry) => byId({ ...entry, ...mark })));
  return open.length;
}

/**
 * Bring back what left the lists when the account was closed at `closedAt`: a
 * client who was waiting for an answer waits for it again. An application that
 * had been set aside before stays where it is.
 */
export async function bringBackApplications(userId: string, closedAt: string): Promise<number> {
  const setAside = (await applicationsOf(userId)).filter(
    (entry) => entry.deprecated === true && String(entry.deprecated_at ?? '') >= closedAt,
  );
  await applications.putMany(
    setAside.map(({ deprecated: _a, deprecated_at: _b, deprecated_reason: _c, ...entry }) =>
      byId(entry),
    ),
  );
  return setAside.length;
}
