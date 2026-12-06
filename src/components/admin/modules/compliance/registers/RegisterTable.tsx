/**
 * A register's entries: a table from a tablet up, stacked cards on a phone.
 * Both are generated from the register's column definitions.
 */
import type { ReactNode } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import { cn } from '../../../../ui/utils';
import { DsButton, DsMeta, DsPill } from '../../../layout/page';
import type {
  RegisterColumn,
  RegisterDefinition,
  RegisterEntry,
} from '../../../../../shared/compliance';
import { daysUntil, dueText, formatDate } from '../format';
import { cellText, giftTotalText, overGiftLimit, statusTone } from './registerHelpers';

export interface RowActions {
  onEdit?: (entry: RegisterEntry) => void;
  onDelete?: (entry: RegisterEntry) => void;
  /** Registers built from risk reports: open the report a row came from. */
  onOpenReport?: (entry: RegisterEntry) => void;
  /** Registers built from other records: open the record a row was read from. */
  onOpenRecord?: (entry: RegisterEntry) => void;
}

/** FIC entries not yet filed show how long is left, loudly. */
function FicDeadline({ entry }: { entry: RegisterEntry }) {
  const { deadline, filed, status } = entry.values;
  if (!deadline) return <>–</>;
  const open = !filed && status === 'Being assessed';
  if (!open) return <>{formatDate(deadline)}</>;
  const days = daysUntil(deadline);
  return (
    <span className="flex flex-col items-start gap-0.5">
      <DsPill tone={days < 0 ? 'bad' : days <= 3 ? 'warn' : 'info'}>{dueText(deadline)}</DsPill>
      <DsMeta>File by {formatDate(deadline)}</DsMeta>
    </span>
  );
}

function Cell({
  definition,
  column,
  entry,
}: {
  definition: RegisterDefinition;
  column: RegisterColumn;
  entry: RegisterEntry;
}): ReactNode {
  const raw = entry.values[column.key] ?? '';
  if (definition.id === 'fic-reports' && column.key === 'deadline') {
    return <FicDeadline entry={entry} />;
  }
  if (!raw.trim()) return <span className="text-nw-text-3">–</span>;
  if (column.type === 'status') return <DsPill tone={statusTone(raw)}>{raw}</DsPill>;
  if (column.key === 'rating' && definition.source === 'reports') {
    const tone =
      raw === 'High' ? 'bad' : raw === 'Medium' ? 'warn' : raw === 'Low' ? 'ok' : 'neutral';
    return <DsPill tone={tone}>{raw}</DsPill>;
  }
  if (column.type === 'long') {
    return <span className="block min-w-[14rem] whitespace-pre-wrap break-words">{raw}</span>;
  }
  return <>{cellText(column, raw)}</>;
}

export function RegisterTable({
  definition,
  entries,
  giftTotalsById,
  actions,
}: {
  definition: RegisterDefinition;
  entries: readonly RegisterEntry[];
  /** Gifts register only: running total per entry. */
  giftTotalsById?: Record<string, number>;
  actions: RowActions;
}) {
  const [first, ...rest] = definition.columns;
  const hasActions = Boolean(
    actions.onEdit || actions.onDelete || actions.onOpenReport || actions.onOpenRecord,
  );
  const label = (entry: RegisterEntry) => cellText(first, entry.values[first.key]) || 'this entry';

  const buttons = (entry: RegisterEntry) => (
    <>
      {actions.onOpenReport && (
        <DsButton
          size="sm"
          variant="ghost"
          className="max-sm:min-h-[44px]"
          onClick={() => actions.onOpenReport?.(entry)}
          aria-label={`Open the report for ${label(entry)}`}
        >
          Open report
        </DsButton>
      )}
      {actions.onOpenRecord && (
        <DsButton
          size="sm"
          variant="ghost"
          className="max-sm:min-h-[44px]"
          onClick={() => actions.onOpenRecord?.(entry)}
          aria-label={`Open the record of ${label(entry)}`}
        >
          Open record
        </DsButton>
      )}
      {actions.onEdit && (
        <DsButton
          size="sm"
          variant="ghost"
          className="max-sm:min-h-[44px]"
          onClick={() => actions.onEdit?.(entry)}
          aria-label={`Edit ${label(entry)}`}
        >
          Edit
        </DsButton>
      )}
      {actions.onDelete && (
        <DsButton
          size="sm"
          variant="ghost"
          className="text-red-700 max-sm:min-h-[44px]"
          onClick={() => actions.onDelete?.(entry)}
          aria-label={`Delete ${label(entry)}`}
        >
          Delete
        </DsButton>
      )}
    </>
  );

  const giftCell = (entry: RegisterEntry) => {
    const total = giftTotalsById?.[entry.id] ?? 0;
    return (
      <DsPill tone={overGiftLimit(total) ? 'bad' : 'ok'}>
        {giftTotalText(total)}
        {overGiftLimit(total) && <span className="sr-only"> (over the yearly limit)</span>}
      </DsPill>
    );
  };

  return (
    <>
      <div className="hidden overflow-x-auto sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              {definition.columns.map((c) => (
                <TableHead
                  key={c.key}
                  className={cn(
                    'whitespace-nowrap',
                    (c.type === 'money' || c.type === 'number') && 'text-right',
                  )}
                >
                  {c.label}
                </TableHead>
              ))}
              {giftTotalsById && (
                <TableHead className="whitespace-nowrap">Total this year</TableHead>
              )}
              {hasActions && (
                <TableHead className="sticky right-0 bg-white">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.id} className="align-top">
                {definition.columns.map((c, i) => (
                  <TableCell
                    key={c.key}
                    className={cn(
                      'text-sm',
                      i === 0 ? 'font-medium text-nw-ink' : 'text-nw-text-2',
                      c.type !== 'long' && 'whitespace-nowrap',
                      (c.type === 'money' || c.type === 'number') && 'text-right tabular-nums',
                    )}
                  >
                    <Cell definition={definition} column={c} entry={entry} />
                  </TableCell>
                ))}
                {giftTotalsById && (
                  <TableCell className="whitespace-nowrap">{giftCell(entry)}</TableCell>
                )}
                {hasActions && (
                  <TableCell className="sticky right-0 whitespace-nowrap bg-white text-right shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)]">
                    {buttons(entry)}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <ul className="sm:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="border-t border-nw-line-soft px-4 py-3 first:border-t-0">
            <p className="break-words text-sm font-semibold text-nw-ink">
              <span className="sr-only">{first.label}: </span>
              <Cell definition={definition} column={first} entry={entry} />
            </p>
            <dl className="mt-2 grid gap-1.5">
              {rest.map((c) => (
                <div
                  key={c.key}
                  className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 text-[13px]"
                >
                  <dt className="text-nw-text-3">{c.label}</dt>
                  <dd className="min-w-0 break-words text-nw-text-2 [&>span]:min-w-0">
                    <Cell definition={definition} column={c} entry={entry} />
                  </dd>
                </div>
              ))}
              {giftTotalsById && (
                <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2 text-[13px]">
                  <dt className="text-nw-text-3">Total this year</dt>
                  <dd>{giftCell(entry)}</dd>
                </div>
              )}
            </dl>
            {hasActions && <div className="-ml-2 mt-1 flex flex-wrap gap-1">{buttons(entry)}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}
