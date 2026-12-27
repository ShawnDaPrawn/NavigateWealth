/**
 * New figures, waiting for the owner to approve them. Figures nothing looks
 * wrong with are approved together; any the checks found odd are decided one
 * at a time, with the reason beside them. Nothing here changes a fund until a
 * super admin says so; another admin sees the same page without the buttons.
 *
 * See docs/architecture/fund-library.md, "Approving new figures".
 */
import { useState } from 'react';

import type { FundDraft } from '@/shared/funds/draft';
import { RETURN_PERIODS } from '@/shared/funds/fund';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { DsButton, ErrorState, Notice, PageHeader, useBreadcrumbTrail } from '../../../layout/page';
import { useCurrentUserPermissions } from '../../personnel';
import { BackLink } from './BackLink';
import { ManagerMark } from './FundMarks';
import { Refusals, type Refusal } from './Refusals';
import { costPct, factSheetLabel, pct } from './fundFormat';
import { CELL, FIGURE, LABELLED, ROW } from './phoneRow';
import { useShowMore } from './ShowMore';
import { useFundDrafts } from './useFundDrafts';

const fundsText = (n: number) => `${n} ${n === 1 ? 'fund' : 'funds'}`;

/** A new figure, and the one it replaces where it moved. */
function NewFigure({ now, was }: { now: string; was: string }) {
  return (
    <>
      <span className="text-nw-ink">{now}</span>
      {now !== was && <span className="ds-meta block">was {was}</span>}
    </>
  );
}

