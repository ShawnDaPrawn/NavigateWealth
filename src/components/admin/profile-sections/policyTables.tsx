/**
 * The policy groups of a category page: which policies go under which heading
 * (pre- and post-retirement, voluntary and guaranteed investments, and so on)
 * and with which schema. Each group is a `PolicyTable`: a banded section with
 * a summary and one schedule per policy. A plain JSX-returning function called through a thin
 * adapter in PolicyCategoryTab, so no new component boundary appears in the
 * tree.
 */

import { PolicyTable } from './PolicyTable';
import { formatPolicyDate } from './policyDate';
import { isBusinessPurpose, isPurposeField } from '@/shared/policyPurpose';
import { normalizePolicyDataForStructure } from './policyFormModel';
import { POLICY_TABLE_TITLES } from './policyTableTitles';
import { BENEFICIARY_TABLE_TYPE, formatBeneficiaryText } from '@/shared/beneficiaries';
import { FUND_TABLE_TYPE, formatFundHoldingsText } from '@/shared/funds/holdings';
import { structuredFieldText } from '@/shared/policyFieldText';
import type { PolicyRecord, SchemaField, LinkedGoalStatus } from './PolicyTable';
import type { Dispatch, SetStateAction } from 'react';
import { formatRand } from '@/shared/formatting/format';

export const formatFieldValue = (
  field: { type?: string; options?: string[]; [key: string]: unknown },
  value: unknown,
): React.ReactNode => {
  if (!value && value !== 0) return '-';
  const listText = structuredFieldText(value);
  if (listText !== null) return listText || '-';
  if (field.type === FUND_TABLE_TYPE) return formatFundHoldingsText(value) || '-';
  if (field.type === BENEFICIARY_TABLE_TYPE || Array.isArray(value)) {
    return formatBeneficiaryText(value) || '-';
  }
  if (typeof value === 'object') return JSON.stringify(value);

  switch (field.type) {
    case 'currency':
      return formatRand(Number(value));
    case 'percentage':
      return `${value}%`;
    case 'date':
    case 'date_inception': {
      const date = new Date(value as string);
      return Number.isNaN(date.getTime()) ? String(value) : formatPolicyDate(date);
    }
    case 'boolean':
      return value === true || value === 'true' ? 'Yes' : 'No';
    default:
      return value as React.ReactNode;
  }
};

// Prepare wizard props dynamically based on config

interface RenderPolicyTablesArgs {
  categoryId: string;
  clientId: string;
  policies: PolicyRecord[];
  tableStructure: SchemaField[];
  subCategorySchemas: Record<string, SchemaField[]>;
  linkedGoalsMap: Record<string, LinkedGoalStatus>;
  handleEditPolicy: (policy: Record<string, unknown>) => void;
  handleReinstatePolicy: (policy: Record<string, unknown>) => void;
  setArchivingPolicy: Dispatch<SetStateAction<PolicyRecord | null>>;
  setDeletingPolicy: Dispatch<SetStateAction<PolicyRecord | null>>;
  /** Refresh one policy from the provider portal; absent hides the control. */
  handleRefreshPolicy?: (policy: PolicyRecord) => void;
  canRefreshPolicy?: (policy: PolicyRecord) => boolean;
  refreshingPolicyId?: string | null;
}

