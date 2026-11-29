/** Small shared pieces of the Compliance screens. */
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Label } from '../../../ui/label';
import { Skeleton } from '../../../ui/skeleton';
import { cn } from '../../../ui/utils';
import { DsButton, DsPill } from '../../layout/page';
import {
  REPORT_STATUS_LABELS,
  RISK_BAND_LABELS,
  type ReportStatus,
  type RiskBand,
} from '../../../../shared/compliance';
import { BAND_TONE, STATUS_TONE } from './format';

/** A labelled form field with an optional hint under the label and an error under the input. */
export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={htmlFor} className="text-sm font-medium text-nw-ink">
        {label}
      </Label>
      {hint && <p className="-mt-1 text-[13px] text-nw-text-3">{hint}</p>}
      {children}
      {error && (
        <p role="alert" className="text-[13px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

/** A risk rating. "Not rated" when there is none. */
export function BandPill({ band, className }: { band: RiskBand | null | ''; className?: string }) {
  if (!band) return <DsPill className={className}>Not rated</DsPill>;
  return (
    <DsPill tone={BAND_TONE[band]} className={className}>
      {RISK_BAND_LABELS[band]}
    </DsPill>
  );
}

export function StatusPill({ status }: { status: ReportStatus }) {
  return <DsPill tone={STATUS_TONE[status]}>{REPORT_STATUS_LABELS[status]}</DsPill>;
}

/** The "← Back to …" link at the top of a page that opened over a list. */
export function BackLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-[44px] items-center gap-1.5 self-start text-sm font-medium text-nw-text-2 hover:text-nw-ink sm:min-h-0"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {children}
    </button>
  );
}

/**
 * The bar of actions pinned to the bottom of a long form or wizard step. On a
 * phone it spans the screen and clears the home indicator.
 */
export function StickyFooter({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="sticky bottom-0 z-10 -mx-4 mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-nw-line bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:-mx-6 sm:px-6">
      <div className="min-w-0 text-[13px] text-nw-text-3">{note}</div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** Label and value pairs, two columns from a tablet up. */
export function Facts({
  items,
  className,
}: {
  items: ReadonlyArray<{ label: string; value: ReactNode }>;
  className?: string;
}) {
  return (
    <dl className={cn('grid gap-x-8 gap-y-3 sm:grid-cols-2', className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[13px] text-nw-text-3">{item.label}</dt>
          <dd className="break-words text-sm text-nw-ink">{item.value || '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Rows of grey bars while a list or card loads. */
export function LoadingRows({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-2 p-4">
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

/** "Try again" for a card whose data did not load. */
export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
      <span className="text-nw-text-2">{what} could not be loaded.</span>
      <DsButton size="sm" onClick={onRetry}>
        Try again
      </DsButton>
    </div>
  );
}

/**
 * A vertical list of sections that becomes a horizontal scroller on a phone:
 * the rail down the left of the RMCP configuration and of a person's record.
 */
export function SectionRail<T extends string>({
  label,
  sections,
  value,
  onChange,
}: {
  label: string;
  sections: ReadonlyArray<{ id: T; label: string; badge?: ReactNode }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <nav
      aria-label={label}
      className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0"
    >
      {sections.map((s) => (
        <button
          key={s.id}
          type="button"
          aria-current={s.id === value ? 'page' : undefined}
          onClick={() => onChange(s.id)}
          className={cn(
            'flex min-h-[44px] shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-md px-3 text-left text-sm lg:min-h-[38px] lg:whitespace-normal',
            s.id === value
              ? 'bg-nw-violet-100 font-semibold text-nw-violet-600'
              : 'text-nw-text-2 hover:bg-nw-paper-2 hover:text-nw-ink',
          )}
        >
          <span>{s.label}</span>
          {s.badge}
        </button>
      ))}
    </nav>
  );
}
