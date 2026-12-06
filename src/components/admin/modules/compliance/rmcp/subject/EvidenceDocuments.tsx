/**
 * The files kept as evidence for one requirement: attach one, open one, remove
 * one. Files live in private storage; opening asks the server for a link that
 * works for ten minutes.
 */
import { useRef, useState } from 'react';
import { FileText, Loader2, Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import { DsButton, DsMeta, useConfirm } from '../../../../layout/page';
import type { EvidenceDocument } from '../../../../../../shared/compliance';
import { complianceApi, errorText } from '../../api';
import { useComplianceMutation } from '../../hooks';
import { formatDate } from '../../format';
import type { SubjectRef } from '../../pages';
import type { ChecklistRow } from './requirements';

const MAX_BYTES = 6 * 1024 * 1024;
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Why a file cannot be attached, or '' when it can. The server checks again. */
function refusal(file: File): string {
  if (!ALLOWED_TYPES.includes(file.type)) return 'Choose a PDF, JPG or PNG file.';
  if (file.size > MAX_BYTES) return `That file is ${sizeText(file.size)}. The limit is 6 MB.`;
  if (file.size === 0) return 'That file is empty.';
  return '';
}

/** Open a link in a new tab that cannot reach back into this page. */
function openInNewTab(url: string) {
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
}

export function EvidenceDocuments({
  subject,
  row,
  canChange,
}: {
  subject: SubjectRef;
  row: ChecklistRow;
  /** May attach and remove. Anyone who can see the record may open a document. */
  canChange: boolean;
}) {
  const documents = row.documents ?? [];
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState('');
  const [opening, setOpening] = useState('');
  // Kept on screen in case the browser stopped the new tab from opening.
  const [opened, setOpened] = useState<{ id: string; url: string } | null>(null);
  const { confirm, confirmDialog } = useConfirm();

  const attach = useComplianceMutation((file: File) =>
    complianceApi.attachEvidence(subject.id, subject.kind, row.id, file),
  );
  const remove = useComplianceMutation((documentId: string) =>
    complianceApi.removeEvidence(subject.id, row.id, documentId),
  );

  const choose = (file: File | undefined) => {
    if (!file) return;
    const problem = refusal(file);
    setError(problem);
    if (problem) return;
    setUploading(file.name);
    attach.mutate(file, {
      onSuccess: ({ record }) => {
        const nowDone = row.status === 'todo' && record.requirements[row.id]?.status === 'done';
        toast.success(
          nowDone ? 'Document attached and the requirement marked done' : 'Document attached',
        );
      },
      onError: (e) => setError(errorText(e, 'The document could not be attached. Try again.')),
      onSettled: () => setUploading(''),
    });
  };

  const view = async (document: EvidenceDocument) => {
    setError('');
    setOpening(document.id);
    try {
      const url = await complianceApi.evidenceUrl(subject.id, row.id, document.id);
      setOpened({ id: document.id, url });
      openInNewTab(url);
    } catch (e) {
      setError(errorText(e, 'The document could not be opened. Try again.'));
    } finally {
      setOpening('');
    }
  };

  const removeDocument = async (document: EvidenceDocument) => {
    const ok = await confirm({
      title: 'Remove this document?',
      description: `${document.name} is deleted from storage and from this requirement. This cannot be undone. A report that was already finalised keeps the file’s name in its own record.`,
      confirmLabel: 'Remove document',
    });
    if (!ok) return;
    setError('');
    remove.mutate(document.id, {
      onSuccess: () => toast.success('Document removed'),
      onError: (e) => setError(errorText(e, 'The document could not be removed. Try again.')),
    });
  };

  if (!canChange && documents.length === 0) return null;

  return (
    <div className="mt-2 grid gap-1.5">
      {documents.length > 0 && (
        <ul className="m-0 grid list-none gap-1 p-0" aria-label={`Documents for ${row.name}`}>
          {documents.map((document) => (
            <li
              key={document.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-nw-line-soft px-2.5 py-1.5"
            >
              <FileText className="size-4 shrink-0 text-nw-text-3" aria-hidden="true" />
              <span className="min-w-0 flex-1 basis-40">
                <span className="block break-all text-sm text-nw-ink">{document.name}</span>
                <DsMeta className="block">
                  {sizeText(document.size)} · uploaded {formatDate(document.uploadedAt)}
                  {document.uploadedBy ? ` by ${document.uploadedBy}` : ''}
                </DsMeta>
                {opened?.id === document.id && (
                  <a
                    href={opened.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-nw-violet underline underline-offset-2 sm:min-h-0"
                  >
                    Open {document.name} if it did not open (the link works for 10 minutes)
                  </a>
                )}
              </span>
              <span className="flex items-center gap-1">
                <DsButton
                  size="sm"
                  variant="ghost"
                  className="min-h-[44px] sm:min-h-0"
                  aria-label={`View ${document.name}`}
                  disabled={opening === document.id}
                  onClick={() => void view(document)}
                >
                  {opening === document.id ? 'Opening…' : 'View'}
                </DsButton>
                {canChange && (
                  <DsButton
                    size="sm"
                    variant="ghost"
                    className="min-h-[44px] sm:min-h-0"
                    aria-label={`Remove ${document.name}`}
                    disabled={remove.isPending}
                    onClick={() => void removeDocument(document)}
                  >
                    Remove
                  </DsButton>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canChange && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <input
            ref={input}
            type="file"
            className="sr-only"
            tabIndex={-1}
            accept={ACCEPT}
            aria-label={`Attach a document: ${row.name}`}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              // The same file can be chosen again after a failure.
              e.target.value = '';
            }}
          />
          <DsButton
            size="sm"
            className="min-h-[44px] sm:min-h-0"
            disabled={attach.isPending}
            onClick={() => input.current?.click()}
          >
            <Paperclip className="size-3.5" aria-hidden="true" />
            Attach a document
          </DsButton>
          {uploading ? (
            <span role="status" className="flex items-center gap-1.5 text-[13px] text-nw-text-2">
              <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
              <span className="break-all">Uploading {uploading}…</span>
            </span>
          ) : (
            <DsMeta>PDF, JPG or PNG, up to 6 MB.</DsMeta>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-red-700">
          {error}
        </p>
      )}
      {confirmDialog}
    </div>
  );
}
