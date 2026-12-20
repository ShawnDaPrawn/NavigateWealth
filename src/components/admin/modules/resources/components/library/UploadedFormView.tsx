/**
 * An uploaded form's page: a provider's PDF (an Allan Gray application, say),
 * shown as it is, blank or filled from a client's record, and downloaded.
 *
 * The PDF's own boxes are filled on the server (POST /form-templates/:id/fill),
 * from the boxes linked to the client record. "Link the boxes" opens the page
 * that links them (LinkBoxesView); this page says how many are linked and
 * which details the client's record does not hold.
 */
import React, { Suspense, useState } from 'react';
import { Download, Link2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Checkbox } from '../../../../../ui/checkbox';
import { Label } from '../../../../../ui/label';
import { DsButton, DsPill, DsSegmented, ErrorState } from '../../../../layout/page';
import { fillFormTemplate } from '../../../../../../services/form-prefill-api';
import type { FormDefinition } from '../../types';
import { BackLink } from '../BackLink';
import { BreadcrumbTrail } from '../BreadcrumbTrail';
import type { PickedClient } from './clientRecord';
import { downloadTitle, formatDay, isArchived, kindOf } from './formLibrary';
import { PdfPreview } from './PdfPreview';
import { UploadedFillNote } from './UploadedFillNote';
import { fromBase64, useUploadedPdf } from './uploadedPdf';

const ClientPicker = React.lazy(() =>
  import('../../../../../shared/ClientPicker').then((m) => ({ default: m.ClientPicker })),
);

type Fill = 'blank' | 'client';

const FILL_OPTIONS = [
  { value: 'blank', label: 'Blank' },
  { value: 'client', label: 'A client’s details' },
] as const;

/** Saves the bytes as a file in the browser's downloads. */
function saveFile(bytes: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface UploadedFormViewProps {
  form: FormDefinition;
  rootLabel: string;
  canEdit: boolean;
  /** Opens ready to pick the client whose details fill it. */
  startFilling?: boolean;
  onBack: () => void;
  /** Opens the page that links the PDF's boxes to the client record. */
  onLinkBoxes?: () => void;
}

export function UploadedFormView({
  form,
  rootLabel,
  canEdit,
  startFilling = false,
  onBack,
  onLinkBoxes,
}: UploadedFormViewProps) {
  const [fill, setFill] = useState<Fill>(startFilling ? 'client' : 'blank');
  const [client, setClient] = useState<PickedClient | null>(null);
  const [keepCopy, setKeepCopy] = useState(false);
  const [saving, setSaving] = useState(false);

  const filledFor = fill === 'client' ? client : null;
  const {
    template,
    version,
    linked,
    filling,
    query: shown,
    bytes,
    filledCount,
    missing,
  } = useUploadedPdf(form, filledFor);
  const fileName = `${downloadTitle([form], filledFor)}.pdf`;

  const download = async () => {
    if (!bytes) return;
    if (!filling || !keepCopy || !filledFor) {
      saveFile(bytes, fileName);
      return;
    }
    // The copy kept is the one downloaded: filled once, then both saved.
    setSaving(true);
    try {
      const result = await fillFormTemplate(template.id, filledFor.id, {
        attachToDocuments: true,
      });
      saveFile(fromBase64(result.filledBase64), fileName);
      toast.success('Saved to the client’s documents');
    } catch (error) {
      toast.error('The form could not be filled', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const meta = [
    kindOf(form),
    form.updatedAt && `updated ${formatDay(form.updatedAt)}`,
    linked.length === 0
      ? 'no box linked to the client record'
      : `${linked.length} of ${template.fields.length} boxes linked to the client record`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="flex flex-col gap-5">
      <BreadcrumbTrail trail={[{ label: rootLabel, onClick: onBack }, { label: form.name }]} />
      <BackLink label="Back to forms" onClick={onBack} />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 grow basis-[18rem]">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-2xl font-semibold text-nw-ink">{form.name}</h1>
            {isArchived(form) && <DsPill>Archived</DsPill>}
          </div>
          <p className="mt-1 text-[13px] text-nw-text-3">{meta}</p>
          {form.description && <p className="mt-1 text-sm text-nw-text-2">{form.description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && onLinkBoxes && template.fields.length > 0 && (
            <DsButton className="max-sm:min-h-[44px]" onClick={onLinkBoxes}>
              <Link2 className="h-4 w-4" aria-hidden="true" />
              Link the boxes
            </DsButton>
          )}
          <DsButton
            variant="primary"
            className="max-sm:min-h-[44px]"
            disabled={!bytes || saving}
            title={bytes ? undefined : 'The form is still loading'}
            onClick={() => void download()}
          >
            {bytes && !saving ? (
              <Download className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            Download PDF
          </DsButton>
        </div>
      </header>

      <section className="ds-card" aria-label="Fill with">
        <div className="ds-toolbar flex-wrap">
          <span className="text-sm font-medium text-nw-text-2">Fill with</span>
          <DsSegmented<Fill>
            label="Fill with"
            value={fill}
            onChange={setFill}
            options={FILL_OPTIONS}
          />
          {fill === 'client' && !client && (
            <span className="ds-meta">Choose the client below.</span>
          )}
        </div>
        {fill === 'client' && (
          <div className="ds-card-b">
            <Suspense fallback={<Loader2 className="h-5 w-5 animate-spin text-nw-violet" />}>
              <ClientPicker selectedClient={client} onSelect={setClient} />
            </Suspense>
            {client && (
              <UploadedFillNote
                client={client}
                linkedCount={linked.length}
                filledCount={filledCount}
                missing={missing}
              />
            )}
            {filling && (
              <div className="mt-3 flex items-center gap-2">
                <Checkbox
                  id="uploaded-form-keep-copy"
                  checked={keepCopy}
                  onCheckedChange={(on) => setKeepCopy(on === true)}
                />
                <Label htmlFor="uploaded-form-keep-copy" className="text-sm font-normal">
                  Save a copy to the client’s documents when downloading
                </Label>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="rounded-lg bg-nw-paper-3 p-3 sm:p-6">
        {shown.isError ? (
          <ErrorState
            title={filling ? 'The form could not be filled' : 'The PDF could not load'}
            onRetry={() => void shown.refetch()}
            details={shown.error instanceof Error ? shown.error.message : undefined}
          />
        ) : bytes ? (
          <PdfPreview
            key={`${version}:${filling ? filledFor?.id : 'blank'}`}
            bytes={bytes}
            title={form.name}
          />
        ) : (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-nw-text-2">
            <Loader2 className="h-5 w-5 animate-spin text-nw-violet" aria-hidden="true" />
            {filling ? 'Filling the form' : 'Opening the PDF'}
          </div>
        )}
      </div>
    </div>
  );
}
