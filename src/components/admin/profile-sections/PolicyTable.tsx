/**
 * The policies of one product group on a client's category page.
 *
 * It used to be one wide table: a row per policy and a column per schema
 * field, so a policy without a benefit still showed the column as "R0", the
 * table ran off the side of the page, and notes were squeezed into a cell.
 * Now (owner, 2026-12-12) it is two things that both fit the page:
 *
 * - a summary, when the group has more than one policy: one row per policy,
 *   one column per amount that at least one policy holds, and the totals;
 * - a schedule per policy: only the fields that policy has a value for, as
 *   amounts, details and notes, with its document, provenance and actions.
 *
 * An absent value is never shown as R0: the line is left out of the schedule
 * and is a dash in the summary.
 */
import React, { useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableFooter,
} from '../../ui/table';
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
  Building2,
  Target,
  CheckCircle,
  RotateCcw,
  RefreshCw,
  FileText,
  Sparkles,
} from 'lucide-react';
import { DsPill } from '../layout/page';
import { PolicyDocumentViewer, type ViewerDocumentMeta } from './PolicyDocumentViewer';
import { normalizePolicyDataForStructure } from './policyFormModel';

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
  /** What the amounts are in this group: "Benefits" for cover, "Values" otherwise. */
  amountsHeading?: string;
  linkedGoals?: Record<string, LinkedGoalStatus>;
}

