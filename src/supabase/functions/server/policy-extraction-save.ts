/**
 * Storing what the AI read off a policy document.
 *
 * Reading takes 10 to 30 seconds and a client's policies are one row. The
 * routes used to write back the copy they read before the wait, which undid
 * anything saved meanwhile: an adviser's correction, another policy, a portal
 * run. The row is read again here and only the reading changes on it.
 */
import { clientPolicies } from './repositories/integration-book-repository.ts';
import { buildHistoryEntry } from './policy-extraction-service.ts';
import type { ExtractionResult, FieldMappingEntry } from './policy-extraction-types.ts';
import type { KvPolicy, PolicyDocument } from './integrations-types.ts';

/** Readings kept on a policy, and fields kept of each, so the row stays small. */
const HISTORY_LIMIT = 10;
const SNAPSHOT_LIMIT = 50;

/** Said when the document a reading belongs to is no longer on the policy. */
export const DOCUMENT_CHANGED_MESSAGE =
  'The document was changed or removed while it was being read, so nothing was saved. Open the policy again and extract the document it has now.';

/** The policy with its last finished reading moved into its history. */
export function keepPreviousExtraction(policy: KvPolicy): KvPolicy {
  const previous = policy.extraction;
  if (previous?.status !== 'completed' && previous?.status !== 'failed') return policy;
  const entry = buildHistoryEntry(
    previous,
    previous.appliedFields?.length || 0,
    policy.document?.fileName,
    policy.lastFieldMappingsSnapshot?.map((s) => ({
      canonicalKey: s.k,
      schemaFieldId: s.f,
      schemaFieldName: s.n,
      value: s.v,
      confidence: s.c,
    })),
  );
  return {
    ...policy,
    extractionHistory: [...(policy.extractionHistory || []), entry].slice(-HISTORY_LIMIT),
  };
}

/**
 * Put a reading on the policy as it stands now. Null when the policy, or the
 * document that was read, is no longer there: nothing is written.
 */
export async function saveExtraction(input: {
  clientId: string;
  policyId: string;
  document: PolicyDocument | undefined;
  extraction: ExtractionResult;
  fieldMappings: FieldMappingEntry[];
}): Promise<KvPolicy | null> {
  const policies = (await clientPolicies.get(input.clientId)) || [];
  const index = policies.findIndex((p) => p.id === input.policyId);
  const now = policies[index]?.document;
  // A portal run replaces a document under the same path, so the date counts too.
  if (
    !now ||
    now.storageKey !== input.document?.storageKey ||
    now.uploadDate !== input.document?.uploadDate
  ) {
    return null;
  }

  policies[index] = {
    ...keepPreviousExtraction(policies[index]),
    extraction: input.extraction,
    lastFieldMappingsSnapshot: input.fieldMappings.slice(0, SNAPSHOT_LIMIT).map((m) => ({
      k: m.canonicalKey,
      f: m.schemaFieldId,
      n: m.schemaFieldName,
      v: m.value,
      c: m.confidence,
    })),
    updatedAt: new Date().toISOString(),
  };
  await clientPolicies.put(input.clientId, policies);
  return policies[index];
}
