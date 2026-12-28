/**
 * The Documents page's own cards, in the parts of the client's Home:
 *
 *   - the figures across their documents (how many, how many not yet opened,
 *     how many waiting for their signature, and the latest);
 *   - the documents they starred, for the rail.
 *
 * Guidelines refs: §8.7 (portal parts), §8.8 (44px to tap)
 */
import { Star } from 'lucide-react';
import { HeroFigure } from '../../pages/productsServices/PoliciesHero';
import type { DocumentItem } from '../usePortalDocuments';
import { formatDocumentDate, kindOf } from './documentsView';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Whether the client's signature requests were read. Until then "0" would be a guess. */
export type SignatureLookup = 'known' | 'loading' | 'failed';

const NOT_KNOWN: Record<Exclude<SignatureLookup, 'known'>, string> = {
  loading: 'Checking',
  failed: 'Could not be checked just now',
};

export function DocumentsHero({
  documents,
  toSign,
  lookup,
}: {
  documents: readonly DocumentItem[];
  toSign: number;
  lookup: SignatureLookup;
}) {
  const unopened = documents.filter((d) => d.status === 'new').length;
  const latest = [...documents].sort(
    (a, b) => new Date(b.uploadDate).getTime() - new Date(a.uploadDate).getTime(),
  )[0];
  return (
    <section aria-label="Across your documents" className="ds-card overflow-hidden">
      <dl className="grid grid-cols-2 [&>div+div]:border-nw-line-soft max-lg:[&>div:nth-child(n+3)]:border-t max-lg:[&>div:nth-child(even)]:border-l lg:grid-cols-4 lg:[&>div+div]:border-l">
        <HeroFigure
          label="Documents"
          value={String(documents.length)}
          meta="Shared with you by us"
        />
        <HeroFigure
          label="Not opened yet"
          value={String(unopened)}
          meta={unopened === 0 ? 'You have opened them all' : 'Marked new in the list'}
        />
        <HeroFigure
          label="To sign"
          value={lookup === 'known' ? String(toSign) : '—'}
          meta={
            lookup !== 'known'
              ? NOT_KNOWN[lookup]
              : toSign === 0
                ? 'Nothing waiting for you'
                : count(toSign, 'request', 'requests')
          }
        />
        <HeroFigure
          label="Latest"
          value={latest ? formatDocumentDate(latest.uploadDate) : '—'}
          meta={latest ? latest.title : 'Nothing shared yet'}
        />
      </dl>
    </section>
  );
}

/** The documents the client starred, newest first, each one opening it. */
export function StarredCard({
  documents,
  onOpen,
}: {
  documents: readonly DocumentItem[];
  onOpen: (doc: DocumentItem) => void;
}) {
  const starred = documents
    .filter((d) => d.isFavourite)
    .sort((a, b) => new Date(b.uploadDate).getTime() - new Date(a.uploadDate).getTime());
  return (
    <section aria-labelledby="documents-starred" className="ds-card min-w-0 overflow-hidden">
      <div className="ds-card-h">
        <div className="min-w-0">
          <h2 id="documents-starred" className="ds-h2">
            Starred
          </h2>
          <p className="ds-meta">
            {starred.length === 0 ? 'None yet' : count(starred.length, 'document', 'documents')}
          </p>
        </div>
      </div>
      {starred.length === 0 ? (
        <p className="flex items-center gap-2 px-5 py-4 text-[14px] leading-[21px] text-nw-text">
          <Star aria-hidden="true" className="size-4 shrink-0 text-nw-muted" />
          Star a document in the list to keep it here.
        </p>
      ) : (
        <ul aria-label="Starred documents">
          {starred.map((doc) => (
            <li key={doc.id} className="border-t border-nw-line-soft first:border-t-0">
              <button
                type="button"
                onClick={() => onOpen(doc)}
                className="flex min-h-[44px] w-full flex-col px-5 py-3 text-left hover:bg-nw-paper-3 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-nw-violet"
              >
                <span className="text-[14px] font-semibold text-nw-ink">{doc.title}</span>
                <span className="ds-meta">
                  {[kindOf(doc), formatDocumentDate(doc.uploadDate)].filter(Boolean).join(' · ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
