/** What every wizard step is handed, and the small controls the steps share. */
import type { ReactNode, SelectHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../../../../ui/utils';
import type {
  ComplianceEntity,
  RiskReport,
  RmcpFramework,
} from '../../../../../../shared/compliance';
import type { ComplianceAccess } from '../../hooks';
import type { CompliancePages } from '../../pages';
import type { Person } from '../../subjects';

export interface StepProps {
  /** The draft with every unsaved edit applied. */
  report: RiskReport;
  framework: RmcpFramework;
  /** The profile behind the report. Null when it can no longer be found. */
  person: Person | null;
  /** Company and trust reports: the entity record. Null when it cannot be found. */
  entity?: ComplianceEntity | null;
  pages: CompliancePages;
  access: ComplianceAccess;
  /** The signed-in person may look but not change anything. */
  readOnly: boolean;
  /** Save anything still waiting, so a check runs against the latest draft. */
  flush: () => Promise<boolean>;
  goTo: (step: number) => void;
}

/** A native select styled like the other inputs: it works with a keyboard and a phone's picker. */
export function NativeSelect({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        'h-11 w-full rounded-md border border-input bg-white px-3 text-sm text-nw-ink outline-none focus-visible:ring-2 focus-visible:ring-nw-violet disabled:cursor-not-allowed disabled:opacity-60 sm:h-10',
        className,
      )}
      {...rest}
    />
  );
}

/** A tick box with its sentence, and an optional line of help under it. */
export function CheckRow({
  checked,
  onChange,
  disabled,
  children,
  hint,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  children: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <label
      className={cn(
        'flex min-h-[44px] items-start gap-3 text-sm text-nw-ink',
        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer',
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-nw-violet sm:size-4"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {children}
        {hint && <span className="block text-[13px] text-nw-text-3">{hint}</span>}
      </span>
    </label>
  );
}

/** "Searching…" with a spinner, announced to screen readers. */
export function Working({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-nw-text-2">
      <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
      {children}
    </p>
  );
}

/** One line of a summary: what, the detail, and its state on the right. */
export function SummaryRow({
  title,
  detail,
  state,
  action,
}: {
  title: string;
  detail: ReactNode;
  state: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-semibold text-nw-ink">{title}</p>
        <p className="text-[13px] text-nw-text-3">{detail}</p>
      </div>
      <div className="flex items-center gap-2">
        {state}
        {action}
      </div>
    </div>
  );
}

/** A text link that is a real button. */
export function LinkButton({
  onClick,
  children,
  disabled,
  'aria-label': name,
}: {
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  /** What it acts on, where several stand on one page. */
  'aria-label'?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={name}
      onClick={onClick}
      className="inline-flex min-h-[44px] items-center text-sm font-semibold text-nw-violet underline underline-offset-2 disabled:opacity-50 sm:min-h-0"
    >
      {children}
    </button>
  );
}
