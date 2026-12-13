/**
 * The policies of one product group on a client's category page.
 *
 * The approved layout (owner, 2026-12-13, "Direction 1"):
 *
 * - a banded heading for the group (Pre-retirement, Risk benefits, ...);
 * - a summary, once the group has more than one active policy: one row per
 *   policy, and a column for every field at least one of them holds. Amounts
 *   are right-aligned and totalled; everything else is a plain, untotalled
 *   column. Policy number, inception, beneficiaries and notes are not columns:
 *   they belong to the policy, not to a comparison;
 * - a schedule per policy, full width: a heading strip (provider logo, policy
 *   number, inception, where the values last came from, premium), then the
 *   amounts, the other details, and on the right the beneficiaries and notes.
 *
 * Every field of the product structure has a place. An absent value is never
 * shown as R0: the line is left out of the schedule and is a dash in the
 * summary.
 *
 * Business cover (owner, 2026-12-13): a risk policy whose purpose is business
 * cover is shown in a slate band of its own (`tone="slate"`), with its purpose
 * in the heading strip and a Purpose column in the summary, and its
 * beneficiaries read "Proceeds paid to". `renderPolicyTables` splits the
 * policies; a client with no business cover has no business band at all.
 */
import React, { useState } from 'react';
import { Button } from '../../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import {
  MoreHorizontal,
  Archive,
  Trash2,
  Target,
  CheckCircle,
  RotateCcw,
  RefreshCw,
  FileText,
  Sparkles,
} from 'lucide-react';
import { DsPill } from '../layout/page';
import { ProviderLogo } from '../../shared/ProviderLogo';
import { providerLogoForName } from '../../shared/assets/provider-logos';
import { PolicyDocumentViewer, type ViewerDocumentMeta } from './PolicyDocumentViewer';
import { normalizePolicyDataForStructure } from './policyFormModel';
import { formatPolicyDate } from './policyDate';
import { isBusinessPurpose, isPurposeField, purposeLabel } from './policyPurpose';

/** A policy record returned from the integrations API */
export interface PolicyRecord {
  id: string;
  categoryId?: string;
  data?: Record<string, unknown>;
  archived?: boolean;
  archiveReason?: string;
  [key: string]: unknown;
}

/** A schema field definition describing one value a policy can hold */
export interface SchemaField {
  id: string;
  label?: string;
  name?: string;
  type?: string;
  options?: string[];
  [key: string]: unknown;
}

/** Goal status linked to a policy */
export interface LinkedGoalStatus {
  name: string;
  status: string;
  targetAmount?: number;
  requiredMonthly?: number;
  targetDate?: string;
}

interface PolicyTableProps {
  title: string;
  policies: PolicyRecord[];
  structure: SchemaField[];
  clientId?: string;
  onEdit: (policy: PolicyRecord) => void;
  onArchive: (policy: PolicyRecord) => void;
  onReinstate?: (policy: PolicyRecord) => void;
  onDelete: (policy: PolicyRecord) => void;
  /**
   * Refresh THIS policy's values from the provider portal. Optional so the
   * schedule still renders for categories where portal automation does not apply.
   */
  onRefreshFromProvider?: (policy: PolicyRecord) => void;
  /**
   * Whether THIS policy can be refreshed. Legacy records carry a parent
   * category the portal cannot run for, so offering them the control would
   * only ever produce an error.
   */
  canRefreshPolicy?: (policy: PolicyRecord) => boolean;
  /** Id of the policy whose refresh is currently being queued, if any. */
  refreshingPolicyId?: string | null;
  formatFieldValue: (field: SchemaField, value: unknown) => React.ReactNode;
  /**
   * What the amounts are in this group: "Benefits" for cover, "Values"
   * otherwise. Cover also says how each benefit is paid.
   */
  amountsHeading?: string;
  linkedGoals?: Record<string, LinkedGoalStatus>;
  /** The band's colour: ink for a product group, slate for business cover. */
  tone?: 'ink' | 'slate';
  /** One line under the band's title, saying what sets the group apart. */
  subtitle?: string;
}

const fieldLabel = (field: SchemaField) => field.label || field.name || field.id;
const keyOf = (field: SchemaField) => String(field.keyId ?? '');

