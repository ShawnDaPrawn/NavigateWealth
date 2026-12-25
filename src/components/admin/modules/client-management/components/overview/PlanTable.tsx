/**
 * "The plan" on the adviser's client Overview: each need, what is in place,
 * what the published needs analysis recommends, and the gap. Rows come from
 * `clientOverview/planRows.ts`.
 *
 * A measured need gets a full row with its cover drawn against the
 * recommendation. A need no analysis has measured yet is a small tile of
 * what the policies hold: no column of dashes standing in for numbers that
 * do not exist.
 */

import { targetProgress } from '@/utils/targetProgress';
import { DsButton } from '../../../../layout/page';
import { cn } from '../../../../../ui/utils';
import type { PlanRow, PlanStatus } from '../clientOverview/planRows';

const TONE: Record<PlanStatus, string> = {
  healthy: 'ok',
  review: 'warn',
  shortfall: 'bad',
  unmeasured: '',
};

const EMPTY = new Set(['—', 'None', '']);

/** One measured need: its cover against the recommendation, its status and gap. */
export function MeasuredRow({ row }: { row: PlanRow }) {
  const hasGap = !EMPTY.has(row.gap);
  return (
    <li
      aria-label={row.need}
      className="grid gap-x-6 gap-y-2.5 border-t border-nw-line-soft px-5 py-4 first:border-t-0 md:grid-cols-[minmax(0,170px)_minmax(0,1fr)_minmax(0,190px)] md:items-center"
    >
      <div className="min-w-0">
        <p className="text-[14px] font-semibold text-nw-ink">{row.need}</p>
        <p className="ds-meta">{row.analysis}</p>
      </div>
      <div className="min-w-0">
        {row.coverRatio !== undefined ? (
          <>
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
              <span className="font-semibold tabular-nums text-nw-ink">
                {row.inPlace} <span className="font-normal text-nw-muted">in place</span>
              </span>
              <span className="tabular-nums text-nw-muted">of {row.recommended}</span>
            </div>
            <span
              className={cn('ds-meter block !h-2', TONE[row.status])}
              role="img"
              aria-label={`${targetProgress(row.coverRatio * 100)}% of the recommendation in place`}
            >
              <i style={{ width: `${Math.max(row.coverRatio * 100, 2)}%` }} />
            </span>
          </>
        ) : (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[13px]">
            <dt className="text-nw-muted">In place</dt>
            <dd className="text-nw-ink">{row.inPlace}</dd>
            <dt className="text-nw-muted">Recommended</dt>
            <dd className="text-nw-ink">{row.recommended}</dd>
          </dl>
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 md:flex-col md:items-end">
        <span className={cn('ds-pill whitespace-nowrap', TONE[row.status])}>{row.statusLabel}</span>
        <span className="text-[13px] tabular-nums md:text-right">
          {hasGap ? (
            <>
              <span className="text-nw-muted">Gap </span>
              <b className="font-semibold text-nw-ink">{row.gap}</b>
            </>
          ) : row.gap === 'None' ? (
            <span className="text-nw-muted">No gap</span>
          ) : null}
        </span>
        {row.gapNote && <span className="ds-meta md:text-right">{row.gapNote}</span>}
      </div>
    </li>
  );
}

function UnmeasuredTile({ row }: { row: PlanRow }) {
  return (
    <li
      aria-label={row.need}
      className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-nw-line-soft bg-nw-paper-3 px-3.5 py-3"
    >
      <span className="text-[13px] font-semibold text-nw-ink">{row.need}</span>
      <span
        className={cn(
          'text-[13px] tabular-nums',
          EMPTY.has(row.inPlace) ? 'text-nw-muted' : 'text-nw-text',
        )}
      >
        {EMPTY.has(row.inPlace) ? 'Nothing in place' : row.inPlace}
      </span>
      <span className="ds-meta !text-[12px]">{row.analysis}</span>
    </li>
  );
}

/** The words that change with the reader; the layout does not. */
const WORDS = {
  adviser: {
    title: 'The plan',
    open: 'Open policy details',
    none: 'Nothing measured yet: no needs analysis is published',
    measured: 'needs measured',
    rest: 'Not measured yet',
  },
  client: {
    title: 'Your plan',
    open: 'Book a review',
    none: 'Not reviewed yet: your adviser has not published a needs analysis',
    measured: 'needs reviewed',
    rest: 'Not reviewed yet',
  },
};

export function PlanTable({
  rows,
  onOpen,
  audience = 'adviser',
}: {
  rows: PlanRow[];
  onOpen?: () => void;
  audience?: 'adviser' | 'client';
}) {
  const words = WORDS[audience];
  const measured = rows.filter((r) => r.status !== 'unmeasured');
  const unmeasured = rows.filter((r) => r.status === 'unmeasured');
  const shortfalls = measured.filter((r) => r.status === 'shortfall').length;
  const meta =
    measured.length === 0
      ? words.none
      : `${measured.length} of ${rows.length} ${words.measured}` +
        (shortfalls > 0 ? ` · ${shortfalls} short` : '');
  return (
    <section className="ds-card min-w-0 overflow-hidden" aria-labelledby="overview-plan-title">
      <div className="ds-card-h">
        <div className="flex min-w-0 flex-col">
          <h2 id="overview-plan-title" className="ds-h2 !text-[15px]">
            {words.title}
          </h2>
          <span className="ds-meta">{meta}</span>
        </div>
        {onOpen && (
          <DsButton
            size="sm"
            variant="ghost"
            className="min-h-[44px] print:hidden"
            onClick={onOpen}
          >
            {words.open}
          </DsButton>
        )}
      </div>
      {measured.length > 0 && (
        <ul aria-label="Measured needs">
          {measured.map((row) => (
            <MeasuredRow key={row.need} row={row} />
          ))}
        </ul>
      )}
      {unmeasured.length > 0 && (
        <div
          className={cn(
            'px-5 pb-5',
            measured.length > 0 ? 'border-t border-nw-line-soft pt-4' : 'pt-4',
          )}
        >
          {measured.length > 0 && (
            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-nw-muted">
              {words.rest}
            </p>
          )}
          <ul
            aria-label="Needs not measured yet"
            className={cn(
              'grid grid-cols-2 gap-2.5',
              unmeasured.length % 3 === 1 ? 'md:grid-cols-4' : 'md:grid-cols-3',
            )}
          >
            {unmeasured.map((row) => (
              <UnmeasuredTile key={row.need} row={row} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
