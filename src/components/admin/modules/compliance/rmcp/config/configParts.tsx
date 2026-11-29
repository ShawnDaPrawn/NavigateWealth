/** Small pieces shared by the RMCP configuration, automation and list screens. */
import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Switch } from '../../../../../ui/switch';
import { cn } from '../../../../../ui/utils';
import { DsCard, DsPill } from '../../../../layout/page';
import {
  type RiskBand,
  type RmcpConfig,
  type SubjectKind,
} from '../../../../../../shared/compliance';
import type { EditConfig } from './useRmcpDraft';

export interface SectionProps {
  config: RmcpConfig;
  edit: EditConfig;
  /** True when nothing may be changed: no permission, or no working copy yet. */
  readOnly: boolean;
}

export interface FrameworkSectionProps extends SectionProps {
  kind: SubjectKind;
}

/** A card with a title, a helper sentence under it and actions on the right. */
export function ConfigCard({
  title,
  hint,
  actions,
  as: Heading = 'h2',
  children,
  className,
}: {
  title: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  as?: 'h2' | 'h3';
  children?: ReactNode;
  className?: string;
}) {
  return (
    <DsCard className={className}>
      <div className="ds-card-h">
        <div className="min-w-0 flex-1">
          <Heading>{title}</Heading>
          {hint && <p className="ds-meta mt-0.5">{hint}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      {children}
    </DsCard>
  );
}

/** The grey line at the bottom of a card. */
export function CardFoot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'ds-meta flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-nw-line-soft px-5 py-3',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The section of the Act, or the firm's own rule, that something rests on. */
export function BasisChip({ children, locked }: { children: ReactNode; locked?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-nw-line bg-nw-paper-2 px-1.5 py-0.5 text-xs font-medium text-nw-text-2">
      {locked && <Lock className="size-3" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** A titled group of fields inside a card: heading and helper on the left from a tablet up. */
export function FormSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-4 border-t border-nw-line-soft px-5 py-5 first:border-t-0 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
      <div>
        <h3 className="text-sm font-semibold text-nw-ink">{title}</h3>
        {hint && <p className="mt-1 text-[13px] text-nw-text-3">{hint}</p>}
      </div>
      <div className="grid min-w-0 gap-4">{children}</div>
    </div>
  );
}

/** A switch with its label, an optional sentence under it and an optional badge. */
export function SwitchRow({
  id,
  label,
  hint,
  badge,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  badge?: ReactNode;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex min-h-[44px] items-start gap-3 sm:min-h-0">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        className="mt-0.5"
      />
      <div className="min-w-0 flex-1 text-sm">
        <label htmlFor={id} className="font-medium text-nw-ink">
          {label}
        </label>
        {hint && <p className="text-[13px] text-nw-text-3">{hint}</p>}
        {badge && <div className="mt-1">{badge}</div>}
      </div>
    </div>
  );
}

/** Says plainly that a setting is written down but the system does not act on it. */
export function NotAutomatic() {
  return <DsPill tone="warn">Recorded in the RMCP; not automatic yet</DsPill>;
}

/** Says that the system acts on a setting, and when. */
export function Automatic({ children }: { children: ReactNode }) {
  return <DsPill tone="ok">{children}</DsPill>;
}

const SELECT_CLASS =
  'h-11 w-full min-w-0 rounded-md border border-nw-line bg-white px-2.5 text-sm text-nw-ink disabled:cursor-not-allowed disabled:bg-nw-paper-2 disabled:text-nw-text-2 sm:h-9';

/** A plain drop-down for a short fixed set of choices. */
export function Choice<T extends string>({
  id,
  value,
  onChange,
  options,
  disabled,
  className,
  'aria-label': ariaLabel,
}: {
  id?: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn(SELECT_CLASS, className)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const BAND_COLOUR: Record<RiskBand, string> = {
  low: 'bg-green-600',
  medium: 'bg-amber-500',
  high: 'bg-red-600',
};

/** The 0 to 100 scale cut into Low, Medium and High, with an optional score marker. */
export function ScaleBar({
  mediumFrom,
  highFrom,
  mark,
}: {
  mediumFrom: number;
  highFrom: number;
  mark?: number;
}) {
  const medium = Math.min(Math.max(mediumFrom, 0), 100);
  const high = Math.min(Math.max(highFrom, medium), 100);
  const parts: Array<{ band: RiskBand; size: number }> = [
    { band: 'low', size: medium },
    { band: 'medium', size: high - medium },
    { band: 'high', size: 100 - high },
  ];
  return (
    <div
      role="img"
      aria-label={`Low from 0, Medium from ${mediumFrom}, High from ${highFrom}${mark === undefined ? '' : `. Score ${mark}`}`}
    >
      <div className="relative">
        <div className="flex h-2.5 overflow-hidden rounded-full">
          {parts.map((p) => (
            <span key={p.band} className={BAND_COLOUR[p.band]} style={{ flex: p.size }} />
          ))}
        </div>
        {mark !== undefined && (
          <span
            className="absolute -top-1 h-[18px] w-1 -translate-x-1/2 rounded bg-nw-ink ring-2 ring-white"
            style={{ left: `${Math.min(Math.max(mark, 0), 100)}%` }}
          />
        )}
      </div>
      <div className="relative mt-1 h-4 text-xs text-nw-text-3" aria-hidden="true">
        <span className="absolute left-0">0</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${medium}%` }}>
          {mediumFrom}
        </span>
        <span className="absolute -translate-x-1/2" style={{ left: `${high}%` }}>
          {highFrom}
        </span>
        <span className="absolute right-0">100</span>
      </div>
    </div>
  );
}

/** Up and down buttons for reordering a row. */
export function MoveButtons({
  name,
  index,
  count,
  onMove,
}: {
  name: string;
  index: number;
  count: number;
  onMove: (by: -1 | 1) => void;
}) {
  const cls =
    'inline-flex size-11 items-center justify-center rounded text-nw-text-2 hover:bg-nw-paper-2 hover:text-nw-ink disabled:opacity-30 sm:size-8';
  return (
    <span className="inline-flex shrink-0">
      <button
        type="button"
        className={cls}
        aria-label={`Move ${name} up`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <span aria-hidden="true">↑</span>
      </button>
      <button
        type="button"
        className={cls}
        aria-label={`Move ${name} down`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <span aria-hidden="true">↓</span>
      </button>
    </span>
  );
}
