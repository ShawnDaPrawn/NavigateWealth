/** A finished record: the document as it was issued, its signatures, and its versions. */
import { useState } from 'react';
import { Download, Send } from 'lucide-react';
import { toast } from 'sonner';
import { formatDay, SA_TIME } from '../../../../../shared/formatting/format';
import {
  adviceRecordsApi,
  type ShownRecord,
} from '../../../../../utils/advice-records/adviceRecordsApi';
import {
  DsButton,
  DsCard,
  DsCardBody,
  DsCardHead,
  DsPage,
  Notice,
  useConfirm,
} from '../../../layout/page';
import { BackLink } from '../../../layout/page/FilterControls';
import { RecordHeader } from './RecordHeader';
import { RecordPreview } from './RecordPreview';
import { SendDialog } from './SendDialog';
import { signingTitle } from './sendForSignature';
import { SigningCard } from './SigningCard';
import { SourcesCard } from './SourcesCard';

const said = (error: unknown) =>
  error instanceof Error ? error.message : 'That did not work. Try again.';

export function FinishedRecord({
  shown,
  onShown,
  onDownload,
  onOpen,
  onClose,
}: {
  shown: ShownRecord;
  onShown: (shown: ShownRecord) => void;
  onDownload: () => Promise<void>;
  /** Opens another version. */
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const { record, versions, files, filed, signing } = shown;
  const state = signing?.state ?? null;
  const { confirm, confirmDialog } = useConfirm();
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const draft = versions.find(({ status }) => status === 'draft');

  const during = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(said(error));
    } finally {
      setBusy(false);
    }
  };
  const correct = async () => {
    if (draft) return onOpen(draft.id);
    const ok = await confirm({
      title: 'Start a new version?',
      description:
        'You get a draft with everything in this record, to correct and finish again. This version stays as it is.' +
        (state === 'waiting' ? ' It also stays out for signature until you recall it.' : ''),
      confirmLabel: 'Start new version',
    });
    if (ok) {
      await during(async () => onOpen((await adviceRecordsApi.newVersion(record.id)).record.id));
    }
  };

  const signedCopy = async () => {
    const { esignApi } = await import('../../esign');
    await esignApi.downloadDocument(signing!.envelopeId, `${signingTitle(record)}, signed`);
  };

  return (
    <DsPage>
      <BackLink label="Back to records" onClick={onClose} />
      <RecordHeader
        record={record}
        adviserName={record.content.adviser.name}
        signing={state}
        menu={
          state === 'signed'
            ? [{ label: 'Download without signatures', onSelect: () => void during(onDownload) }]
            : []
        }
        actions={
          <>
            <DsButton disabled={busy} onClick={() => void correct()}>
              {draft ? 'Open the new version' : 'New version'}
            </DsButton>
            {state === 'signed' ? (
              <DsButton variant="primary" disabled={busy} onClick={() => void during(signedCopy)}>
                <Download aria-hidden="true" />
                Download signed copy
              </DsButton>
            ) : (
              <DsButton disabled={busy} onClick={() => void during(onDownload)}>
                <Download aria-hidden="true" />
                Download PDF
              </DsButton>
            )}
            {(state === null || state === 'stopped') && (
              <DsButton variant="primary" disabled={busy} onClick={() => setSending(true)}>
                <Send aria-hidden="true" />
                {state ? 'Send again' : 'Send for signature'}
              </DsButton>
            )}
          </>
        }
      />
      {!filed && (
        <Notice
          kind="attention"
          title="This record is not with the client’s documents yet."
          action={
            <DsButton
              size="sm"
              disabled={busy}
              onClick={() =>
                void during(async () =>
                  onShown(await adviceRecordsApi.finish(record.id, record.revision)),
                )
              }
            >
              File it now
            </DsButton>
          }
        />
      )}
      <div className="@container">
        <div className="grid items-start gap-5 @4xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 rounded-[6px] bg-nw-paper-2 p-4 max-sm:p-2">
            <RecordPreview id={record.id} revision={record.revision} title="Record of Advice" />
          </div>
          <div className="grid min-w-0 gap-4">
            {signing && state && <SigningCard signing={signing} />}
            {versions.length > 1 && (
              <DsCard>
                <DsCardHead title="Versions" />
                <DsCardBody>
                  <ul className="m-0 grid list-none gap-2 p-0 text-sm">
                    {versions.map(({ id, version, status, finalisedAt }) => (
                      <li key={id} className="flex flex-wrap items-baseline justify-between gap-2">
                        {id === record.id ? (
                          <span className="font-semibold text-nw-ink">Version {version}</span>
                        ) : (
                          <button
                            type="button"
                            className="font-semibold text-nw-violet underline-offset-2 hover:underline"
                            onClick={() => onOpen(id)}
                          >
                            Version {version}
                          </button>
                        )}
                        <span className="text-[13px] text-nw-text-3">
                          {status === 'draft'
                            ? 'Draft'
                            : finalisedAt && formatDay(finalisedAt, SA_TIME)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </DsCardBody>
              </DsCard>
            )}
            <SourcesCard
              recordId={record.id}
              content={record.content}
              files={files}
              onFiles={() => undefined}
              busy={busy}
            />
          </div>
        </div>
      </div>
      {confirmDialog}
      {sending && <SendDialog shown={shown} onShown={onShown} onClose={() => setSending(false)} />}
    </DsPage>
  );
}
