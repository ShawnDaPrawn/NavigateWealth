/**
 * A form's own page (?form=<id>): the form as it prints, blank or filled with
 * a client's details and any answers typed here, and what is done with a
 * finished form: download it, send it to a client to fill in, or edit it in
 * the builder.
 *
 * Several forms open here together (?form=<id>,<id>): they fill from the same
 * client and download as one PDF, each starting on a new page. An uploaded
 * PDF among them prints its pages after the forms built here, filled on the
 * server from the same client.
 *
 * A pack opens here too (?pack=<id>): its forms, under its name.
 */
import React, { Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { Download, FileText, Keyboard, Loader2, PencilLine, Send } from 'lucide-react';
import { toast } from 'sonner';
import { BASE_PDF_CSS } from '../../../../../shared/pdf';
import { printPdfPreview } from '../../../../../shared/pdf/pdfPrint';
import { DsButton, DsPill, DsSegmented, SoonBadge } from '../../../../layout/page';
import { useCurrentUserPermissions } from '../../../personnel';
import { LETTER_CSS } from '../../templates/LetterheadPdfLayout';
import type { FormDefinition } from '../../types';
import { BackLink } from '../BackLink';
import { BreadcrumbTrail } from '../BreadcrumbTrail';
import { recordBoxes } from './recordBoxes';
import { FillSummary } from './FillSummary';
import { FitToWidth, FormPages } from './FormPages';
import { givenAnswers } from './givenAnswers';
import type { DrawState } from '../../../../../shared/pdf/PdfPreview';
import { TypedAnswers } from './TypedAnswers';
import { UploadedFormFillNote } from './UploadedFillNote';
import {
  downloadTitle,
  formatDay,
  isArchived,
  isUploaded,
  kindOf,
  prefillData,
  type PickedClient,
} from './formLibrary';

const ClientPicker = React.lazy(() =>
  import('../../../../../shared/ClientPicker').then((m) => ({ default: m.ClientPicker })),
);
const SendFormDialog = React.lazy(() =>
  import('../../builder/shell/SendFormDialog').then((m) => ({ default: m.SendFormDialog })),
);

type Fill = 'blank' | 'client';

const FILL_OPTIONS = [
  { value: 'blank', label: 'Blank' },
  { value: 'client', label: 'A client’s details' },
] as const;

interface FormViewProps {
  /** The forms to show, in order: one, or several to download together. */
  forms: FormDefinition[];
  /** The breadcrumb's first step: the forms page. */
  rootLabel: string;
  canEdit: boolean;
  /** Open with "A client's details" chosen, ready to pick the client. */
  startFilling?: boolean;
  onBack: () => void;
  onEdit: (form: FormDefinition) => void;
  /**
   * The pack these forms are, by name, and how many of its forms are no
   * longer on the forms page (the PDF leaves them out). `onEdit` renames it
   * or changes its forms, for those who may.
   */
  pack?: { name: string; missing: number; onEdit?: () => void };
}

export function FormView({
  forms,
  rootLabel,
  canEdit,
  startFilling = false,
  onBack,
  onEdit,
  pack,
}: FormViewProps) {
  // A pack is its forms together, even when only one of them is left.
  const single = !pack && forms.length === 1 ? forms[0] : null;
  const title = pack?.name ?? (single ? single.name : `${forms.length} forms`);
  const [fill, setFill] = useState<Fill>(startFilling ? 'client' : 'blank');
  const [client, setClient] = useState<PickedClient | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState<Record<string, unknown>>({});
  const [sending, setSending] = useState(false);
  const [wordBusy, setWordBusy] = useState(false);
  const pages = useRef<HTMLDivElement>(null);
  const [drawState, setDrawState] = useState<DrawState>('drawing');
  const ready = drawState === 'drawn';
  const { isSuperAdmin } = useCurrentUserPermissions();

  const filledFor = fill === 'client' ? client : null;
  const data = useMemo(() => prefillData(filledFor), [filledFor]);
  // Typed answers belong to what the form is filled with: another client, no
  // client or the blank form starts them again, so one client's answers never
  // print over another's details. Reset while rendering, not in an effect, so
  // no frame shows the mix.
  const fillFor = filledFor?.id ?? 'blank';
  const [typedFor, setTypedFor] = useState(fillFor);
  if (typedFor !== fillFor) {
    setTypedFor(fillFor);
    setTyped({});
  }
  // A letter has no questions; the built forms do.
  const answerable = useMemo(
    () => forms.filter((form) => form.renderer !== 'letter' && (form.blocks?.length ?? 0) > 0),
    [forms],
  );
  const answer = useCallback(
    (key: string, value: unknown) => setTyped((prev) => ({ ...prev, [key]: value })),
    [],
  );
  const clearAnswers = useCallback(() => setTyped({}), []);
  // Everything typed goes over the details, a box cleared to nothing too. The
  // form prints as answered (the questions the answers skip left out) only
  // once something is answered: until then it is to fill in by hand, every
  // question in.
  const shown = useMemo(() => ({ ...data, ...typed }), [data, typed]);
  const answers = givenAnswers(typed).length > 0 ? typed : undefined;
  const hasLetter = forms.some((form) => form.renderer === 'letter');
  const built = useMemo(() => forms.filter((form) => !isUploaded(form)), [forms]);
  const uploaded = useMemo(() => forms.filter(isUploaded), [forms]);
  const boxes = useMemo(() => recordBoxes(built), [built]);
  // With uploaded PDFs in the download, each fill note says which forms it is about.
  const builtLabel =
    uploaded.length === 0
      ? undefined
      : built.length === 1
        ? built[0].name
        : `The ${built.length} forms built here`;
  const letter = single?.renderer === 'letter' ? single : null;
  // A sent form is filled in online; an archived one may not be sent.
  const sendable = isSuperAdmin && !!single && !letter && !isArchived(single);

  const download = () => {
    const opened = printPdfPreview({
      root: pages.current,
      title: downloadTitle(forms, filledFor, pack?.name),
      pageSize: 'A4',
      orientation: 'portrait',
      layoutCss: hasLetter ? LETTER_CSS : BASE_PDF_CSS,
      isLetter: hasLetter,
    });
    if (!opened) {
      toast.error('The PDF could not open', {
        description: 'Allow pop-ups for this site, then try again.',
      });
    }
  };

  const downloadWord = async () => {
    if (!letter?.letterMeta || !letter.blocks) return;
    setWordBusy(true);
    try {
      const { exportLetterAsDocx } = await import('../../templates/letterDocxExport');
      const name = downloadTitle(forms, filledFor);
      await exportLetterAsDocx(letter.blocks, letter.letterMeta, name, data);
    } catch (error) {
      console.error('[FormView] Word export failed:', error);
      toast.error('The Word document could not be made');
    } finally {
      setWordBusy(false);
    }
  };

  const meta = single
    ? [kindOf(single), single.updatedAt && `updated ${formatDay(single.updatedAt)}`]
        .filter(Boolean)
        .join(' · ')
    : `${pack ? `A pack of ${forms.length} ${forms.length === 1 ? 'form' : 'forms'}. ` : ''}They download as one PDF, each form starting on a new page.`;

  return (
    <div className="flex flex-col gap-5">
      <BreadcrumbTrail trail={[{ label: rootLabel, onClick: onBack }, { label: title }]} />
      <BackLink label="Back to forms" onClick={onBack} />

      {/* The pages put BASE_PDF_CSS on the screen, whose unlayered .flex-col
          beats sm:flex-row (resources README): the header wraps instead. */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 grow basis-[18rem]">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-2xl font-semibold text-nw-ink">{title}</h1>
            {single && isArchived(single) && <DsPill>Archived</DsPill>}
          </div>
          <p className="mt-1 text-[13px] text-nw-text-3">{meta}</p>
          {pack && pack.missing > 0 && (
            <p role="status" className="ds-notice attn mt-2">
              {pack.missing === 1
                ? 'One form in this pack is no longer on the forms page, so the PDF leaves it out.'
                : `${pack.missing} forms in this pack are no longer on the forms page, so the PDF leaves them out.`}
            </p>
          )}
          {!single && (
            <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm text-nw-text-2">
              {forms.map((form) => (
                <li key={form.id}>{form.name}</li>
              ))}
            </ol>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pack?.onEdit && (
            <DsButton className="max-sm:min-h-[44px]" onClick={pack.onEdit}>
              <PencilLine className="h-4 w-4" aria-hidden="true" />
              Edit pack
            </DsButton>
          )}
          {single && canEdit && (
            <DsButton className="max-sm:min-h-[44px]" onClick={() => onEdit(single)}>
              <PencilLine className="h-4 w-4" aria-hidden="true" />
              {letter ? 'Edit letter' : 'Edit form'}
            </DsButton>
          )}
          {sendable && (
            <DsButton className="max-sm:min-h-[44px]" onClick={() => setSending(true)}>
              <Send className="h-4 w-4" aria-hidden="true" />
              Send to a client
              <SoonBadge />
            </DsButton>
          )}
          {letter?.letterMeta && (
            <DsButton
              className="max-sm:min-h-[44px]"
              disabled={wordBusy}
              onClick={() => void downloadWord()}
            >
              {wordBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="h-4 w-4" aria-hidden="true" />
              )}
              {wordBusy ? 'Preparing' : 'Download Word'}
            </DsButton>
          )}
          <DsButton
            variant="primary"
            className="max-sm:min-h-[44px]"
            disabled={!ready}
            title={
              ready
                ? undefined
                : drawState === 'failed'
                  ? 'A form could not be drawn: see below'
                  : 'The forms are still loading'
            }
            onClick={download}
          >
            {drawState !== 'drawing' ? (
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
          {answerable.length > 0 && (
            <DsButton
              size="sm"
              className="ml-auto"
              aria-expanded={typing}
              aria-controls="nw-typed-answers"
              onClick={() => setTyping((on) => !on)}
            >
              <Keyboard className="h-4 w-4" aria-hidden="true" />
              {typing ? 'Hide answers' : 'Type answers'}
            </DsButton>
          )}
        </div>
        {fill === 'client' && (
          <div className="ds-card-b">
            <Suspense fallback={<Loader2 className="h-5 w-5 animate-spin text-nw-violet" />}>
              <ClientPicker selectedClient={client} onSelect={setClient} />
            </Suspense>
            {client && built.length > 0 && (
              <FillSummary
                client={client}
                boxes={boxes}
                data={data}
                hasLetter={hasLetter}
                several={built.length > 1}
                label={builtLabel}
              />
            )}
            {client &&
              uploaded.map((form) => (
                <UploadedFormFillNote key={form.id} form={form} client={client} />
              ))}
          </div>
        )}
      </section>

      {typing && answerable.length > 0 && (
        <TypedAnswers
          id="nw-typed-answers"
          forms={answerable}
          data={data}
          typed={typed}
          onChange={answer}
          onClear={clearAnswers}
        />
      )}

      <div ref={pages} className="rounded-lg bg-nw-paper-3 p-3 sm:p-6">
        <FitToWidth>
          <FormPages
            forms={forms}
            data={shown}
            answers={answers}
            client={filledFor}
            onStateChange={setDrawState}
          />
        </FitToWidth>
      </div>

      {single && sending && (
        <Suspense fallback={null}>
          <SendFormDialog
            open={sending}
            onOpenChange={setSending}
            resourceId={single.id}
            formName={single.name}
            blocks={single.blocks ?? []}
          />
        </Suspense>
      )}
    </div>
  );
}
