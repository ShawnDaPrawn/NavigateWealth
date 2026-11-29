/**
 * RMCP → Screening lists: the sanctions, politically exposed person and watch
 * lists people are checked against, and the possible matches waiting for a
 * decision.
 *
 * Lists are loaded by a person: nothing fetches a list from its publisher.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { DsButton, DsCard, DsPill, Notice, useConfirm } from '../../../layout/page';
import { LIST_TYPE_LABELS, type StoredList } from '../../../../../shared/compliance';
import { complianceApi, errorText } from '../api';
import { formatDate } from '../format';
import { useComplianceAccess, useComplianceMutation, useLists } from '../hooks';
import type { CompliancePages } from '../pages';
import { LoadFailed, LoadingRows } from '../parts';
import { entityIdOfSubject } from '../../../../../shared/compliance';
import { useSubjects } from '../entities';
import { ConfigCard } from './config/configParts';
import { AlertsSection } from './lists/AlertsSection';
import { AddListDialog, RescreenDialog } from './lists/ListDialogs';
import { ScreeningHistory } from './lists/ScreeningHistory';
import { UploadListDialog } from './lists/UploadListDialog';
import { count, listAge, useScreeningSettings } from './lists/listHelpers';
import { NIGHTLY_TIME } from './lists/nightly';

export function ListsPage({ pages }: { pages: CompliancePages }) {
  const lists = useLists();
  const access = useComplianceAccess();
  const settings = useScreeningSettings();
  const { byId } = useSubjects();
  const [uploading, setUploading] = useState<StoredList | null>(null);
  const [screening, setScreening] = useState<StoredList | null>(null);
  const [adding, setAdding] = useState(false);
  const { confirm, confirmDialog } = useConfirm();
  const remove = useComplianceMutation(complianceApi.deleteList);

  if (lists.isLoading) return <LoadingRows rows={6} label="Loading the screening lists" />;
  if (!lists.data) {
    return <LoadFailed what="The screening lists" onRetry={() => void lists.refetch()} />;
  }

  const all = lists.data.lists;
  const aged = all.map((list) => ({ list, age: listAge(list, settings.staleDays) }));
  const urgent = aged.filter((x) => x.age.urgent);
  const stale = aged.filter((x) => x.age.state === 'stale');

  const deleteList = async (list: StoredList) => {
    const ok = await confirm({
      title: `Delete “${list.name}”?`,
      description:
        'New reports stop checking against it. Finalised reports still show that they were checked against it.',
      confirmLabel: 'Delete list',
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(list.id, {
      onSuccess: () => toast.success(`${list.name} deleted`),
      onError: (error) => toast.error(errorText(error)),
    });
  };

  return (
    <div className="grid gap-5">
      {urgent.length > 0 && (
        <Notice
          kind="error"
          title={
            urgent.length === 1
              ? `${urgent[0].list.name} has never been uploaded.`
              : `${urgent.length} lists required by FICA have never been uploaded.`
          }
          action={
            access.canEdit && urgent.length === 1 ? (
              <DsButton size="sm" onClick={() => setUploading(urgent[0].list)}>
                Upload it now
              </DsButton>
            ) : undefined
          }
        >
          Until {urgent.length === 1 ? 'it is' : 'they are'} loaded, nobody is checked against{' '}
          {urgent.length === 1 ? 'it' : 'them'}, and every report says so.
        </Notice>
      )}
      {stale.map(({ list, age }) => (
        <Notice
          key={list.id}
          kind="attention"
          title={`${list.name} is ${age.days} days old.`}
          action={
            access.canEdit ? (
              <DsButton size="sm" onClick={() => setUploading(list)}>
                Upload new version
              </DsButton>
            ) : undefined
          }
        >
          Screening still runs, but each report will show that this list was out of date.
        </Notice>
      ))}

      <AlertsSection
        alerts={lists.data.alerts}
        pages={pages}
        canEdit={access.canEdit}
        // An alert about a person behind a company or trust opens the entity.
        kindOf={(id) => byId.get(entityIdOfSubject(id))?.kind ?? 'individual'}
      />

      <section aria-labelledby="screening-lists-title" className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="screening-lists-title" className="ds-h2">
              Screening lists
            </h2>
            <p className="ds-meta">
              Every report records which version of each list it was checked against. A person
              uploads each new version: lists are not fetched from their publishers.
            </p>
          </div>
          {access.canEdit && (
            <DsButton size="sm" onClick={() => setAdding(true)}>
              Add list
            </DsButton>
          )}
        </div>

        <ul className="grid gap-3 md:grid-cols-2">
          {aged.map(({ list, age }) => (
            <li key={list.id}>
              <DsCard className="flex h-full flex-col">
                <div className="grid flex-1 content-start gap-3 p-4 sm:p-5">
                  <div>
                    <h3 className="text-[15px] font-semibold text-nw-ink">{list.name}</h3>
                    <p className="ds-meta">{list.publisher || 'No publisher recorded'}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <DsPill>{LIST_TYPE_LABELS[list.type]}</DsPill>
                    {list.required && <DsPill tone="brand">Required by FICA</DsPill>}
                    {list.editable && <DsPill>Your own list</DsPill>}
                    <DsPill tone={age.tone}>{age.label}</DsPill>
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-xs font-semibold text-nw-text-3">
                        {list.editable ? 'Last changed' : 'Version'}
                      </dt>
                      <dd className="text-nw-ink">
                        {list.versionDate ? formatDate(list.versionDate) : 'None yet'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold text-nw-text-3">Entries</dt>
                      <dd className="tabular-nums text-nw-ink">{count(list.entries)}</dd>
                    </div>
                  </dl>
                  {age.urgent && (
                    <p className="text-[13px] font-medium text-red-700">
                      Required by law and empty. No report can be finalised until it is uploaded.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-nw-line-soft px-4 py-3 sm:px-5">
                  <DsButton
                    size="sm"
                    aria-label={`Open ${list.name}`}
                    onClick={() => pages.openList(list.id)}
                  >
                    Open
                  </DsButton>
                  {access.canEdit && !list.editable && (
                    <DsButton
                      size="sm"
                      aria-label={`Upload new version of ${list.name}`}
                      onClick={() => setUploading(list)}
                    >
                      Upload new version
                    </DsButton>
                  )}
                  {access.canEdit && list.entries > 0 && (
                    <DsButton
                      size="sm"
                      variant="ghost"
                      aria-label={`Screen everyone against ${list.name}`}
                      onClick={() => setScreening(list)}
                    >
                      Screen everyone
                    </DsButton>
                  )}
                  {access.canEdit && !list.required && !list.editable && (
                    <DsButton
                      size="sm"
                      variant="ghost"
                      className="ml-auto text-red-700"
                      aria-label={`Delete ${list.name}`}
                      disabled={remove.isPending}
                      onClick={() => void deleteList(list)}
                    >
                      Delete
                    </DsButton>
                  )}
                </div>
              </DsCard>
            </li>
          ))}
        </ul>
      </section>

      <ScreeningHistory lists={all} />

      <ConfigCard
        as="h3"
        title="Matching"
        hint="How a name is compared with a list. These settings are part of the RMCP."
        actions={
          <DsButton size="sm" variant="ghost" onClick={() => pages.openRmcp('config', 'reporting')}>
            Change in Configuration
          </DsButton>
        }
      >
        <ul className="ds-card-b grid gap-1.5 text-sm text-nw-text">
          <li>
            A name is a possible match from{' '}
            <b className="font-semibold text-nw-ink">{settings.matchThreshold ?? 85}% similarity</b>
            . Aliases on the list are compared too.
          </li>
          <li>
            Date of birth is{' '}
            <b className="font-semibold text-nw-ink">
              {settings.useDateOfBirth === false ? 'not used' : 'used'}
            </b>{' '}
            to rank namesakes. A close name is always shown.
          </li>
          <li>
            A list is marked out of date after{' '}
            <b className="font-semibold text-nw-ink">{settings.staleDays} days</b>.
          </li>
          <li className="text-[13px] text-nw-text-3">
            After a list changes, the nightly job screens everyone against it at {NIGHTLY_TIME},
            once the job is scheduled. A person can also start it here or after an upload. Lists are
            still uploaded by a person.
          </li>
        </ul>
      </ConfigCard>

      {uploading && <UploadListDialog list={uploading} onClose={() => setUploading(null)} />}
      {screening && <RescreenDialog list={screening} onClose={() => setScreening(null)} />}
      {adding && (
        <AddListDialog onClose={() => setAdding(false)} onAdded={(list) => setUploading(list)} />
      )}
      {confirmDialog}
    </div>
  );
}
