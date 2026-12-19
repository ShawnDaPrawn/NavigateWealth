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
import { CARD, LBL, PILL } from '../ui/nw';

const COLUMNS =
  'lg:grid lg:grid-cols-[minmax(0,1fr)_9rem_10rem_7.5rem_auto] lg:items-center lg:gap-4';
const ICON_BUTTON =
  'inline-flex size-[44px] shrink-0 items-center justify-center rounded text-[#2f3747] hover:bg-[#f6f4ef] hover:text-[#6d28d9] focus-visible:outline-2 focus-visible:outline-[#6d28d9]';

export interface DocumentActions {
  open: (doc: DocumentItem) => void;
  favourite: (doc: DocumentItem) => void;
}

function Meta({ parts }: { parts: (string | undefined)[] }) {
  const text = parts.filter(Boolean).join(' · ');
  return text ? <span className="text-xs text-[#5e6676]">{text}</span> : null;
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
        <span className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[#0d1626]">
          {doc.title}
          {doc.status === 'new' && <span className={PILL.brand}>New</span>}
        </span>
        {showPack && doc.packTitle && (
          <span className="text-xs text-[#5e6676]">{doc.packTitle}</span>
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
      <span className="hidden text-sm text-[#2f3747] lg:block">{inPack ? '' : kindOf(doc)}</span>
      <span className="hidden text-sm text-[#2f3747] wrap-anywhere lg:block">
        {doc.policyNumber || ''}
      </span>
      <span className="hidden text-sm text-[#2f3747] tabular-nums lg:block">{date}</span>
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
        className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#fbfaf7] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#6d28d9] ${COLUMNS}`}
      >
        <span className="flex min-w-0 flex-1 items-start gap-2 wrap-anywhere">
          {open ? (
            <ChevronDown aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#5e6676]" />
          ) : (
            <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[#5e6676]" />
          )}
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[14px] font-semibold text-[#0d1626]">{pack.title}</span>
            <span className="text-xs text-[#5e6676]">
              {pack.documents.length} files
              <span className="lg:hidden"> · {[kind, date].filter(Boolean).join(' · ')}</span>
            </span>
          </span>
        </span>
        <span className="hidden text-sm text-[#2f3747] lg:block">{kind}</span>
        <span className="hidden lg:block" />
        <span className="hidden text-sm text-[#2f3747] tabular-nums lg:block">{date}</span>
        <span className="hidden w-[88px] lg:block" />
      </button>
      {open && (
        <ul className="divide-y divide-[#ece7de] border-t border-[#ece7de] bg-[#fbfaf7]">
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
  bare = false,
}: {
  rows: DocumentRow[];
  actions: DocumentActions;
  filtering: boolean;
  /** Inside a card of the page's own: no border of its own. */
  bare?: boolean;
}) {
  return (
    <div data-document-rows className={bare ? 'overflow-hidden' : `${CARD} overflow-hidden`}>
      <div
        aria-hidden="true"
        className={`hidden border-b border-[#ece7de] bg-[#fbfaf7] px-4 py-2.5 ${LBL} ${COLUMNS}`}
      >
        <span>Document</span>
        <span>Kind</span>
        <span>Policy</span>
        <span>Date</span>
        <span className="w-[88px] text-right">Download</span>
      </div>
      <ul className="divide-y divide-[#ece7de]">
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