/**
 * Whether a field holds something worth a line. A benefit the policy does not
 * have is stored as empty or 0, and neither is shown.
 */
function hasFieldValue(field: SchemaField, value: unknown): boolean {
  if (value === null || value === undefined || value === '' || value === false) return false;
  if (field.type === 'currency') {
    const amount = Number(value);
    // Not a number: show what was captured instead of hiding it.
    return Number.isNaN(amount) || amount !== 0;
  }
  return true;
}

const isPolicyNumberField = (field: SchemaField) =>
  /policy_?number/i.test(keyOf(field)) ||
  /^policy\s*(number|no\.?|#)$/i.test(fieldLabel(field).trim());

const isInceptionField = (field: SchemaField) =>
  field.type === 'date_inception' ||
  /incept/i.test(keyOf(field)) ||
  /incept|commencement/i.test(fieldLabel(field));

const isBeneficiaryField = (field: SchemaField) => /beneficiar/i.test(fieldLabel(field));

const isNoteField = (field: SchemaField) =>
  field.type === 'long_text' && !isBeneficiaryField(field);

/** The amount a policy is known by at a glance: what it costs each month. */
const isHeadlineField = (field: SchemaField) =>
  field.type === 'currency' &&
  /^(monthly\s+)?(premium|contribution)s?$/i.test(fieldLabel(field).trim());

const isWaitingPeriodField = (field: SchemaField) => /waiting/i.test(fieldLabel(field));

/** Income benefits pay monthly; every other benefit is a lump sum. */
const isIncomeBenefit = (field: SchemaField) =>
  /\bicb\b|income/i.test(fieldLabel(field)) || /income/i.test(keyOf(field));

/**
 * An amount whose label says nothing about the benefit ("Cover Amount", "Sum
 * Assured"), so how it pays out depends on the policy's benefit type.
 */
const isGenericCoverField = (field: SchemaField) =>
  /^(cover|sum assured|benefit)( amount)?$/i.test(fieldLabel(field).trim());

const isBenefitTypeField = (field: SchemaField) =>
  /^(benefit|cover) type$|^type of (benefit|cover)$/i.test(fieldLabel(field).trim());

/** "1 - Month" as captured from the dropdown, read as "1 month". */
function plainPeriod(value: string): string {
  return value
    .replace(/\s*-\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** A heading of three words or more on two balanced lines, so a column stays narrow. */
function twoLineLabel(label: string): React.ReactNode {
  const words = label.split(/\s+/);
  if (words.length < 3) return label;
  let cut = 1;
  let best = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
    if (diff < best) {
      best = diff;
      cut = i;
    }
  }
  return (
    <>
      {words.slice(0, cut).join(' ')}
      <br />
      {words.slice(cut).join(' ')}
    </>
  );
}

const SOURCE_LABEL: Record<string, string> = {
  portal: 'Provider portal',
  document: 'Policy document',
  portfolio_table: 'Portfolio table',
};

/** Where this policy's values last came from, and when, in a few words. */
function describeLastUpdate(policy: PolicyRecord): string {
  const history = (policy as Record<string, unknown>).integrationSyncHistory as
    Array<{ publishedAt?: string; source?: string }> | undefined;
  const latest = Array.isArray(history) && history.length > 0 ? history[history.length - 1] : null;
  const when = latest?.publishedAt ? new Date(latest.publishedAt) : null;
  if (latest && when && !Number.isNaN(when.getTime())) {
    const source = SOURCE_LABEL[latest.source ?? ''] ?? 'Spreadsheet';
    return `${source}, ${formatPolicyDate(when)}`;
  }
  const extraction = (policy as Record<string, unknown>).extraction as
    { status?: string } | undefined;
  if (extraction?.status === 'completed') return 'Read from the policy document';
  return 'Entered by hand';
}

/** What the linked goal says about one of the policy's values (Investments). */
function goalHint(field: SchemaField, linkedGoal: LinkedGoalStatus | undefined) {
  if (!linkedGoal) return null;
  const label = field.label || field.name || '';

  // Maturity value (the goal's target amount)
  if (
    field.keyId === 'invest_maturity_value' ||
    field.id === 'invest_maturity_value' ||
    label === 'Estimated Maturity Value' ||
    label === 'Est Maturity Value'
  ) {
    return (
      <span className="ds-meta">
        Goal:{' '}
        <span className="font-semibold text-blue-700">
          R{Number(linkedGoal.targetAmount).toLocaleString()}
        </span>
      </span>
    );
  }
  // Maturity date (the goal's date)
  if (
    (field.keyId === 'invest_maturity_date' ||
      field.id === 'invest_maturity_date' ||
      label === 'Maturity Date') &&
    linkedGoal.targetDate
  ) {
    return (
      <span className="ds-meta">
        Goal:{' '}
        <span className="font-semibold text-blue-700">
          {new Date(linkedGoal.targetDate).toLocaleDateString()}
        </span>
      </span>
    );
  }
  // Premium (the contribution the goal needs)
  if (
    field.keyId === 'invest_monthly_contribution' ||
    field.id === 'invest_premium' ||
    label === 'Premium'
  ) {
    return (linkedGoal.requiredMonthly ?? 0) > 0 ? (
      <span className="inline-block rounded border border-red-100 bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-700">
        +{Math.round(linkedGoal.requiredMonthly ?? 0).toLocaleString()} /pm req
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700">
        <CheckCircle className="h-3 w-3" aria-hidden="true" /> On Track
      </span>
    );
  }
  return null;
}

/** The provider's logo where the registry has one, otherwise its name. */
function ProviderMark({ name, size }: { name: string; size: 'strip' | 'summary' }) {
  const src = providerLogoForName(name);
  if (!src) {
    return (
      <span className="whitespace-nowrap text-sm font-semibold text-nw-ink" data-provider-name="">
        {name}
      </span>
    );
  }
  // The bundled logos are 2:1 with clear space around the mark, so the image
  // box is taller than the slot and the mark itself sits at the slot's height.
  return size === 'strip' ? (
    <ProviderLogo
      src={src}
      alt={name}
      width={136}
      height={68}
      className="-my-3 h-[68px] w-[136px] object-contain object-left"
    />
  ) : (
    <ProviderLogo
      src={src}
      alt={name}
      width={112}
      height={56}
      className="-my-3.5 h-14 w-28 object-contain object-left"
    />
  );
}

/** A business purpose, as a quiet slate tag. */
function PurposeTag({ purpose }: { purpose: string }) {
  return (
    <span className="inline-flex whitespace-nowrap rounded border border-nw-biz-line bg-nw-biz-tint px-2 py-0.5 text-xs font-semibold text-nw-biz">
      {purpose}
    </span>
  );
}

export function PolicyTable({
  title,
  policies,
  structure,
  clientId,
  onEdit,
  onArchive,
  onReinstate,
  onDelete,
  onRefreshFromProvider,
  canRefreshPolicy,
  refreshingPolicyId,
  formatFieldValue,
  amountsHeading = 'Values',
  linkedGoals,
  tone = 'ink',
  subtitle,
}: PolicyTableProps) {
  // Document viewer state — declared before the early return below so the hooks
  // always run in the same order every render (rules-of-hooks).
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerPolicy, setViewerPolicy] = useState<{
    policyId: string;
    providerName: string;
    documentMeta: ViewerDocumentMeta | null;
  } | null>(null);

  if (!policies || policies.length === 0) return null;

  const handleViewDocument = (policy: PolicyRecord) => {
    const doc = (policy as Record<string, unknown>).document as ViewerDocumentMeta | undefined;
    setViewerPolicy({
      policyId: policy.id,
      providerName: (policy.providerName as string) || 'Unknown',
      documentMeta: doc
        ? {
            fileName: doc.fileName,
            fileSize: doc.fileSize,
            documentType: doc.documentType,
            uploadDate: doc.uploadDate,
          }
        : null,
    });
    setViewerOpen(true);
  };

  // Child schemas (ret_pre_*, inv_vol_*) do not contain the retired parent
  // field ids (ret_3, inv_6, ...). Resolve those onto the fields being shown
  // so a legacy policy does not render as an empty schedule.
  const displayDataByPolicyId = new Map(
    policies.map((policy) => [
      policy.id,
      normalizePolicyDataForStructure(
        policy.data || {},
        structure.map((field) => ({
          id: field.id,
          keyId: typeof field.keyId === 'string' ? field.keyId : undefined,
        })),
      ),
    ]),
  );
  const valueOf = (policy: PolicyRecord, field: SchemaField) =>
    displayDataByPolicyId.get(policy.id)?.[field.id];
  const shown = (policy: PolicyRecord, field: SchemaField) => {
    const value = valueOf(policy, field);
    return hasFieldValue(field, value) ? formatFieldValue(field, value) : '–';
  };

  const isCover = amountsHeading === 'Benefits';
  const numberField = structure.find(isPolicyNumberField);
  const inceptionField = structure.find(isInceptionField);
  const headlineField = structure.find(isHeadlineField);
  const beneficiaryFields = structure.filter(isBeneficiaryField);
  const noteFields = structure.filter(isNoteField);
  const purposeField = structure.find((field) => isPurposeField(field));
  const waitingField = isCover ? structure.find(isWaitingPeriodField) : undefined;
  // Everything else: the amounts and the details of a policy.
  const restFields = structure.filter(
    (field) =>
      field !== numberField &&
      field !== inceptionField &&
      field !== purposeField &&
      !beneficiaryFields.includes(field) &&
      !noteFields.includes(field),
  );
  const amountFields = restFields.filter(
    (field) => field.type === 'currency' && field !== headlineField,
  );
  const detailFields = restFields.filter(
    (field) => field.type !== 'currency' && field !== waitingField,
  );

  // The purpose is said only where it sets a policy apart: business cover.
  const businessPurposeOf = (policy: PolicyRecord) => {
    const value = purposeField ? valueOf(policy, purposeField) : undefined;
    return isBusinessPurpose(value) ? purposeLabel(value) : '';
  };

  const policyNumberOf = (policy: PolicyRecord) => {
    const value = numberField ? valueOf(policy, numberField) : undefined;
    return value === null || value === undefined ? '' : String(value);
  };

  // The summary: the active policies side by side, one column per field that
  // at least one of them holds. One policy is its own summary.
  const activePolicies = policies.filter((policy) => !policy.archived);
  const summaryFields = restFields.filter((field) =>
    activePolicies.some((policy) => hasFieldValue(field, valueOf(policy, field))),
  );
  const showSummary = activePolicies.length > 1 && summaryFields.length > 0;
  const summaryHasPurpose = activePolicies.some((policy) => businessPurposeOf(policy) !== '');
  const totalOf = (field: SchemaField) =>
    activePolicies.reduce((sum, policy) => {
      const amount = Number(valueOf(policy, field));
      return Number.isFinite(amount) ? sum + amount : sum;
    }, 0);

  const benefitTypeField = structure.find(isBenefitTypeField);
  const monthly = (policy: PolicyRecord, field: SchemaField) => {
    const wait = waitingField ? valueOf(policy, waitingField) : undefined;
    return hasFieldValue(waitingField ?? field, wait)
      ? `Monthly, after ${plainPeriod(String(wait))}`
      : 'Monthly';
  };
  const paidAs = (policy: PolicyRecord, field: SchemaField) => {
    if (isIncomeBenefit(field)) return monthly(policy, field);
    if (!isGenericCoverField(field)) return 'Lump sum';
    // A generic amount: the benefit type says how it pays, and when it does
    // not say clearly (no type, or "Group Disability", which can be either),
    // the schedule does not guess.
    const type = benefitTypeField ? String(valueOf(policy, benefitTypeField) ?? '') : '';
    if (/income|\bicb\b/i.test(type)) return monthly(policy, field);
    if (/life|funeral|death|lump/i.test(type)) return 'Lump sum';
    return '—';
  };

  const slate = tone === 'slate';
  const totalRule = slate ? 'border-nw-biz' : 'border-nw-ink';

  const groups = (
    <div className="space-y-4">
      {showSummary && (
        <div className="overflow-x-auto rounded-md border border-nw-line">
          <table
            aria-label={title ? `${title} summary` : 'Policy summary'}
            className="w-full border-separate border-spacing-0 text-[13px]"
          >
            <thead>
              <tr>
                <th
                  scope="col"
                  className="w-px whitespace-nowrap border-b border-nw-line bg-nw-paper py-2.5 pl-4 pr-3 text-left align-bottom text-xs font-semibold text-nw-text-2"
                >
                  Policy
                </th>
                {summaryHasPurpose && (
                  <th
                    scope="col"
                    className="whitespace-nowrap border-b border-nw-line bg-nw-paper px-3 py-2.5 pl-6 text-left align-bottom text-xs font-semibold text-nw-text-2"
                  >
                    Purpose
                  </th>
                )}
                {summaryFields.map((field) => (
                  <th
                    key={field.id}
                    scope="col"
                    className={`whitespace-nowrap border-b border-nw-line bg-nw-paper px-3 py-2.5 align-bottom text-xs font-semibold leading-[15px] text-nw-text-2 last:pr-4 ${
                      field.type === 'currency' ? 'text-right' : 'pl-6 text-left'
                    }`}
                  >
                    {twoLineLabel(fieldLabel(field))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activePolicies.map((policy) => (
                <tr key={policy.id}>
                  <td className="whitespace-nowrap border-b border-nw-line-soft py-2.5 pl-4 pr-3 align-middle">
                    <div className="flex min-w-[132px] flex-col items-start gap-0.5">
                      <ProviderMark name={String(policy.providerName ?? '')} size="summary" />
                      {policyNumberOf(policy) && (
                        <span className="text-xs tabular-nums text-nw-text-2">
                          {policyNumberOf(policy)}
                        </span>
                      )}
                    </div>
                  </td>
                  {summaryHasPurpose && (
                    <td className="whitespace-nowrap border-b border-nw-line-soft px-3 py-2.5 pl-6 text-left align-middle">
                      {businessPurposeOf(policy) ? (
                        <PurposeTag purpose={businessPurposeOf(policy)} />
                      ) : (
                        <span className="text-nw-muted">–</span>
                      )}
                    </td>
                  )}
                  {summaryFields.map((field) => {
                    const money = field.type === 'currency';
                    const freeText = field.type === 'text';
                    return (
                      <td
                        key={field.id}
                        className={`border-b border-nw-line-soft px-3 py-2.5 align-middle tabular-nums last:pr-4 ${
                          money
                            ? 'whitespace-nowrap text-right'
                            : freeText
                              ? 'min-w-[176px] pl-6 text-left'
                              : 'whitespace-nowrap pl-6 text-left'
                        }`}
                      >
                        {hasFieldValue(field, valueOf(policy, field)) ? (
                          formatFieldValue(field, valueOf(policy, field))
                        ) : (
                          <span className="text-nw-muted">–</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td className={`border-t-2 ${totalRule} bg-nw-paper-3 py-3 pl-4 pr-3`}>Total</td>
                {summaryHasPurpose && <td className={`border-t-2 ${totalRule} bg-nw-paper-3`} />}
                {summaryFields.map((field) => (
                  <td
                    key={field.id}
                    className={`whitespace-nowrap border-t-2 ${totalRule} bg-nw-paper-3 px-3 py-3 text-right tabular-nums last:pr-4`}
                  >
                    {field.type === 'currency' ? formatFieldValue(field, totalOf(field)) : null}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {policies.map((policy) => {
        const linkedGoal = linkedGoals?.[policy.id];
        const provider = String(policy.providerName ?? '');
        const policyNumber = policyNumberOf(policy);
        // A line the linked goal has something to say about stays, value or no
        // value: an investment with no premium can still need one for its goal.
        const held = (fields: SchemaField[]) =>
          fields.filter(
            (field) =>
              hasFieldValue(field, valueOf(policy, field)) || goalHint(field, linkedGoal) !== null,
          );
        const amounts = held(amountFields);
        const details = held(detailFields);
        const notes = noteFields.filter((field) => hasFieldValue(field, valueOf(policy, field)));
        const beneficiaries = beneficiaryFields.filter((field) =>
          hasFieldValue(field, valueOf(policy, field)),
        );
        // The beneficiaries have a place whenever the product records them, so
        // a policy without any says so instead of saying nothing.
        const hasRight = beneficiaryFields.length > 0 || notes.length > 0;
        const zones = [amounts.length > 0, details.length > 0, hasRight];
        const zoneCount = zones.filter(Boolean).length;
        // Details read down in columns when they have the room: one column
        // beside amounts and the right-hand side, two beside the right-hand
        // side alone, three when they are the whole body.
        const detailColumns = zoneCount === 3 ? 1 : zones[2] ? 2 : zones[0] ? 1 : 3;
        const bodyColumns =
          zoneCount === 3
            ? 'lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.1fr)]'
            : zones[1] && zones[2]
              ? 'lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]'
              : zones[0] && zones[2]
                ? 'lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'
                : zones[0] && zones[1]
                  ? 'lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]'
                  : '';
        const headline = headlineField ? valueOf(policy, headlineField) : undefined;
        const purpose = businessPurposeOf(policy);
        const hasDocument = !!(policy as Record<string, unknown>).document && !policy.archived;
        const extracted =
          ((policy as Record<string, unknown>).extraction as { status?: string } | undefined)
            ?.status === 'completed' && !policy.archived;

        return (
          <article
            key={policy.id}
            aria-label={[provider, policyNumber].filter(Boolean).join(' ') || 'Policy'}
            className={`overflow-hidden rounded-md border border-nw-line ${policy.archived ? 'bg-gray-50/80' : 'bg-white'}`}
          >
            {/* The heading strip: who, which policy, since when, how current, what it costs. */}
            <header
              className={`flex flex-col border-b border-nw-line bg-nw-paper lg:grid lg:items-center ${
                purpose
                  ? 'lg:grid-cols-[172px_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)_auto]'
                  : 'lg:grid-cols-[172px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)_auto]'
              }`}
            >
              <div className="flex items-center justify-between gap-3 px-4 py-3 lg:contents">
                <div
                  className={`flex h-10 min-w-0 items-center lg:px-4 ${policy.archived ? 'opacity-60' : ''}`}
                >
                  <ProviderMark name={provider} size="strip" />
                </div>
                <div className="flex shrink-0 items-center gap-1 lg:order-last lg:px-2.5">
                  {!policy.archived && (
                    <Button variant="outline" size="sm" onClick={() => onEdit(policy)}>
                      Edit
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label="More policy actions">
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {!policy.archived &&
                        onRefreshFromProvider &&
                        (!canRefreshPolicy || canRefreshPolicy(policy)) && (
                          <DropdownMenuItem
                            onClick={() => {
                              if (refreshingPolicyId !== policy.id) onRefreshFromProvider(policy);
                            }}
                            disabled={refreshingPolicyId === policy.id}
                          >
                            <RefreshCw
                              className={`mr-2 h-4 w-4 ${refreshingPolicyId === policy.id ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            Refresh from provider
                          </DropdownMenuItem>
                        )}
                      {!policy.archived && (
                        <DropdownMenuItem onClick={() => onArchive(policy)}>
                          <Archive className="mr-2 h-4 w-4" aria-hidden="true" />
                          Archive
                        </DropdownMenuItem>
                      )}
                      {policy.archived && onReinstate && (
                        <DropdownMenuItem onClick={() => onReinstate(policy)}>
                          <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
                          Reinstate
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-red-700 focus:text-red-700"
                        onClick={() => onDelete(policy)}
                      >
                        <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                        Delete permanently
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <dl
                className={`grid grid-cols-2 border-t border-nw-line lg:contents ${policy.archived ? 'text-gray-500' : ''}`}
              >
                <div className="min-w-0 px-4 py-3 lg:border-l lg:border-nw-line">
                  <dt className="ds-lbl">Policy number</dt>
                  <dd className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold tabular-nums">
                    <span className={`truncate ${policy.archived ? 'line-through' : ''}`}>
                      {policyNumber || '–'}
                    </span>
                    {hasDocument && (
                      <button
                        type="button"
                        onClick={() => clientId && handleViewDocument(policy)}
                        title="View policy document"
                        aria-label="View policy document"
                        className="shrink-0 cursor-pointer rounded transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                      >
                        <FileText
                          className="h-3.5 w-3.5 text-purple-500 hover:text-purple-700"
                          aria-hidden="true"
                        />
                      </button>
                    )}
                    {extracted && (
                      <span title="AI data extracted" className="shrink-0">
                        <Sparkles className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                      </span>
                    )}
                  </dd>
                </div>
                {purpose && (
                  <div className="min-w-0 border-l border-nw-line px-4 py-3">
                    <dt className="ds-lbl">
                      {purposeField ? fieldLabel(purposeField) : 'Purpose'}
                    </dt>
                    <dd className="mt-1">
                      <PurposeTag purpose={purpose} />
                    </dd>
                  </div>
                )}
                <div
                  className={`min-w-0 border-nw-line px-4 py-3 ${purpose ? 'border-t lg:border-l lg:border-t-0' : 'border-l'}`}
                >
                  <dt className="ds-lbl">Inception</dt>
                  <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums">
                    {inceptionField ? shown(policy, inceptionField) : '–'}
                  </dd>
                </div>
                <div
                  className={`min-w-0 border-t border-nw-line px-4 py-3 lg:border-l lg:border-t-0 ${
                    purpose ? 'border-l' : ''
                  } ${headlineField ? '' : purpose ? 'lg:col-span-2' : 'col-span-2 lg:col-span-2'}`}
                >
                  <dt className="ds-lbl">Last updated</dt>
                  <dd className="mt-0.5 text-sm font-semibold">{describeLastUpdate(policy)}</dd>
                </div>
                {headlineField && (
                  <div
                    className={`min-w-0 border-t border-nw-line px-4 py-3 lg:border-l lg:border-t-0 ${
                      purpose ? 'col-span-2 lg:col-span-1' : 'border-l'
                    }`}
                  >
                    <dt className="ds-lbl">{fieldLabel(headlineField)}</dt>
                    <dd className="mt-0.5 flex flex-col items-start text-base font-semibold tabular-nums">
                      {hasFieldValue(headlineField, headline) ? (
                        formatFieldValue(headlineField, headline)
                      ) : (
                        <span className="text-nw-muted">–</span>
                      )}
                      {goalHint(headlineField, linkedGoal)}
                    </dd>
                  </div>
                )}
              </dl>
            </header>

            {(linkedGoal || policy.archived) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-nw-line-soft px-4 py-2">
                {linkedGoal && (
                  <span className="ds-meta flex items-center gap-1.5">
                    <Target
                      className={`h-3 w-3 ${
                        linkedGoal.status === 'On Track'
                          ? 'text-green-600'
                          : linkedGoal.status === 'At Risk'
                            ? 'text-yellow-600'
                            : 'text-red-600'
                      }`}
                      aria-hidden="true"
                    />
                    Linked: {linkedGoal.name}
                  </span>
                )}
                {policy.archived && (
                  <DsPill tone="warn" className="w-fit">
                    Archived: {String(policy.archivedReason ?? '')}
                  </DsPill>
                )}
              </div>
            )}

            {zoneCount > 0 && (
              <div
                className={`grid grid-cols-1 ${bodyColumns} ${policy.archived ? 'text-gray-500' : ''}`}
              >
                {amounts.length > 0 && (
                  <section className="min-w-0 px-4 pb-3 pt-1.5">
                    <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
                      <thead>
                        <tr>
                          <th
                            scope="col"
                            className="w-[42%] border-b border-nw-line pb-2 pt-2.5 text-left text-xs font-semibold text-nw-text-2"
                          >
                            {isCover ? 'Benefit' : 'Value'}
                          </th>
                          <th
                            scope="col"
                            className="border-b border-nw-line pb-2 pt-2.5 text-right text-xs font-semibold text-nw-text-2"
                          >
                            {isCover ? 'Cover' : 'Amount'}
                          </th>
                          {isCover && (
                            <th
                              scope="col"
                              className="border-b border-nw-line pb-2 pl-6 pt-2.5 text-left text-xs font-semibold text-nw-text-2"
                            >
                              Paid as
                            </th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {amounts.map((field) => (
                          <tr key={field.id} className="[&:last-child>td]:border-b-0">
                            <td className="border-b border-nw-line-soft py-2 text-nw-text-2">
                              {fieldLabel(field)}
                            </td>
                            <td className="border-b border-nw-line-soft py-2 text-right font-semibold tabular-nums text-nw-ink">
                              <span className="flex flex-col items-end whitespace-nowrap">
                                {shown(policy, field)}
                                {goalHint(field, linkedGoal)}
                              </span>
                            </td>
                            {isCover && (
                              <td className="border-b border-nw-line-soft py-2 pl-6 text-nw-text-2">
                                {paidAs(policy, field)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                )}

                {details.length > 0 && (
                  <section
                    className={`min-w-0 px-4 pb-3 pt-1.5 ${amounts.length > 0 ? 'border-t border-nw-line-soft lg:border-l lg:border-t-0' : ''}`}
                  >
                    <h5 className="border-b border-nw-line pb-2 pt-2.5 text-xs font-semibold text-nw-text-2">
                      Details
                    </h5>
                    <dl
                      className={`grid grid-cols-1 gap-x-10 ${
                        detailColumns === 3
                          ? 'lg:grid-cols-3'
                          : detailColumns === 2
                            ? 'lg:grid-cols-2'
                            : ''
                      }`}
                    >
                      {details.map((field) => (
                        <div
                          key={field.id}
                          className="flex items-baseline justify-between gap-4 border-b border-nw-line-soft py-2 text-sm last:border-b-0"
                        >
                          <dt className="text-nw-text-2">{fieldLabel(field)}</dt>
                          <dd className="flex min-w-0 flex-col items-end break-words text-right font-medium tabular-nums text-nw-ink">
                            {shown(policy, field)}
                            {goalHint(field, linkedGoal)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {hasRight && (
                  <section
                    className={`min-w-0 space-y-3 px-4 pb-3 pt-1.5 ${
                      zones[0] || zones[1]
                        ? 'border-t border-nw-line-soft lg:border-l lg:border-t-0'
                        : ''
                    }`}
                  >
                    {beneficiaryFields.length > 0 && (
                      <div>
                        <h5 className="border-b border-nw-line pb-2 pt-2.5 text-xs font-semibold text-nw-text-2">
                          {purpose ? 'Proceeds paid to' : 'Beneficiaries'}
                        </h5>
                        {beneficiaries.length > 0 ? (
                          beneficiaries.map((field) => (
                            <p
                              key={field.id}
                              className="whitespace-pre-line break-words pt-2 text-sm text-nw-ink"
                            >
                              {formatFieldValue(field, valueOf(policy, field))}
                            </p>
                          ))
                        ) : (
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm font-semibold text-amber-800">
                            <span>No beneficiaries captured</span>
                            {!policy.archived && (
                              <Button variant="outline" size="sm" onClick={() => onEdit(policy)}>
                                Add beneficiaries
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {notes.map((field) => (
                      <div key={field.id}>
                        <h5
                          className={
                            beneficiaryFields.length > 0
                              ? 'ds-lbl mb-1'
                              : 'border-b border-nw-line pb-2 pt-2.5 text-xs font-semibold text-nw-text-2'
                          }
                        >
                          {fieldLabel(field)}
                        </h5>
                        <p
                          className={`whitespace-pre-line break-words text-sm text-nw-text ${beneficiaryFields.length > 0 ? '' : 'pt-2'}`}
                        >
                          {formatFieldValue(field, valueOf(policy, field))}
                        </p>
                      </div>
                    ))}
                  </section>
                )}
              </div>
            )}
          </article>
        );
      })}

      {viewerOpen && viewerPolicy && clientId && (
        <PolicyDocumentViewer
          open={viewerOpen}
          onOpenChange={setViewerOpen}
          policyId={viewerPolicy.policyId}
          clientId={clientId}
          providerName={viewerPolicy.providerName}
          documentMeta={viewerPolicy.documentMeta}
        />
      )}
    </div>
  );

  // A category with one group sits under the card's own "Policies" heading;
  // a category with several (pre- and post-retirement, say) bands each one.
  if (!title) return groups;
  return (
    <section
      aria-label={title}
      className="overflow-hidden rounded-lg border border-nw-line bg-white"
    >
      <header
        className={`flex min-h-[52px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3 text-white ${
          slate ? 'bg-nw-biz' : 'bg-nw-ink'
        }`}
      >
        <h4 className="flex items-center gap-2.5 text-[17px] font-semibold leading-6">
          {title}
          <span className="rounded bg-white/20 px-1.5 text-xs font-semibold leading-5">
            {policies.length} {policies.length === 1 ? 'policy' : 'policies'}
          </span>
        </h4>
        {subtitle && <p className="text-[13px] text-white/80">{subtitle}</p>}
      </header>
      <div className="p-4 sm:p-5">{groups}</div>
    </section>
  );
}