const fieldLabel = (field: SchemaField) => field.label || field.name || field.id;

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
  /policy_?number/i.test(String(field.keyId ?? '')) ||
  /^policy\s*(number|no\.?|#)$/i.test(fieldLabel(field).trim());

/** Plain-language provenance for the most recent automated change, if any. */
function describeLastSync(policy: PolicyRecord): string | null {
  const history = (policy as Record<string, unknown>).integrationSyncHistory as
    Array<{ publishedAt?: string; source?: string }> | undefined;
  const latest = Array.isArray(history) && history.length > 0 ? history[history.length - 1] : null;
  if (!latest?.publishedAt) return null;

  const when = new Date(latest.publishedAt);
  if (Number.isNaN(when.getTime())) return null;

  const sourceLabel =
    latest.source === 'portal'
      ? 'provider portal'
      : latest.source === 'document'
        ? 'policy document'
        : latest.source === 'portfolio_table'
          ? 'portfolio table'
          : 'spreadsheet';

  return `Updated from the ${sourceLabel} on ${when.toLocaleDateString('en-ZA', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })}`;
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

  const numberField = structure.find(isPolicyNumberField);
  const policyNumberOf = (policy: PolicyRecord) => {
    const value = numberField ? valueOf(policy, numberField) : undefined;
    return value === null || value === undefined ? '' : String(value);
  };
  const amountFields = structure.filter((field) => field.type === 'currency');
  const noteFields = structure.filter((field) => field.type === 'long_text');
  const detailFields = structure.filter(
    (field) => field.type !== 'currency' && field.type !== 'long_text' && field !== numberField,
  );

  // The summary: the active policies side by side, one column per amount that
  // at least one of them holds. One policy is its own summary.
  const activePolicies = policies.filter((policy) => !policy.archived);
  const summaryFields = amountFields.filter((field) =>
    activePolicies.some((policy) => hasFieldValue(field, valueOf(policy, field))),
  );
  const showSummary = activePolicies.length > 1 && summaryFields.length > 0;
  const totalOf = (field: SchemaField) =>
    activePolicies.reduce((sum, policy) => {
      const amount = Number(valueOf(policy, field));
      return Number.isFinite(amount) ? sum + amount : sum;
    }, 0);

  return (
    <div className="mt-6 space-y-3 first:mt-0">
      {title && <h4 className="text-sm font-semibold text-nw-ink">{title}</h4>}

      {showSummary && (
        <div className="overflow-hidden rounded-md border">
          <div className="overflow-x-auto">
            <Table aria-label={title ? `${title} summary` : 'Policy summary'}>
              <TableHeader>
                <TableRow>
                  <TableHead className="min-w-[180px]">Policy</TableHead>
                  {summaryFields.map((field) => (
                    <TableHead key={field.id} className="whitespace-nowrap text-right">
                      {fieldLabel(field)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {activePolicies.map((policy) => (
                  <TableRow key={policy.id}>
                    <TableCell>
                      <span className="font-medium text-nw-ink">
                        {String(policy.providerName ?? '')}
                      </span>
                      {policyNumberOf(policy) && (
                        <span className="ds-meta ml-2 tabular-nums">{policyNumberOf(policy)}</span>
                      )}
                    </TableCell>
                    {summaryFields.map((field) => {
                      const value = valueOf(policy, field);
                      return (
                        <TableCell
                          key={field.id}
                          className="whitespace-nowrap text-right tabular-nums"
                        >
                          {hasFieldValue(field, value) ? formatFieldValue(field, value) : '–'}
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow className="font-semibold">
                  <TableCell className="font-semibold">Total</TableCell>
                  {summaryFields.map((field) => (
                    <TableCell
                      key={field.id}
                      className="whitespace-nowrap text-right font-semibold tabular-nums"
                    >
                      {formatFieldValue(field, totalOf(field))}
                    </TableCell>
                  ))}
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </div>
      )}

      {policies.map((policy) => {
        const linkedGoal = linkedGoals?.[policy.id];
        const provider = String(policy.providerName ?? '');
        const policyNumber = policyNumberOf(policy);
        const lastSync = describeLastSync(policy);
        // A line the linked goal has something to say about stays, value or no
        // value: an investment with no premium can still need one for its goal.
        const held = (fields: SchemaField[]) =>
          fields.filter(
            (field) =>
              hasFieldValue(field, valueOf(policy, field)) || goalHint(field, linkedGoal) !== null,
          );
        const shown = (field: SchemaField) => {
          const value = valueOf(policy, field);
          return hasFieldValue(field, value) ? formatFieldValue(field, value) : '–';
        };
        const amounts = held(amountFields);
        const details = held(detailFields);
        const notes = held(noteFields);
        const sections = [amounts, details, notes].filter((fields) => fields.length > 0).length;

        return (
          <article
            key={policy.id}
            aria-label={[provider, policyNumber].filter(Boolean).join(' ') || 'Policy'}
            className={`overflow-hidden rounded-md border ${policy.archived ? 'bg-gray-50/80' : 'bg-white'}`}
          >
            <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b px-4 py-3">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Building2
                    className={`h-4 w-4 shrink-0 ${policy.archived ? 'text-gray-300' : 'text-gray-400'}`}
                    aria-hidden="true"
                  />
                  <span
                    className={`font-medium ${policy.archived ? 'text-gray-500 line-through' : 'text-nw-ink'}`}
                  >
                    {provider}
                  </span>
                  {policyNumber && <span className="ds-meta tabular-nums">{policyNumber}</span>}
                  {/* Document attachment indicator */}
                  {!!(policy as Record<string, unknown>).document && !policy.archived && (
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
                  {/* AI extraction indicator */}
                  {(
                    (policy as Record<string, unknown>).extraction as
                      { status?: string } | undefined
                  )?.status === 'completed' &&
                    !policy.archived && (
                      <span title="AI data extracted" className="shrink-0">
                        <Sparkles className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                      </span>
                    )}
                </div>

                {/* Where this policy's values last came from, and when: a value
                    is not shown without a hint of whether it was hand-typed
                    last year or refreshed from the provider this morning. */}
                {lastSync && <div className="ds-meta">{lastSync}</div>}

                {linkedGoal && (
                  <div className="ds-meta flex items-center gap-1.5">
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
                  </div>
                )}

                {policy.archived && (
                  <DsPill tone="warn" className="w-fit">
                    Archived: {String(policy.archivedReason ?? '')}
                  </DsPill>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {!policy.archived && (
                  <Button variant="ghost" size="sm" onClick={() => onEdit(policy)}>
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
            </header>

            {sections > 0 && (
              <div
                // Always three columns on a wide screen, so the same section sits
                // in the same place on every schedule, however few a policy has.
                className={`grid gap-x-10 gap-y-5 px-4 py-4 lg:grid-cols-3 ${policy.archived ? 'text-gray-500' : ''}`}
              >
                {amounts.length > 0 && (
                  <section className="min-w-0">
                    <h5 className="ds-lbl mb-1.5">{amountsHeading}</h5>
                    <dl className="divide-y">
                      {amounts.map((field) => (
                        <div
                          key={field.id}
                          className="flex items-baseline justify-between gap-4 py-1.5 text-sm"
                        >
                          <dt className="text-nw-text-2">{fieldLabel(field)}</dt>
                          <dd className="flex flex-col items-end text-right font-medium tabular-nums text-nw-ink">
                            {shown(field)}
                            {goalHint(field, linkedGoal)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {details.length > 0 && (
                  <section className="min-w-0">
                    <h5 className="ds-lbl mb-1.5">Details</h5>
                    <dl className="divide-y">
                      {details.map((field) => (
                        <div
                          key={field.id}
                          className="flex items-baseline justify-between gap-4 py-1.5 text-sm"
                        >
                          <dt className="text-nw-text-2">{fieldLabel(field)}</dt>
                          <dd className="flex min-w-0 flex-col items-end break-words text-right text-nw-ink">
                            {shown(field)}
                            {goalHint(field, linkedGoal)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {notes.length > 0 && (
                  <section className="min-w-0 space-y-3">
                    {notes.map((field) => (
                      <div key={field.id}>
                        <h5 className="ds-lbl mb-1.5">{fieldLabel(field)}</h5>
                        <p className="whitespace-pre-line break-words text-sm text-nw-ink">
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
}
