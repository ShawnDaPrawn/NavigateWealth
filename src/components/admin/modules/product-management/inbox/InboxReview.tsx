/**
 * One arrival under review (design PM-Review), opened from the Inbox at
 * `?tab=inbox&run=…`: each matched policy's changes, what is on record and
 * what arrived, ticked to accept; the rows nobody could match, to check; and
 * the two decisions. Accepting writes the ticked policies' changes (the
 * sync-run publish call); rejecting sets the whole run aside and writes
 * nothing.
 *
 * A statement read by AI says where each value was found ("Page 1"), lists
 * what was read with low confidence and held back, and opens the statement
 * itself. A statement whose policy was not found can only be rejected: add
 * the policy and upload it again.
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft } from 'lucide-react';

import { Checkbox } from '../../../../ui/checkbox';
import { DsButton, ErrorState, PageHeader, useBreadcrumbTrail } from '../../../layout/page';
import { structureName } from '../productStructures';
import { arrivedText } from '../providerPage';
import type { IntegrationSyncRow } from '../types';
import { toast } from 'sonner';
import { inboxApi } from './inboxApi';
import { openDocument } from '../../../../../utils/platform/openDocument';
import {
  checkReason,
  dayText,
  foundOn,
  howText,
  reviewRows,
  runTitle,
  valueText,
} from './inboxModel';
import { useInboxRun } from './useInbox';
import { StatementFunds } from './StatementFunds';
import { isFundHoldings } from '@/shared/funds/holdings';

const policies = (n: number) => `${n} ${n === 1 ? 'policy' : 'policies'}`;

function ChangeRow({
  row,
  ticked,
  disabled,
  onTick,
  pageOf,
}: {
  row: IntegrationSyncRow;
  ticked: boolean;
  disabled: boolean;
  onTick: (on: boolean) => void;
  /** Where a statement's value was found, for each field. */
  pageOf?: (fieldId: string) => string | null;
}) {
  return (
    <tr className="border-b border-nw-line-soft align-top last:border-b-0">
      <td className="w-10 py-3 pl-4">
        <Checkbox
          checked={ticked}
          disabled={disabled}
          onCheckedChange={(on) => onTick(on === true)}
          aria-label={`Accept the changes to ${row.policyNumber}`}
        />
      </td>
      <td className="px-4 py-3 font-medium text-nw-ink">{row.policyNumber}</td>
      <td className="px-4 py-3">
        <ul className="flex flex-col gap-1">
          {row.diffs.map((diff) => (
            <li key={diff.fieldId} className="flex flex-wrap gap-x-2">
              <span className="text-nw-text-2">{diff.fieldName}</span>
              <span className="tabular-nums text-nw-text-3 line-through">
                {valueText(diff.oldValue)}
              </span>
              <span className="tabular-nums text-nw-ink">{valueText(diff.newValue)}</span>
              {pageOf?.(diff.fieldId) && <span className="ds-meta">{pageOf(diff.fieldId)}</span>}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}

export function InboxReview({ runId, onBack }: { runId: string; onBack: () => void }) {
  const { run, loading, failed, error, accept, accepting, reject, rejecting } = useInboxRun(runId);
  const rows = useMemo(() => (run ? reviewRows(run) : null), [run]);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [confirmReject, setConfirmReject] = useState(false);
  const title = run
    ? run.source === 'statement'
      ? runTitle(run)
      : `${runTitle(run)} from ${run.providerName}`
    : 'Review';
  // The tab opens on the click, before the link arrives, or browsers block it.
  const openStatement = async () => {
    try {
      await openDocument(() => inboxApi.statementLink(runId), 'statement.pdf');
    } catch {
      toast.error('The statement could not be opened');
    }
  };
  useBreadcrumbTrail([{ label: 'Inbox', onClick: onBack }, { label: title }]);

  // A fresh run starts with every change ticked.
  useEffect(() => setUnticked(new Set()), [runId]);

  const back = (
    <button
      type="button"
      onClick={onBack}
      className="inline-flex w-fit items-center gap-1 rounded text-sm text-nw-text-2 hover:text-nw-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
    >
      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      Inbox
    </button>
  );

  if (failed) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <ErrorState
          title="Unable to load what arrived"
          details={(error as Error | null)?.message}
          onRetry={onBack}
          retryLabel="Back to the Inbox"
        />
      </div>
    );
  }
  if (loading || !run || !rows) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <p className="ds-meta">Loading</p>
      </div>
    );
  }

  const ticked = rows.ready.filter((row) => !unticked.has(row.id));
  const rejected = run.status === 'rejected';
  const statement = run.source === 'statement' ? run.statement : undefined;
  // A statement nobody has decided on can still be rejected when nothing in it
  // is ready: its policy was not found, or readings were held back.
  const heldBack = (statement?.held.length ?? 0) > 0;
  const undecidedStatement =
    run.source === 'statement' && rows.accepted === 0 && (rows.toCheck.length > 0 || heldBack);
  const decided = rejected || (rows.ready.length === 0 && !undecidedStatement);
  const description = statement
    ? `${run.providerName}, ${
        statement.statementDate ? `dated ${dayText(statement.statementDate)}` : 'no date on it'
      }, uploaded ${arrivedText(run.createdAt)} and read by AI`
    : `${structureName(run.categoryId)} · ${howText(run.source)} · arrived ${arrivedText(run.createdAt)}`;
  const tick = (id: string, on: boolean) =>
    setUnticked((current) => {
      const next = new Set(current);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-4">
      {back}
      <PageHeader
        title={title}
        description={description}
        actions={
          statement ? (
            <DsButton onClick={() => void openStatement()}>Open statement</DsButton>
          ) : undefined
        }
      />

      {rejected && (
        <p role="status" className="ds-card px-4 py-3 text-sm text-nw-text-2">
          Rejected {arrivedText(run.rejectedAt ?? run.updatedAt)}.{' '}
          {rows.accepted > 0
            ? 'The changes accepted before then stay on the policies; nothing else in it was written.'
            : 'Nothing in it was written to a policy.'}
        </p>
      )}
      {rows.accepted > 0 && (
        <p role="status" className="ds-card px-4 py-3 text-sm text-nw-text-2">
          Changes to {policies(rows.accepted)} accepted and written to the policies.
        </p>
      )}

      {rows.ready.length > 0 && (
        <section className="ds-card overflow-hidden" aria-labelledby="inbox-changes">
          <div className="border-b border-nw-line px-4 py-3">
            <h2 id="inbox-changes" className="text-sm font-semibold text-nw-ink">
              Changes to {policies(rows.ready.length)}
            </h2>
            <p className="ds-meta mt-0.5">
              {rejected
                ? 'On record, then what arrived. None of it was written.'
                : 'On record, then what arrived. Untick a policy to leave it as it is.'}
            </p>
          </div>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-nw-line">
                <th className="w-10 py-2 pl-4">
                  <span className="sr-only">Accept</span>
                </th>
                <th className="ds-lbl px-4 py-2 font-medium">Policy</th>
                <th className="ds-lbl px-4 py-2 font-medium">What changes</th>
              </tr>
            </thead>
            <tbody>
              {rows.ready.map((row) => (
                <ChangeRow
                  key={row.id}
                  row={row}
                  ticked={!rejected && !unticked.has(row.id)}
                  disabled={rejected || accepting}
                  onTick={(on) => tick(row.id, on)}
                  pageOf={statement ? (fieldId) => foundOn(run, fieldId) : undefined}
                />
              ))}
            </tbody>
          </table>
        </section>
      )}

      {rows.toCheck.length > 0 && (
        <section className="ds-card overflow-hidden" aria-labelledby="inbox-check">
          <div className="border-b border-nw-line px-4 py-3">
            <h2 id="inbox-check" className="text-sm font-semibold text-nw-ink">
              To check: {rows.toCheck.length}
            </h2>
            <p className="ds-meta mt-0.5">
              {statement
                ? 'The statement was not matched to a policy.'
                : 'These were not matched to a policy, so accepting leaves them out.'}
            </p>
          </div>
          <ul>
            {rows.toCheck.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap gap-x-3 border-b border-nw-line-soft px-4 py-3 text-sm last:border-b-0"
              >
                <span className="font-medium text-nw-ink">
                  {row.policyNumber || (statement ? 'The statement' : `Row ${row.rowNumber}`)}
                </span>
                <span className="text-amber-800">{checkReason(row)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {statement?.funds && statement.funds.length > 0 && (
        <StatementFunds
          funds={statement.funds}
          statementDate={statement.statementDate}
          onRecord={
            run.rows.flatMap((row) => row.diffs).find((diff) => isFundHoldings(diff.newValue))
              ?.oldValue
          }
          held={!!statement.fundsHeld}
        />
      )}

      {statement && statement.held.length > 0 && (
        <section className="ds-card overflow-hidden" aria-labelledby="inbox-held">
          <div className="border-b border-nw-line px-4 py-3">
            <h2 id="inbox-held" className="text-sm font-semibold text-nw-ink">
              Read with low confidence: {statement.held.length}
            </h2>
            <p className="ds-meta mt-0.5">
              Not proposed. Check the statement, and change the policy by hand if it is right.
            </p>
          </div>
          <ul>
            {statement.held.map((reading) => (
              <li
                key={reading.fieldId}
                className="flex flex-wrap gap-x-3 border-b border-nw-line-soft px-4 py-3 text-sm last:border-b-0"
              >
                <span className="text-nw-text-2">{reading.fieldName}</span>
                <span className="tabular-nums text-nw-ink">{reading.value}</span>
                {reading.page && <span className="ds-meta">Page {reading.page}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {rows.unchanged > 0 && (
        <p className="ds-meta">{policies(rows.unchanged)} read and unchanged.</p>
      )}

      {!decided && (
        <div className="ds-card flex flex-wrap items-center justify-end gap-3 px-4 py-3">
          {confirmReject ? (
            <>
              <p className="mr-auto text-sm text-nw-ink">
                {rows.accepted > 0
                  ? 'Reject the rest of it? Nothing more from it will be written to a policy.'
                  : 'Reject all of it? Nothing in it will be written to a policy.'}
              </p>
              <DsButton onClick={() => setConfirmReject(false)} disabled={rejecting}>
                Keep it
              </DsButton>
              <DsButton
                variant="primary"
                onClick={() => void reject().then(onBack, () => undefined)}
                disabled={rejecting}
              >
                {rejecting ? 'Rejecting' : 'Reject'}
              </DsButton>
            </>
          ) : (
            <>
              <p className="ds-meta mr-auto">
                {rows.ready.length > 0
                  ? `${policies(ticked.length)} ticked.`
                  : rows.toCheck.length === 0
                    ? 'Nothing read with confidence differs from the policy. Check what was held back, then reject it to close it.'
                    : rows.toCheck[0]?.policyNumber
                      ? 'No policy has this number. Add the policy and upload the statement again, or reject it.'
                      : 'No policy number was found on it. Upload a clearer copy, or reject it.'}
              </p>
              <DsButton onClick={() => setConfirmReject(true)} disabled={accepting}>
                Reject
              </DsButton>
              {rows.ready.length > 0 && (
                <DsButton
                  variant="primary"
                  disabled={ticked.length === 0 || accepting}
                  onClick={() => void accept(ticked.map((row) => row.id)).catch(() => undefined)}
                >
                  {accepting ? 'Accepting' : `Accept changes to ${policies(ticked.length)}`}
                </DsButton>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
