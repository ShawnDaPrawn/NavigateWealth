/**
 * Seeding for the client portal service tests.
 */
import { kvStore } from './contract-harness.ts';

export const CLIENT = '11111111-2222-4333-8444-555555555555';

/**
 * Save a needs analysis where its area really keeps it, as the FNA modules do:
 * risk and retirement as `<ns>:<fnaId>` with a per-client `:list` and a
 * `:latest` pointer that publish sets; medical (new style) as
 * `medical-fna:client_<clientId>_<id>`; the rest under `<ns>:client:<clientId>:`.
 * Published unless the record says otherwise.
 */
export function seedFna(
  namespace: string,
  id: string,
  record: Record<string, unknown>,
  clientId = CLIENT,
) {
  const updatedAt = (record.updatedAt as string | undefined) ?? '2026-01-01T00:00:00.000Z';
  const row = { id, clientId, status: 'published', updatedAt, publishedAt: updatedAt, ...record };
  const pointer = { 'risk-planning-fna': 'risk_planning_fna', 'retirement-fna': 'retirement_fna' }[
    namespace
  ];
  if (pointer) {
    kvStore.set(`${pointer}:${id}`, row);
    const listKey = `${pointer}:${clientId}:list`;
    kvStore.set(listKey, [...((kvStore.get(listKey) as string[] | undefined) ?? []), id]);
    const latest = kvStore.get(`${pointer}:${clientId}:latest`) as
      { publishedAt?: string } | undefined;
    if (row.status === 'published' && (!latest || String(latest.publishedAt) <= row.publishedAt)) {
      kvStore.set(`${pointer}:${clientId}:latest`, row);
    }
    return;
  }
  if (namespace === 'medical-fna') {
    kvStore.set(`medical-fna:client_${clientId}_${id}`, row);
    return;
  }
  kvStore.set(`${namespace}:client:${clientId}:${id}`, row);
}
