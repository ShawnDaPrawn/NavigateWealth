/** One register, opened as a page: its entries, filters, and the entry dialogs. */
import { useMemo, useState } from 'react';
import { Download, Lock } from 'lucide-react';
import { toast } from 'sonner';
import {
  DsButton,
  DsCard,
  DsChipSelect,
  DsMeta,
  DsPill,
  DsState,
  ErrorState,
  Notice,
  useConfirm,
} from '../../../layout/page';
import {
  FIC_DEADLINE_DAYS,
  GIFT_LIMIT_RAND,
  entityIdOfSubject,
  giftTotals,
  registerById,
  type RegisterDefinition,
  type RegisterEntry,
} from '../../../../../shared/compliance';
import { midSentence } from '../../../../../shared/formatting/format';
import { complianceApi, errorText, isForbidden } from '../api';
import { useComplianceAccess, useComplianceMutation, useRegister } from '../hooks';
import { usePageTitle } from '../pageTitle';
import type { CompliancePages } from '../pages';
import { plural } from '../format';
import { BackLink, LoadFailed, LoadingRows } from '../parts';
import { ConcernDialog } from './ConcernDialog';
import { FilterChip, SearchBox } from './controls';
import { EntryDialog } from './EntryDialog';
import { RegisterTable } from './RegisterTable';
import {
  cellText,
  entryYears,
  filterEntries,
  formatRand,
  overGiftLimit,
  statusColumn,
} from './registerHelpers';
import { useRegisterDownload } from './useRegisterDownload';

export function RegisterPage({
  registerId,
  pages,
}: {
  registerId: string;
  pages: CompliancePages;
}) {
  const definition = registerById(registerId);
  usePageTitle(definition?.name);

  if (!definition) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink onClick={pages.close}>Back to registers</BackLink>
        <ErrorState
          title="Register not found"
          description="The link is out of date. Go back to the list of registers."
        />
      </div>
    );
  }
  return <RegisterBody definition={definition} pages={pages} />;
}

