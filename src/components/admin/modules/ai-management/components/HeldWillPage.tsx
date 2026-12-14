/**
 * One will held for an adviser, as a page of its own (?tab=wills&will=<id>).
 *
 * The adviser reads why the rules held it and the drafted text, can download
 * the draft as it will print, and issues it to the client: the will becomes
 * the document to sign, with its verification code on every page, and the
 * client can then download it. A will is issued once and never changed after.
 */
import { useRef, useState } from 'react';
import { ArrowLeft, Download, Loader2, ShieldCheck } from 'lucide-react';

import { saveFile } from '../../../../../utils/platform/saveFile';
import { willsApi, WillsApiError } from '../../../../../utils/wills/willsApi';
import { Button } from '../../../../ui/button';
import { WillText } from '../../../../portal/will-builder/WillText';
import { ErrorState, Notice, useConfirm } from '../../../layout/page';
import { useHeldWill, useHeldWills, useReleaseWill } from '../hooks';
import { draftedOn } from './heldWillDates';

interface HeldWillPageProps {
  id: string;
  onBack: () => void;
}

export function HeldWillPage({ id, onBack }: HeldWillPageProps) {
  const { data: view, isLoading, isError, error, refetch } = useHeldWill(id);
  // The will's own text does not carry a name the page can show, so it takes
  // the name from the list, and keeps it once the will has left the list.
  const { data: list } = useHeldWills();
  const named = useRef<string | null>(null);
  named.current = list?.find((will) => will.id === id)?.name ?? named.current;
  const release = useReleaseWill();
  const { confirm, confirmDialog } = useConfirm();
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);

  const back = (
    <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      All held wills
    </Button>
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        {back}
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-purple-600" aria-label="Loading" />
        </div>
      </div>
    );
  }

  if (isError || !view) {
    const missing = error instanceof WillsApiError && error.status === 404;
    return (
      <div className="space-y-4">
        {back}
        <ErrorState
          title={missing ? 'This will was not found' : "Couldn't open the will"}
          description={
            missing
              ? 'The address may be incomplete.'
              : 'Something went wrong while loading. Nothing has changed.'
          }
          onRetry={missing ? undefined : () => void refetch()}
        />
      </div>
    );
  }

  const name = named.current;
  const reasons = view.assessment.issues.filter((issue) => issue.severity === 'review');
  const held = view.status === 'held_for_review';

  const download = async () => {
    setDownloading(true);
    setDownloadFailed(false);
    try {
      saveFile(await willsApi.previewPdf(view.id), 'will-draft.pdf');
    } catch {
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  };

  const issue = async () => {
    const ok = await confirm({
      title: 'Issue this will to the client?',
      description:
        'It becomes the document to sign, with a verification code on every page, and the client can download and print it. A will is issued once: it cannot be changed after.',
      confirmLabel: 'Issue the will',
    });
    if (ok) release.mutate(view.id);
  };

  return (
    <div className="space-y-6">
      {back}

      <header className="space-y-1">
        <h2 className="text-xl font-semibold text-gray-900 break-words">{name ?? 'Held will'}</h2>
        {view.draftedAt ? (
          <p className="text-sm text-gray-500">Drafted {draftedOn(view.draftedAt)}</p>
        ) : null}
      </header>

      {view.status === 'issued' && view.issue ? (
        <Notice
          title={
            <>
              Issued on {draftedOn(view.issue.issuedAt)}, code{' '}
              <span className="whitespace-nowrap">{view.issue.code}</span>.
            </>
          }
        >
          The client can download it to print and sign.
        </Notice>
      ) : null}
      {!held && view.status !== 'issued' ? (
        <Notice title="This will is no longer waiting for an adviser." />
      ) : null}

      {reasons.length > 0 ? (
        <section className="bg-white rounded-xl border border-gray-100 shadow-sm p-4 sm:p-5">
          <h3 className="text-sm font-semibold text-gray-900">
            {held ? 'Why it waits for an adviser' : 'Why the rules held it for an adviser'}
          </h3>
          <ul className="mt-3 space-y-3">
            {reasons.map((reason, index) => (
              <li key={`${reason.code}-${reason.subjectId ?? index}`} className="text-sm">
                <p className="font-medium text-gray-900">{reason.title}</p>
                <p className="mt-0.5 text-gray-600">{reason.detail}</p>
                {reason.law ? <p className="mt-0.5 text-xs text-gray-500">{reason.law}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {held ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button type="button" onClick={() => void issue()} disabled={release.isPending}>
            {release.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            )}
            {release.isPending ? 'Issuing' : 'Issue to the client'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => void download()}
            disabled={downloading}
          >
            {downloading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            Download the draft
          </Button>
        </div>
      ) : null}
      {downloadFailed ? (
        <Notice kind="error" title="The draft could not be downloaded.">
          Try again.
        </Notice>
      ) : null}

      {view.will ? <WillText will={view.will} label="The text of the will" /> : null}

      {confirmDialog}
    </div>
  );
}
