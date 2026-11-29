/** One screening list: its facts, its entries (searchable) and every version loaded. */
import { useEffect, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  DsButton,
  DsCard,
  DsPill,
  DsStat,
  DsState,
  DsStats,
  useConfirm,
} from '../../../layout/page';
import {
  LIST_TYPE_LABELS,
  type ScreeningEntry,
  type StoredList,
} from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { formatDate, formatDateTime } from '../format';
import { useComplianceAccess, useComplianceMutation, useListEntries } from '../hooks';
import { usePageTitle } from '../pageTitle';
import type { CompliancePages } from '../pages';
import { BackLink, LoadFailed, LoadingRows } from '../parts';
import { CardFoot, ConfigCard } from './config/configParts';
import { AddEntryDialog, RescreenDialog } from './lists/ListDialogs';
import { UploadListDialog } from './lists/UploadListDialog';
import { count, listAge, useScreeningSettings } from './lists/listHelpers';

function useDebounced(value: string, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export function ListDetail({ listId, pages }: { listId: string; pages: CompliancePages }) {
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim());
  const entries = useListEntries(listId, query);
  const access = useComplianceAccess();
  const settings = useScreeningSettings();
  const [dialog, setDialog] = useState<'upload' | 'screen' | 'add' | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const removeEntry = useComplianceMutation((reference: string) =>
    complianceApi.removeListEntry(listId, reference),
  );
  const removeList = useComplianceMutation(complianceApi.deleteList);

  const list = entries.data?.list;
  usePageTitle(list?.name);

  const back = <BackLink onClick={pages.close}>Back to screening lists</BackLink>;

  if (entries.isLoading) {
    return (
      <div className="grid gap-3">
        {back}
        <LoadingRows rows={6} label="Loading the list" />
      </div>
    );
  }
  if (!entries.data || !list) {
    return (
      <div className="grid gap-3">
        {back}
        <LoadFailed what="This list" onRetry={() => void entries.refetch()} />
      </div>
    );
  }

  const age = listAge(list, settings.staleDays);
  const rows = entries.data.entries;
  const total = entries.data.total;
  const canChange = access.canEdit;

  const remove = async (entry: ScreeningEntry) => {
    if (!entry.reference) return;
    const ok = await confirm({
      title: `Remove ${entry.name} from the list?`,
      description: 'They will no longer be raised as a possible match if they apply again.',
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    removeEntry.mutate(entry.reference, {
      onSuccess: () => toast.success(`${entry.name} removed`),
      onError: (error) => toast.error(errorText(error)),
    });
  };

  const deleteList = async () => {
    const ok = await confirm({
      title: `Delete “${list.name}”?`,
      description:
        'New reports stop checking against it. Finalised reports still show that they were checked against it.',
      confirmLabel: 'Delete list',
      destructive: true,
    });
    if (!ok) return;
    removeList.mutate(list.id, {
      onSuccess: () => {
        toast.success(`${list.name} deleted`);
        pages.close();
      },
      onError: (error) => toast.error(errorText(error)),
    });
  };

  return (
    <div className="grid gap-5">
      {back}
      <div className="ds-ph">
        <div className="min-w-0">
          <h1>{list.name}</h1>
          <p className="ds-ph-desc">
            {[
              list.publisher,
              list.required ? 'Required by FICA' : list.editable ? 'Your own list' : 'Optional',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {canChange && (
          <div className="ds-ph-actions">
            {list.entries > 0 && (
              <DsButton onClick={() => setDialog('screen')}>Screen everyone</DsButton>
            )}
            {list.editable ? (
              <DsButton variant="primary" onClick={() => setDialog('add')}>
                Add person
              </DsButton>
            ) : (
              <DsButton variant="primary" onClick={() => setDialog('upload')}>
                Upload new version
              </DsButton>
            )}
          </div>
        )}
      </div>

      <DsStats className="max-lg:grid-cols-2">
        <DsStat label="Entries" value={count(list.entries)} />
        <DsStat
          label={list.editable ? 'Last changed' : 'Version'}
          value={
            <span className="text-xl">
              {list.versionDate ? formatDate(list.versionDate) : 'None yet'}
            </span>
          }
          meta={<DsPill tone={age.tone}>{age.label}</DsPill>}
        />
        <DsStat
          label="Type"
          value={<span className="text-xl">{LIST_TYPE_LABELS[list.type]}</span>}
        />
        <DsStat
          label="Versions loaded"
          value={count(list.history.length)}
          meta={list.history[0] ? `Last by ${list.history[0].uploadedBy || 'someone'}` : undefined}
        />
      </DsStats>

      <DsCard>
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <input
            type="search"
            className="ds-input"
            placeholder="Search name, alias, reference or details"
            aria-label="Search entries"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="flex-1" />
          <span className="ds-meta" role="status">
            Showing {count(rows.length)} of {count(total)}
          </span>
        </div>
        {rows.length === 0 ? (
          <DsState
            title={
              query
                ? 'No entries match'
                : list.editable
                  ? 'Nobody on the list'
                  : 'This list has no entries'
            }
          >
            {query
              ? 'Try a different word.'
              : list.editable
                ? 'People you decline, exit or report are added here so they are caught if they apply again.'
                : 'Upload the list file to load its entries.'}
          </DsState>
        ) : (
          <EntriesTable
            rows={rows}
            removable={canChange && list.editable}
            onRemove={(entry) => void remove(entry)}
          />
        )}
        {rows.length < total && (
          <CardFoot>
            <span>
              Only the first {count(rows.length)} are shown. Search to find a particular entry.
            </span>
          </CardFoot>
        )}
      </DsCard>

      <VersionHistory list={list} />

      {canChange && !list.required && !list.editable && (
        <div>
          <DsButton
            variant="danger"
            disabled={removeList.isPending}
            onClick={() => void deleteList()}
          >
            Delete this list
          </DsButton>
        </div>
      )}

      {dialog === 'upload' && <UploadListDialog list={list} onClose={() => setDialog(null)} />}
      {dialog === 'screen' && <RescreenDialog list={list} onClose={() => setDialog(null)} />}
      {dialog === 'add' && <AddEntryDialog list={list} onClose={() => setDialog(null)} />}
      {confirmDialog}
    </div>
  );
}

const TH = 'px-5 py-2 text-left text-xs font-semibold text-nw-text-3';
const TD = 'px-5 py-3 align-top';

function EntriesTable({
  rows,
  removable,
  onRemove,
}: {
  rows: ScreeningEntry[];
  removable: boolean;
  onRemove: (entry: ScreeningEntry) => void;
}) {
  return (
    <table className="w-full table-fixed border-t border-nw-line-soft text-sm sm:table-auto">
      <thead className="hidden sm:table-header-group">
        <tr className="border-b border-nw-line-soft">
          <th scope="col" className={TH}>
            Name
          </th>
          <th scope="col" className={`${TH} hidden lg:table-cell`}>
            Aliases
          </th>
          <th scope="col" className={TH}>
            Date of birth
          </th>
          <th scope="col" className={`${TH} hidden md:table-cell`}>
            Reference
          </th>
          <th scope="col" className={`${TH} hidden md:table-cell`}>
            Details
          </th>
          {removable && <th scope="col" className={TH} aria-label="Actions" />}
        </tr>
      </thead>
      <tbody>
        {rows.map((entry, i) => {
          const aliases = (entry.aliases ?? []).join('; ');
          return (
            <tr
              key={(entry.reference ?? entry.name) + i}
              className="border-b border-nw-line-soft last:border-b-0"
            >
              <td className={`${TD} break-words`}>
                <b className="font-medium text-nw-ink">{entry.name}</b>
                {entry.kind === 'entity' && <span className="ds-meta"> · Entity</span>}
                <div className="mt-0.5 grid gap-0.5 text-[13px] text-nw-text-2">
                  {aliases && <span className="lg:hidden">Also known as: {aliases}</span>}
                  {entry.dob && <span className="sm:hidden">Born: {entry.dob}</span>}
                  {entry.reference && (
                    <span className="md:hidden">Reference: {entry.reference}</span>
                  )}
                  {entry.details && <span className="md:hidden">{entry.details}</span>}
                </div>
                {removable && (
                  <DsButton
                    size="sm"
                    variant="ghost"
                    className="mt-1 sm:hidden"
                    onClick={() => onRemove(entry)}
                  >
                    Remove
                  </DsButton>
                )}
              </td>
              <td className={`${TD} hidden break-words text-nw-text lg:table-cell`}>
                {aliases || '–'}
              </td>
              <td className={`${TD} hidden whitespace-nowrap text-nw-text sm:table-cell`}>
                {entry.dob || '–'}
              </td>
              <td className={`${TD} hidden break-words text-nw-text md:table-cell`}>
                {entry.reference || '–'}
              </td>
              <td className={`${TD} hidden break-words text-nw-text md:table-cell`}>
                {entry.details || '–'}
              </td>
              {removable && (
                <td className={`${TD} hidden text-right sm:table-cell`}>
                  <DsButton
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${entry.name}`}
                    onClick={() => onRemove(entry)}
                  >
                    Remove
                  </DsButton>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function VersionHistory({ list }: { list: StoredList }) {
  return (
    <ConfigCard
      title="Version history"
      hint="A line is kept for each version loaded, so you can show which version was in use on any date. The entries of a replaced version are not kept."
    >
      {list.history.length === 0 ? (
        <DsState title="Nothing loaded yet" className="min-h-0 py-8">
          {list.editable
            ? 'Each person added or removed is recorded here.'
            : 'The first upload appears here.'}
        </DsState>
      ) : (
        <ul>
          <li
            aria-hidden="true"
            className="hidden gap-3 border-b border-nw-line-soft px-5 py-2 text-xs font-semibold text-nw-text-3 md:grid md:grid-cols-[7rem_5rem_5rem_5rem_minmax(0,1fr)_minmax(0,1.2fr)]"
          >
            <span>List date</span>
            <span>Entries</span>
            <span>Added</span>
            <span>Removed</span>
            <span>File</span>
            <span>Loaded by</span>
          </li>
          {list.history.map((v, i) => (
            <li
              key={v.uploadedAt + i}
              className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-nw-line-soft px-5 py-3 text-sm first:border-t-0 md:grid-cols-[7rem_5rem_5rem_5rem_minmax(0,1fr)_minmax(0,1.2fr)]"
            >
              <b className="col-span-2 font-medium text-nw-ink md:col-span-1">
                {formatDate(v.versionDate)}
                {i === 0 && <span className="ds-meta"> · in use</span>}
              </b>
              <HistoryCell label="Entries">{count(v.entries)}</HistoryCell>
              <HistoryCell label="Added">{count(v.added)}</HistoryCell>
              <HistoryCell label="Removed">{count(v.removed)}</HistoryCell>
              <HistoryCell label="File">{v.fileName || 'Changed by hand'}</HistoryCell>
              <HistoryCell label="Loaded by">
                {v.uploadedBy || 'Someone'}, {formatDateTime(v.uploadedAt)}
              </HistoryCell>
            </li>
          ))}
        </ul>
      )}
    </ConfigCard>
  );
}

function HistoryCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="min-w-0 break-words text-nw-text">
      <span className="mr-1.5 text-xs font-semibold text-nw-text-3 md:hidden">{label}</span>
      {children}
    </span>
  );
}
