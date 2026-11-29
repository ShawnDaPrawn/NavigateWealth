/** Form controls shared by the register, obligation and file review dialogs. */
import type { ReactNode } from 'react';
import { cn } from '../../../../ui/utils';

const SELECT_CLASS =
  'h-11 w-full min-w-0 rounded-md border border-nw-line bg-white px-2.5 text-sm text-nw-ink disabled:cursor-not-allowed disabled:bg-nw-paper-2 disabled:text-nw-text-2 sm:h-9';

/** A native select: it opens the phone's own picker and needs no portal. */
export function SelectBox({
  id,
  value,
  onChange,
  options,
  placeholder,
  disabled,
  className,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<string | { value: string; label: string }>;
  /** An empty first option, e.g. "Choose…". */
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
}) {
  return (
    <select
      id={id}
      aria-label={ariaLabel}
      aria-invalid={ariaInvalid}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={cn(SELECT_CLASS, className)}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const option = typeof o === 'string' ? { value: o, label: o } : o;
        return (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        );
      })}
    </select>
  );
}

/** A filter chip that is on or off (the design system's .chip). */
export function FilterChip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn('ds-chip min-h-[44px] sm:min-h-0', on && 'on')}
    >
      {children}
    </button>
  );
}

/** The search box at the left of a card's toolbar. */
export function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <input
      type="search"
      className="ds-input h-11 w-full min-w-0 sm:h-[38px] sm:w-auto sm:min-w-[260px]"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={label + '…'}
      aria-label={label}
    />
  );
}