export function renderPolicyTables({
  categoryId,
  clientId,
  policies,
  tableStructure,
  subCategorySchemas,
  linkedGoalsMap,
  handleEditPolicy,
  handleReinstatePolicy,
  setArchivingPolicy,
  setDeletingPolicy,
  handleRefreshPolicy,
  canRefreshPolicy,
  refreshingPolicyId,
}: RenderPolicyTablesArgs) {
  if (categoryId === 'retirement_planning') {
    const prePolicies = policies.filter(
      (p) => p.categoryId === 'retirement_pre' || p.categoryId === 'retirement_planning',
    );
    const postPolicies = policies.filter((p) => p.categoryId === 'retirement_post');
    const fixedPolicies = policies.filter((p) => p.categoryId === 'retirement_post_fixed');

    const hasPre = prePolicies.length > 0;
    const hasPost = postPolicies.length > 0;
    const hasFixed = fixedPolicies.length > 0;

    // Use pre-retirement schema for legacy/pre policies
    const preSchema = subCategorySchemas.retirement_pre || tableStructure;
    const postSchema = subCategorySchemas.retirement_post || [];
    const fixedSchema = subCategorySchemas.retirement_post_fixed || [];

    return (
      <div className="space-y-6">
        {hasPre && (
          <PolicyTable
            title={POLICY_TABLE_TITLES.retirement_pre}
            policies={prePolicies}
            structure={preSchema}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
          />
        )}

        {hasPost && (
          <PolicyTable
            title={POLICY_TABLE_TITLES.retirement_post}
            policies={postPolicies}
            structure={postSchema}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
          />
        )}

        {hasFixed && (
          <PolicyTable
            title={POLICY_TABLE_TITLES.retirement_post_fixed}
            policies={fixedPolicies}
            structure={fixedSchema}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
          />
        )}

        {!hasPre &&
          !hasPost &&
          !hasFixed &&
          // Fallback if no specific categories found but we have policies
          policies.length > 0 && (
            <PolicyTable
              title="Retirement policies"
              policies={policies}
              structure={tableStructure}
              clientId={clientId}
              onEdit={handleEditPolicy}
              onArchive={setArchivingPolicy}
              onReinstate={handleReinstatePolicy}
              onDelete={setDeletingPolicy}
              onRefreshFromProvider={handleRefreshPolicy}
              canRefreshPolicy={canRefreshPolicy}
              refreshingPolicyId={refreshingPolicyId}
              formatFieldValue={formatFieldValue}
            />
          )}
      </div>
    );
  }

  if (categoryId === 'investments') {
    const volPolicies = policies.filter(
      (p) => p.categoryId === 'investments_voluntary' || p.categoryId === 'investments',
    );
    const guaPolicies = policies.filter((p) => p.categoryId === 'investments_guaranteed');

    const hasVol = volPolicies.length > 0;
    const hasGua = guaPolicies.length > 0;

    const volSchema = subCategorySchemas.investments_voluntary || tableStructure;
    const guaSchema = subCategorySchemas.investments_guaranteed || [];

    return (
      <div className="space-y-6">
        {hasVol && (
          <PolicyTable
            title={POLICY_TABLE_TITLES.investments_voluntary}
            policies={volPolicies}
            structure={volSchema}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
            linkedGoals={linkedGoalsMap}
          />
        )}

        {hasGua && (
          <PolicyTable
            title={POLICY_TABLE_TITLES.investments_guaranteed}
            policies={guaPolicies}
            structure={guaSchema}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
            linkedGoals={linkedGoalsMap}
          />
        )}

        {!hasVol && !hasGua && policies.length > 0 && (
          <PolicyTable
            title="Investments"
            policies={policies}
            structure={tableStructure}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
            linkedGoals={linkedGoalsMap}
          />
        )}
      </div>
    );
  }

  if (categoryId === 'employee_benefits') {
    const riskPoliciesOnly = policies.filter((p) => p.categoryId === 'employee_benefits_risk');
    const retPoliciesOnly = policies.filter((p) => p.categoryId === 'employee_benefits_retirement');
    const genericPolicies = policies.filter((p) => p.categoryId === 'employee_benefits');

    const finalRiskPolicies = [...riskPoliciesOnly, ...genericPolicies]; // Defaulting legacy to Risk table
    const finalRetPolicies = retPoliciesOnly;

    const hasRisk = finalRiskPolicies.length > 0;
    const hasRet = finalRetPolicies.length > 0;

    const riskSchema = subCategorySchemas.employee_benefits_risk || tableStructure;
    const retSchema = subCategorySchemas.employee_benefits_retirement || [];

    return (
      <div className="space-y-6">
        {hasRisk && (
          <PolicyTable
            title="Risk benefits"
            policies={finalRiskPolicies}
            structure={riskSchema}
            amountsHeading="Benefits"
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
          />
        )}

        {hasRet && (
          <PolicyTable
            title="Retirement funds"
            policies={finalRetPolicies}
            structure={retSchema}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
          />
        )}

        {!hasRisk && !hasRet && policies.length > 0 && (
          <PolicyTable
            title="Employee benefits"
            policies={policies}
            structure={tableStructure}
            clientId={clientId}
            onEdit={handleEditPolicy}
            onArchive={setArchivingPolicy}
            onReinstate={handleReinstatePolicy}
            onDelete={setDeletingPolicy}
            onRefreshFromProvider={handleRefreshPolicy}
            canRefreshPolicy={canRefreshPolicy}
            refreshingPolicyId={refreshingPolicyId}
            formatFieldValue={formatFieldValue}
          />
        )}
      </div>
    );
  }

  // Risk cover that pays a business is read apart from the client's own cover
  // (owner, 2026-12-13): personal cover in the usual band, business cover in
  // a slate band under it. A client with no business cover keeps one group.
  if (categoryId === 'risk_planning') {
    const purposeField = tableStructure.find((field) => isPurposeField(field));
    // Read the purpose the way the schedule shows it: a policy captured under
    // the default field id is resolved onto the firm's field by its key.
    const keyedStructure = tableStructure.map((field) => ({
      id: field.id,
      keyId: typeof field.keyId === 'string' ? field.keyId : undefined,
    }));
    const isBusiness = (policy: PolicyRecord) =>
      !!purposeField &&
      isBusinessPurpose(
        normalizePolicyDataForStructure(policy.data || {}, keyedStructure)[purposeField.id],
      );
    const businessPolicies = policies.filter(isBusiness);
    if (businessPolicies.length > 0) {
      const personalPolicies = policies.filter((policy) => !isBusiness(policy));
      const shared = {
        structure: tableStructure,
        amountsHeading: 'Benefits',
        clientId,
        onEdit: handleEditPolicy,
        onArchive: setArchivingPolicy,
        onReinstate: handleReinstatePolicy,
        onDelete: setDeletingPolicy,
        onRefreshFromProvider: handleRefreshPolicy,
        canRefreshPolicy,
        refreshingPolicyId,
        formatFieldValue,
      };
      return (
        <div className="space-y-6">
          {personalPolicies.length > 0 && (
            <PolicyTable
              {...shared}
              title="Personal cover"
              subtitle="Pays the client's beneficiaries"
              policies={personalPolicies}
            />
          )}
          <PolicyTable
            {...shared}
            title="Business cover"
            subtitle="Pays a business, a partner or a creditor"
            tone="slate"
            policies={businessPolicies}
          />
        </div>
      );
    }
  }

  // Default single table for other categories
  return (
    <PolicyTable
      // The category's one group sits under the card's own "Policies" heading.
      title=""
      policies={policies}
      structure={tableStructure}
      amountsHeading={categoryId === 'risk_planning' ? 'Benefits' : 'Values'}
      clientId={clientId}
      onEdit={handleEditPolicy}
      onArchive={setArchivingPolicy}
      onReinstate={handleReinstatePolicy}
      onDelete={setDeletingPolicy}
      onRefreshFromProvider={handleRefreshPolicy}
      canRefreshPolicy={canRefreshPolicy}
      refreshingPolicyId={refreshingPolicyId}
      formatFieldValue={formatFieldValue}
    />
  );
}
