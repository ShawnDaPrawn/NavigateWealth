/**
 * The client's documents as one table: name, kind, policy, date and the
 * download. On a phone each row folds to the name over "kind · date", as in
 * the design (`DocumentsPhone`). A pack of several files opens in place.
 *
 * Guidelines refs: §8.7 (phone and desktop equal), §8.8 (44px targets)
 */
import { useState } from 'react';
import { ArrowUpRight, ChevronDown, ChevronRight, Download, Star } from 'lucide-react';
import type { DocumentItem } from '../usePortalDocuments';
import {
  formatDocumentDate,
  formatFileSize,
  isPack,
  kindOf,
  type DocumentPack,
  type DocumentRow,
} from './documentsView';

const COLUMNS =
  'lg:grid lg:grid-cols-[minmax(0,1fr)_9rem_10rem_7.5rem_auto] lg:items-center lg:gap-4';
const ICON_BUTTON =
  'inline-flex size-[44px] shrink-0 items-center justify-center rounded text-gray-700 hover:bg-gray-100 hover:text-[#6d28d9] focus-visible:outline-2 focus-visible:outline-[#6d28d9]';

export interface DocumentActions {
  open: (doc: DocumentItem) => void;
  favourite: (doc: DocumentItem) => void;
}

function Meta({ parts }: { parts: (string | undefined)[] }) {
  const text = parts.filter(Boolean).join(' · ');
  return text ? <span className="text-xs text-gray-500">{text}</span> : null;
}

function DocumentLine({
  doc,
  actions,
  inPack,
  showPack,
}: {
  doc: DocumentItem;
  actions: DocumentActions;
  inPack?: boolean;
  showPack?: boolean;
}) {
  const date = formatDocumentDate(doc.uploadDate);
  const verb = doc.type === 'link' ? 'Open' : 'Download';
  return (
    <li className={`flex items-center gap-3 px-4 py-3 ${COLUMNS} ${inPack ? 'lg:pl-10' : ''}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
          {doc.title}
          {doc.status === 'new' && (
            <span className="rounded bg-[#ede9fe] px-1.5 text-xs font-semibold text-[#5b21b6]">
              New
            </span>
          )}
        </span>
        {showPack && doc.packTitle && (
          <span className="text-xs text-gray-500">{doc.packTitle}</span>
        )}
        <span className="lg:hidden">
          <Meta parts={[inPack ? undefined : kindOf(doc), doc.policyNumber, date]} />
        </span>
        {inPack && (
          <span className="hidden lg:block">
            <Meta parts={[doc.fileName, formatFileSize(doc.fileSize)]} />
          </span>
        )}
      </div>
      <span className="hidden text-sm text-gray-700 lg:block">{inPack ? '' : kindOf(doc)}</span>
      <span className="hidden text-sm text-gray-700 wrap-anywhere lg:block">
        {doc.policyNumber || ''}
      </span>
      <span className="hidden text-sm text-gray-700 tabular-nums lg:block">{date}</span>
      <span className="flex items-center">
        <button
          type="button"
          className={ICON_BUTTON}
          aria-pressed={!!doc.isFavourite}
          aria-label={`Favourite ${doc.title}`}
          onClick={() => actions.favourite(doc)}
        >
          <Star
            aria-hidden="true"
            className={`size-5 ${doc.isFavourite ? 'fill-[#6d28d9] text-[#6d28d9]' : ''}`}
          />
        </button>
        <button
          type="button"
          className={ICON_BUTTON}
          aria-label={`${verb} ${doc.title}`}
          onClick={() => actions.open(doc)}
        >
          {doc.type === 'link' ? (
            <ArrowUpRight aria-hidden="true" className="size-5" />
          ) : (
            <Download aria-hidden="true" className="size-5" />
          )}
        </button>
      </span>
    </li>
  );
}

function PackLine({ pack, actions }: { pack: DocumentPack; actions: DocumentActions }) {
  const [open, setOpen] = useState(false);
  const date = formatDocumentDate(pack.date);
  const kind = pack.category || 'General';
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#6d28d9] ${COLUMNS}`}
      >
        <span className="flex min-w-0 flex-1 items-start gap-2 wrap-anywhere">
          {open ? (
            <ChevronDown aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-gray-500" />
          ) : (
            <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-gray-500" />
          )}
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium text-gray-900">{pack.title}</span>
            <span className="text-xs text-gray-500">
              {pack.documents.length} files
              <span className="lg:hidden"> · {[kind, date].filter(Boolean).join(' · ')}</span>
            </span>
          </span>
        </span>
        <span className="hidden text-sm text-gray-700 lg:block">{kind}</span>
        <span className="hidden lg:block" />
        <span className="hidden text-sm text-gray-700 tabular-nums lg:block">{date}</span>
        <span className="hidden w-[88px] lg:block" />
      </button>
      {open && (
        <ul className="divide-y divide-gray-100 border-t border-gray-100 bg-gray-50/60">
          {pack.documents.map((doc) => (
            <DocumentLine key={doc.id} doc={doc} actions={actions} inPack />
          ))}
        </ul>
      )}
    </li>
  );
}

export function DocumentRows({
  rows,
  actions,
  filtering,
}: {
  rows: DocumentRow[];
  actions: DocumentActions;
  filtering: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
      <div
        aria-hidden="true"
        className={`hidden border-b border-gray-200 bg-gray-50 px-4 py-2 text-xs font-medium uppercase tracking-wide text-gray-500 ${COLUMNS}`}
      >
        <span>Document</span>
        <span>Kind</span>
        <span>Policy</span>
        <span>Date</span>
        <span className="w-[88px] text-right">Download</span>
      </div>
      <ul className="divide-y divide-gray-100">
        {rows.map((row) =>
          isPack(row) ? (
            <PackLine key={row.id} pack={row} actions={actions} />
          ) : (
            <DocumentLine key={row.id} doc={row} actions={actions} showPack={filtering} />
          ),
        )}
      </ul>
    </div>
  );
}
