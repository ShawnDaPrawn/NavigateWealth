/** Overview → Obligations: what the practice owes each regulator, and when. */
import { useMemo, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../ui/dropdown-menu';
import {
  DsButton,
  DsCard,
  DsCardHead,
  DsMeta,
  DsPill,
  DsState,
  useConfirm,
} from '../../../layout/page';
import type { Obligation } from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { useComplianceAccess, useComplianceMutation, useObligations } from '../hooks';
import { dueText, dueTone, formatDate, plural, today } from '../format';
import { LoadFailed, LoadingRows } from '../parts';
import { FilterChip } from '../registers/controls';
import { MarkDoneDialog, ObligationDialog } from './ObligationDialogs';
import { groupObligations, isOverdue, REGULATOR_NAMES, REGULATORS } from './obligations';

type RegulatorFilter = 'all' | Obligation['regulator'];

export function ObligationsView() {
  const obligations = useObligations();
  const access = useComplianceAccess();
  const { confirm, confirmDialog } = useConfirm();
  const remove = useComplianceMutation(complianceApi.deleteObligation);
  const [regulator, setRegulator] = useState<RegulatorFilter>('all');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [editing, setEditing] = useState<Obligation | 'new' | null>(null);
  const [marking, setMarking] = useState<Obligation | null>(null);

  const all = useMemo(() => obligations.data ?? [], [obligations.data]);
  const now = today();
  const overdueCount = all.filter((o) => isOverdue(o, now)).length;
  const groups = useMemo(
    () =>
      groupObligations(
        all.filter(
          (o) =>
            (regulator === 'all' || o.regulator === regulator) &&
            (!overdueOnly || isOverdue(o, now)),
        ),
      ),
    [all, regulator, overdueOnly, now],
  );
  const present = REGULATORS.filter((r) => all.some((o) => o.regulator === r));

  const onDelete = async (o: Obligation) => {
    const ok = await confirm({
      title: `Delete “${o.name}”?`,
      description:
        'The obligation leaves the calendar and stops appearing on the Overview. The deletion is kept in the audit trail.',
      confirmLabel: 'Delete obligation',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(o.id, {
      onSuccess: () => toast.success('Obligation deleted'),
      onError: (err) => toast.error(errorText(err)),
    });
  };

  return (
    <DsCard aria-label="Obligations" className="overflow-hidden">
      <DsCardHead
        title={
          <span className="flex flex-col gap-0.5">
            <span>What we owe each regulator</span>
            <DsMeta className="font-normal">
              Recurring duties, who owns each one, and where it stands.
            </DsMeta>
          </span>
        }
        actions={
          overdueCount ? (
            <DsPill tone="bad">{overdueCount} overdue</DsPill>
          ) : all.length ? (
            <DsPill tone="ok">Nothing overdue</DsPill>
          ) : null
        }
      />
      <div className="ds-toolbar">
        <FilterChip on={regulator === 'all'} onClick={() => setRegulator('all')}>
          All
        </FilterChip>
        {present.map((r) => (
          <FilterChip key={r} on={regulator === r} onClick={() => setRegulator(r)}>
            {r}
          </FilterChip>
        ))}
        <FilterChip on={overdueOnly} onClick={() => setOverdueOnly((v) => !v)}>
          Overdue
        </FilterChip>
        <span className="grow" />
        {access.canEdit && (
          <DsButton size="sm" className="max-sm:min-h-[44px]" onClick={() => setEditing('new')}>
            Add obligation
          </DsButton>
        )}
      </div>

      {obligations.isLoading ? (
        <LoadingRows rows={6} label="Loading obligations" />
      ) : obligations.isError ? (
        <LoadFailed what="Obligations" onRetry={() => void obligations.refetch()} />
      ) : groups.length === 0 ? (
        <DsState title={all.length ? 'No obligations match' : 'No obligations yet'}>
          {all.length
            ? 'Try a different regulator, or turn off the overdue filter.'
            : 'Add the recurring duties the practice owes each regulator.'}
        </DsState>
      ) : (
        groups.map((group) => (
          <section key={group.regulator} aria-label={REGULATOR_NAMES[group.regulator]}>
            <h3 className="flex items-center justify-between gap-3 border-y border-nw-line-soft bg-nw-paper-3 px-[18px] py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-nw-text-3">
              <span>{REGULATOR_NAMES[group.regulator]}</span>
              <span className="normal-case tracking-normal">
                {plural(group.rows.length, 'obligation')}
              </span>
            </h3>
            <ul>
              {group.rows.map((o) => (
                <li
                  key={o.id}
                  className="ds-todo-row flex-wrap items-start sm:flex-nowrap sm:items-center"
                >
                  <div className="grow basis-full sm:basis-0">
                    <b className="break-words text-sm text-nw-ink">{o.name}</b>
                    <DsMeta className="block">
                      {[o.frequency, o.owner].filter(Boolean).join(' · ') || 'No details yet'}
                    </DsMeta>
                    {(o.lastDone || o.evidence) && (
                      <DsMeta className="block break-words">
                        {o.lastDone ? `Last done ${formatDate(o.lastDone)}` : 'Not done yet'}
                        {o.evidence ? ` · Evidence: ${o.evidence}` : ''}
                      </DsMeta>
                    )}
                  </div>
                  <div className="flex min-w-[9.5rem] flex-col items-start gap-0.5 sm:items-end">
                    <DsPill tone={dueTone(o.nextDue)}>{dueText(o.nextDue)}</DsPill>
                    {o.nextDue && <DsMeta>Next due {formatDate(o.nextDue)}</DsMeta>}
                  </div>
                  {access.canEdit && (
                    <div className="ml-auto flex items-center gap-1">
                      <DsButton
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        onClick={() => setMarking(o)}
                        aria-label={`Mark done: ${o.name}`}
                      >
                        Mark done
                      </DsButton>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <DsButton
                            size="sm"
                            variant="ghost"
                            className="max-sm:min-h-[44px] max-sm:min-w-[44px]"
                            aria-label={`More for ${o.name}`}
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </DsButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-44">
                          <DropdownMenuItem onSelect={() => setEditing(o)}>Edit</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-red-700 focus:text-red-700"
                            onSelect={() => void onDelete(o)}
                          >
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {editing && (
        <ObligationDialog
          obligation={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {marking && <MarkDoneDialog obligation={marking} onClose={() => setMarking(null)} />}
      {confirmDialog}
    </DsCard>
  );
}