function SheetLink({ draft }: { draft: FundDraft }) {
  const month = factSheetLabel(draft.input.factSheetDate);
  if (!draft.input.factSheetUrl) return <>{month}</>;
  return (
    <a
      href={draft.input.factSheetUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-nw-line underline-offset-2 hover:decoration-current"
      aria-label={`Fact sheet for ${draft.fund.name}, ${month} (opens in a new tab)`}
    >
      {month}
    </a>
  );
}

/** The returns shown: the ones the website will show. */
const SHOWN = RETURN_PERIODS.filter((p) => p === 'y1' || p === 'y3' || p === 'si');
const SHOWN_LABEL = { y1: '1 year', y3: '3 years', y5: '', y10: '', si: 'Since inception' };

function DraftRow({
  draft,
  decide,
}: {
  draft: FundDraft;
  /** The buttons, for figures decided one at a time. */
  decide?: { busy: boolean; keep: () => void; use: () => void };
}) {
  const { fund, input } = draft;
  return (
    <TableRow className={ROW}>
      <TableCell className={`${CELL} whitespace-normal max-md:col-span-3`}>
        <div className="flex items-center gap-4">
          <ManagerMark name={fund.manager} />
          <div className="min-w-0">
            <div className="font-medium text-nw-ink">{fund.name}</div>
            {draft.problems.map((problem) => (
              <div key={problem} className="text-xs text-amber-800">
                {problem}
              </div>
            ))}
            {decide && (
              <div className="mt-3 flex flex-wrap gap-2">
                <DsButton
                  size="sm"
                  className="max-md:h-11"
                  disabled={decide.busy}
                  onClick={decide.keep}
                  aria-label={`Keep current figures for ${fund.name}`}
                >
                  Keep current
                </DsButton>
                <DsButton
                  size="sm"
                  className="max-md:h-11"
                  disabled={decide.busy}
                  onClick={decide.use}
                  aria-label={`Use new figures for ${fund.name}`}
                >
                  Use new figures
                </DsButton>
              </div>
            )}
          </div>
        </div>
      </TableCell>
      {SHOWN.map((period) => (
        <TableCell key={period} className={FIGURE} data-label={SHOWN_LABEL[period]}>
          <NewFigure now={pct(input.returns[period])} was={pct(fund.returns[period])} />
        </TableCell>
      ))}
      <TableCell className={FIGURE} data-label="Annual cost">
        <NewFigure now={costPct(input.annualCost)} was={costPct(fund.annualCost)} />
      </TableCell>
      <TableCell
        className={`${CELL} ${LABELLED} text-right max-md:col-span-2`}
        data-label="Fact sheet"
      >
        <SheetLink draft={draft} />
      </TableCell>
    </TableRow>
  );
}

function DraftTable({
  title,
  drafts,
  row,
}: {
  title: string;
  drafts: FundDraft[];
  row: (draft: FundDraft) => React.ReactNode;
}) {
  const { visible, more } = useShowMore(drafts, title);
  return (
    <section className="ds-card overflow-hidden">
      <h2 className="border-b border-nw-line-soft px-4 py-3 text-[15px] font-semibold text-nw-ink">
        {title}
      </h2>
      <Table className="max-md:block md:min-w-[860px]" aria-label={title}>
        <TableHeader className="max-md:hidden">
          <TableRow>
            <TableHead>Fund</TableHead>
            {SHOWN.map((period) => (
              <TableHead key={period} className="w-[112px] text-right">
                {SHOWN_LABEL[period]}
              </TableHead>
            ))}
            <TableHead className="w-[104px] text-right">Annual cost</TableHead>
            <TableHead className="w-[104px] text-right">Fact sheet</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="max-md:block">{visible.map(row)}</TableBody>
      </Table>
      {more}
    </section>
  );
}

interface Outcome {
  approved: number;
  refused: Refusal[];
}

export function MonthlyUpdate({ onBack, onPaste }: { onBack: () => void; onPaste: () => void }) {
  useBreadcrumbTrail([{ label: 'Fund library', onClick: onBack }, { label: 'Monthly update' }]);
  const { isSuperAdmin } = useCurrentUserPermissions();
  const { drafts, isLoading, error, refetch, approve, dismiss, isBusy } = useFundDrafts();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const ready = drafts.filter((d) => d.problems.length === 0);
  const toCheck = drafts.filter((d) => d.problems.length > 0);

  const run = async (work: () => Promise<Outcome | null>) => {
    setFailed(null);
    setOutcome(null);
    try {
      setOutcome(await work());
    } catch (e) {
      setFailed((e as Error).message);
    }
  };
  const approveSelection = (selection: Parameters<typeof approve>[0]) =>
    run(async () => {
      const answer = await approve(selection);
      return {
        approved: answer.approved.length,
        refused: answer.refused.map((r) => ({
          key: r.id,
          what: r.fund || 'A fund',
          reason: r.reason,
        })),
      };
    });
  const keep = (id: string) =>
    run(async () => {
      await dismiss(id);
      return null;
    });

  if (error) {
    return (
      <ErrorState
        title="Unable to load the new figures"
        onRetry={() => void refetch()}
        details={(error as Error).message}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <BackLink label="Fund library" onClick={onBack} />
        <PageHeader
          title="Monthly update"
          description={
            isLoading
              ? 'Loading new figures'
              : drafts.length === 0
                ? 'No new figures are waiting.'
                : [
                    ready.length > 0 && `${fundsText(ready.length)} ready`,
                    toCheck.length > 0 && `${toCheck.length} to check`,
                  ]
                    .filter(Boolean)
                    .join(', ')
          }
          actions={
            <>
              <DsButton onClick={onPaste}>Add figures by hand</DsButton>
              {isSuperAdmin && ready.length > 0 && (
                <DsButton
                  variant="primary"
                  disabled={isBusy}
                  onClick={() => void approveSelection(ready.map((d) => d.id))}
                >
                  Approve {fundsText(ready.length)}
                </DsButton>
              )}
            </>
          }
        />
      </div>

      {!isSuperAdmin && drafts.length > 0 && (
        <Notice title="Waiting for the super admin.">
          The figures go live once they approve them.
        </Notice>
      )}
      {failed && <Notice kind="error" title={failed} />}
      {outcome && outcome.approved > 0 && (
        <Notice title={`New figures are live for ${fundsText(outcome.approved)}.`} />
      )}
      {outcome && <Refusals title="Not approved" refused={outcome.refused} />}

      {toCheck.length > 0 && (
        <DraftTable
          title="To check"
          drafts={toCheck}
          row={(draft) => (
            <DraftRow
              key={draft.id}
              draft={draft}
              decide={
                isSuperAdmin
                  ? {
                      busy: isBusy,
                      keep: () => void keep(draft.id),
                      use: () =>
                        void approveSelection({ id: draft.id, reviewedAt: draft.fund.updatedAt }),
                    }
                  : undefined
              }
            />
          )}
        />
      )}
      {ready.length > 0 && (
        <DraftTable
          title="Ready"
          drafts={ready}
          row={(draft) => <DraftRow key={draft.id} draft={draft} />}
        />
      )}
    </div>
  );
}