function RegisterBody({
  definition,
  pages,
}: {
  definition: RegisterDefinition;
  pages: CompliancePages;
}) {
  const access = useComplianceAccess();
  const allowed = !definition.restricted || access.canApprove;
  const register = useRegister(definition.id, allowed);
  const download = useRegisterDownload();
  const { confirm, confirmDialog } = useConfirm();
  const remove = useComplianceMutation((entryId: string) =>
    complianceApi.deleteEntry(definition.id, entryId),
  );

  const [query, setQuery] = useState('');
  const [year, setYear] = useState('all');
  const [status, setStatus] = useState('all');
  const [editing, setEditing] = useState<RegisterEntry | 'new' | null>(null);
  const [concern, setConcern] = useState(false);

  const manual = definition.source === 'manual';
  const locked = !allowed || isForbidden(register.error);
  const entries = useMemo(() => register.data ?? [], [register.data]);
  const years = useMemo(() => entryYears(definition, entries), [definition, entries]);
  const shown = useMemo(
    () => filterEntries(definition, entries, { query, year, status }),
    [definition, entries, query, year, status],
  );
  const statuses = statusColumn(definition);
  const totals = useMemo(
    () => (definition.id === 'gifts' ? giftTotals(entries) : undefined),
    [definition.id, entries],
  );
  const overLimit = totals ? entries.filter((e) => overGiftLimit(totals[e.id])) : [];
  const overPairs = [
    ...new Set(
      overLimit.map(
        (e) =>
          `${e.values.person || 'Unknown'} and ${e.values.thirdParty || 'unknown'} (${String(e.values.date ?? '').slice(0, 4)})`,
      ),
    ),
  ];

  const onDelete = async (entry: RegisterEntry) => {
    const first = definition.columns[0];
    const ok = await confirm({
      title: 'Delete this entry?',
      description: `Registers are legal records. “${cellText(first, entry.values[first.key]) || 'This entry'}” is removed from the ${definition.name.toLowerCase()} register, and the deletion is kept in the audit trail.`,
      confirmLabel: 'Delete entry',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(entry.id, {
      onSuccess: () => toast.success('Entry deleted'),
      onError: (err) => toast.error(errorText(err)),
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <BackLink onClick={pages.close}>Back to registers</BackLink>

      <header className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0 sm:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold text-nw-ink">{definition.name}</h1>
            {definition.restricted && (
              <DsPill tone="warn">
                <Lock className="size-3" aria-hidden="true" /> Compliance officer only
              </DsPill>
            )}
            {!manual && (
              <DsPill tone="info">
                {definition.source === 'entities'
                  ? 'Built from company and trust records'
                  : 'Built from risk reports'}
              </DsPill>
            )}
          </div>
          <p className="mt-1 text-[13px] text-nw-text-3">{definition.basis}</p>
          <p className="mt-1 max-w-3xl text-sm text-nw-text-2">{definition.guidance}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {definition.restricted && (
            <DsButton className="max-sm:min-h-[44px]" onClick={() => setConcern(true)}>
              Raise a concern
            </DsButton>
          )}
          {!locked && (
            <DsButton
              className="max-sm:min-h-[44px]"
              disabled={download.busy || register.isLoading || register.isError}
              onClick={() =>
                void download.downloadOne(
                  definition,
                  filterEntries(definition, entries, { query: '', year, status: 'all' }),
                  year,
                )
              }
            >
              <Download className="size-4" aria-hidden="true" />
              {download.busy ? 'Preparing' : 'Download as Excel'}
            </DsButton>
          )}
          {!locked && manual && access.canCreate && (
            <DsButton
              variant="primary"
              className="max-sm:min-h-[44px]"
              onClick={() => setEditing('new')}
            >
              Add entry
            </DsButton>
          )}
        </div>
      </header>

      {locked ? (
        <DsCard>
          <DsState
            icon={<Lock className="size-5" />}
            title="Only the compliance officer can open this register"
            action={
              <DsButton variant="primary" onClick={() => setConcern(true)}>
                Raise a concern
              </DsButton>
            }
          >
            Telling someone that a report was filed about them is a criminal offence (FICA section
            29), so these entries are hidden from everyone else and never appear on a client’s
            profile. If you have seen something suspicious, raise a concern: it appears on the
            compliance officer’s Overview.
          </DsState>
        </DsCard>
      ) : (
        <>
          {!manual && (
            <Notice title="This register fills itself.">
              {definition.source === 'entities'
                ? 'It is read from the company and trust records each time it is opened, so it shows who the beneficial owners are today. Entries cannot be added or changed here: open the entity and change the people behind it. Each finalised risk report keeps its own copy as the owners stood then.'
                : 'It is read from finalised risk reports each time it is opened, so entries cannot be added or changed here. Open a report to see its evidence.'}
            </Notice>
          )}
          {definition.id === 'fic-reports' && (
            <Notice kind="attention" title="Deadlines run in business days from the date found.">
              {Object.entries(FIC_DEADLINE_DAYS)
                .map(([type, days]) => `${type}: ${days} days`)
                .join(' · ')}
              . Never tell the person a report was made.
            </Notice>
          )}
          {overPairs.length > 0 && (
            <Notice
              kind="error"
              title={`Over the ${formatRand(GIFT_LIMIT_RAND)} yearly limit for one third party.`}
            >
              {overPairs.slice(0, 4).join('; ')}
              {overPairs.length > 4 ? ` and ${overPairs.length - 4} more` : ''}.
            </Notice>
          )}

          <DsCard aria-label={`${definition.name} entries`} className="overflow-hidden">
            <div className="ds-toolbar">
              <SearchBox value={query} onChange={setQuery} label="Search this register" />
              <FilterChip on={year === 'all'} onClick={() => setYear('all')}>
                All years
              </FilterChip>
              {years.map((y) => (
                <FilterChip key={y} on={year === String(y)} onClick={() => setYear(String(y))}>
                  {y}
                </FilterChip>
              ))}
              {statuses && (
                <DsChipSelect
                  label="Status"
                  anyLabel="Any status"
                  value={status}
                  options={(statuses.options ?? []).map((s) => ({
                    value: s,
                    label: s,
                    count: entries.filter((e) => e.values.status === s).length,
                  }))}
                  onChange={setStatus}
                />
              )}
              <span className="grow" />
              <DsMeta>
                {shown.length === entries.length
                  ? plural(entries.length, 'entry', 'entries')
                  : `${shown.length} of ${plural(entries.length, 'entry', 'entries')}`}
              </DsMeta>
            </div>

            {register.isLoading ? (
              <LoadingRows rows={5} label="Loading the register" />
            ) : register.isError ? (
              <LoadFailed what="This register" onRetry={() => void register.refetch()} />
            ) : entries.length === 0 ? (
              <DsState
                title={`No ${midSentence(definition.name)} yet`}
                action={
                  manual && access.canCreate ? (
                    <DsButton variant="primary" onClick={() => setEditing('new')}>
                      Add entry
                    </DsButton>
                  ) : undefined
                }
              >
                {manual
                  ? 'An empty register is still a register. It downloads with its headings so you can show it was kept.'
                  : definition.source === 'entities'
                    ? 'Entries appear here when a company or trust is added under RMCP, People.'
                    : 'Entries appear here when risk reports are finalised.'}
              </DsState>
            ) : shown.length === 0 ? (
              <DsState title="No entries match">Try a different word, year or status.</DsState>
            ) : (
              <RegisterTable
                definition={definition}
                entries={shown}
                giftTotalsById={totals}
                actions={{
                  onOpenReport:
                    definition.source === 'reports'
                      ? (entry) => pages.openReport(entry.id)
                      : undefined,
                  // A row of the beneficial ownership register opens the entity it is about.
                  onOpenRecord:
                    definition.source === 'entities'
                      ? (entry) =>
                          pages.openSubject({
                            kind: entry.values.kind === 'Trust' ? 'trust' : 'company',
                            id: entityIdOfSubject(entry.id),
                          })
                      : undefined,
                  onEdit: manual && access.canEdit ? (entry) => setEditing(entry) : undefined,
                  onDelete:
                    manual && access.canDelete ? (entry) => void onDelete(entry) : undefined,
                }}
              />
            )}
          </DsCard>
        </>
      )}

      {editing && (
        <EntryDialog
          definition={definition}
          entry={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {concern && <ConcernDialog onClose={() => setConcern(false)} />}
      {confirmDialog}
    </div>
  );
}
