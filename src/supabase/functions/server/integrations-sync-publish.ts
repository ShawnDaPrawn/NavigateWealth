/**
 * Writing the accepted rows of a sync run to one client's policies. Every
 * import goes through here (`publishSyncRun` in integrations-sync-engine.ts).
 */
import { recalculateClientTotals } from './integrations-derive.ts';
import { valuesDiffer } from './integrations-field-utils.ts';
import { clientPolicies } from './repositories/integration-book-repository.ts';
import type { IntegrationSyncRow, IntegrationSyncRun } from './integrations-core-types.ts';
import type { KvPolicy } from './integrations-types.ts';

/**
 * Whether the policy was changed after this row was read, to something else
 * than the row proposes. The row then goes back for review with the figure now
 * on the policy: what was approved was a change from a figure that has since
 * been corrected, or that another row of the same file has replaced.
 */
function holdIfOvertaken(row: IntegrationSyncRow, policy: KvPolicy): boolean {
  const locked = new Set(policy.lockedFields || []);
  const overtaken = row.diffs.filter((diff) => {
    const current = policy.data?.[diff.fieldId];
    return (
      !locked.has(diff.fieldId) &&
      valuesDiffer(current, diff.oldValue) &&
      valuesDiffer(current, diff.newValue)
    );
  });
  if (overtaken.length === 0) return false;

  for (const diff of overtaken) diff.oldValue = policy.data?.[diff.fieldId];
  row.publishStatus = 'pending';
  row.autoPublishEligible = false;
  const names = overtaken.map((diff) => diff.fieldName).join(', ');
  row.warnings = [
    ...row.warnings,
    `${names} changed on the policy after this was read. Check the figures, then try again.`,
  ];
  return true;
}

/**
 * One client's rows: read, changed and written together. A run can cover many
 * clients, and reading them all first lost an edit made to a later client
 * while the earlier ones were being written.
 */
export async function publishClientRows(
  run: IntegrationSyncRun,
  clientId: string,
  rows: IntegrationSyncRow[],
): Promise<void> {
  const policies = (await clientPolicies.get(clientId)) || [];
  const written: IntegrationSyncRow[] = [];

  for (const row of rows) {
    const policyIndex = policies.findIndex((policy) => policy.id === row.policyId);
    if (policyIndex === -1) {
      row.publishStatus = 'failed';
      row.warnings = [...row.warnings, 'Matched policy could not be found at publish time'];
      continue;
    }

    const policy = policies[policyIndex];
    if (holdIfOvertaken(row, policy)) continue;
    const lockedSet = new Set(policy.lockedFields || []);
    const updatedData = { ...policy.data };
    const appliedFields: string[] = [];

    for (const diff of row.diffs) {
      // Locks hold on publish for every source, portal included.
      if (lockedSet.has(diff.fieldId)) continue;
      updatedData[diff.fieldId] = diff.newValue;
      appliedFields.push(diff.fieldId);
    }

    if (appliedFields.length === 0) {
      row.publishStatus = 'skipped';
      continue;
    }

    const now = new Date().toISOString();
    policies[policyIndex] = {
      ...policy,
      data: updatedData,
      updatedAt: now,
      integrationSyncHistory: [
        ...(policy.integrationSyncHistory || []),
        {
          runId: run.id,
          providerId: run.providerId,
          categoryId: run.categoryId,
          publishedAt: now,
          source: run.source,
          fieldsApplied: appliedFields,
        },
      ].slice(-20),
    };
    written.push(row);
  }

  if (written.length === 0) return;
  await clientPolicies.put(clientId, policies);
  for (const row of written) {
    row.publishStatus = 'published';
    row.autoPublishEligible = false;
  }
  await recalculateClientTotals(clientId);
}
