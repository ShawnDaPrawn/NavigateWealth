/**
 * A client's policies
 * ===================
 *
 * One list per client, always written whole. So whoever changes it reads it
 * right before: a list that was read before a slow step (a file taken out of
 * storage, an answer from a model) and written after it takes back whatever was
 * added, changed or deleted on the policies meanwhile.
 */
import type { KvPolicy } from '../integrations-types.ts';
import { createKvRepository } from './kv-repository.ts';

const lists = createKvRepository<KvPolicy[]>('policies:client:');

export async function clientPolicies(clientId: string): Promise<KvPolicy[]> {
  const policies = await lists.get(clientId);
  return Array.isArray(policies) ? policies : [];
}

/** Changes the list as it stands now. */
export async function changeClientPolicies(
  clientId: string,
  change: (policies: KvPolicy[]) => KvPolicy[],
): Promise<void> {
  await lists.put(clientId, change(await clientPolicies(clientId)));
}
