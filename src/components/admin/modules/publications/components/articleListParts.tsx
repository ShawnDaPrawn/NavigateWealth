/**
 * Two small parts of the article list: the tick box that selects an article,
 * and a column heading that sorts.
 */
import { ArrowUpDown, CheckSquare, Square } from 'lucide-react';
import { cn } from '../../../../ui/utils';

/** A button, because pressing the row or card around it opens the article. */
export function SelectTick({
  checked,
  label,
  onToggle,
  className,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
  className?: string;
}) {
  const Tick = checked ? CheckSquare : Square;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={cn('text-gray-400 hover:text-gray-600', className)}
    >
      <Tick className={cn('h-4 w-4', checked && 'text-purple-600')} aria-hidden="true" />
    </button>
  );
}

export function SortableHeader<Field extends string>({
  label,
  field,
  current,
  dir,
  onSort,
  className,
}: {
  label: string;
  field: Field;
  current: Field;
  dir: 'asc' | 'desc';
  onSort: (field: Field) => void;
  className?: string;
}) {
  const isActive = current === field;
  return (
    <th
      aria-sort={isActive ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn(
        'px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider',
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className={cn('flex items-center gap-1 hover:text-gray-700', isActive && 'text-purple-600')}
      >
        {label}
        <ArrowUpDown
          className={cn('h-3 w-3', isActive ? 'text-purple-600' : 'text-gray-300')}
          aria-hidden="true"
        />
      </button>
    </th>
  );
}
