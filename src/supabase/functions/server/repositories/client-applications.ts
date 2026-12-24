import * as kv from '../kv_store.tsx';

// Resume and profile sync must pick the same record. Prefix queries return
// values in key order, which is unrelated to the application creation date.
export async function latestClientApplication(
  userId: string,
): Promise<Record<string, unknown> | null> {
  const entries: Record<string, unknown>[] = await kv.getByPrefixWhereFieldEquals(
    'application:',
    'user_id',
    userId,
  );
  const records = entries.filter(
    (entry) => entry?.user_id === userId && entry.deprecated !== true && !('stepNumber' in entry),
  );
  const created = (entry: Record<string, unknown>) =>
    Date.parse(String(entry.created_at ?? entry.createdAt)) || 0;
  return records.sort((a, b) => created(b) - created(a))[0] ?? null;
}
