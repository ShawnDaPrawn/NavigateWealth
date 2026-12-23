/**
 * Documents — what the client has to sign, then every document the practice
 * holds for them: policy schedules, tax certificates, advice and signed forms.
 *
 * The page lives at `/transactions-documents` (the route and links predate
 * it). Its Transactions tab never had provider data behind it and is gone.
 * Signature requests come from the same envelopes Home reads
 * (`portal/home/homeSignatures.ts`). The filters are the Document History
 * page's (`HistoryPage.tsx`): search, category and date range. A client can
 * star a document; opening a new one marks it viewed. Both are the only
 * fields the documents endpoint lets a client change.
 *
 * Laid out as Home: the figures across the documents, then the list in a
 * card with its filters, and beside it what is waiting to be signed and the
 * starred documents.
 *
 * Guidelines refs: §8.5 (no filler), §8.7 (phone and desktop equal)
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Search } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { BrandSectionLoader } from '../ui/brand-loader';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useClientEnvelopes } from '../admin/modules/esign';
import { usePortalDocuments, type DocumentItem } from '../portal/usePortalDocuments';
import { signaturesWaiting } from '../portal/home/homeSignatures';
import { formatDay } from '../portal/home/homePlan';
import { WaitingCard, type WaitingItem } from '../portal/home/WaitingCard';
import { DocumentRows } from '../portal/documents/DocumentRows';
import { BTN_S, H1, LEDE, PAGE } from '../portal/ui/nw';
import { DocumentsHero, StarredCard } from '../portal/documents/DocumentsCards';
import {
  DATE_RANGES,
  NO_FILTERS,
  documentCategories,
  visibleDocuments,
  type DateRange,
  type DocumentFilters,
} from '../portal/documents/documentsView';

const EMPTY_DOCUMENTS: DocumentItem[] = [];

// Keep even a category named "all" distinct from the filter reset.
const ALL = 'all';
const categoryValue = (name: string) => `category:${name}`;
const TRIGGER =
  'min-h-[44px] w-full border rounded border-[#8c8577] bg-white data-[size=default]:h-auto whitespace-normal text-left wrap-anywhere sm:w-56 [&>[data-slot=select-value]]:line-clamp-none';
const BUTTON = BTN_S;

export function TransactionsDocumentsPage() {
  const { user } = useAuth();
  return <DocumentVault key={user?.id} userId={user?.id ?? ''} email={user?.email} />;
}

/** The signature requests waiting on this client, as Home lists them. */
function useSignaturesWaiting(userId: string, email?: string) {
  const query = useClientEnvelopes(userId, !!userId, email);
  const waiting: WaitingItem[] = signaturesWaiting(query.data ?? [], {
    clientId: userId,
    email,
  }).map((e) => ({
    id: `sign-${e.id}`,
    kind: 'Sign',
    title: e.title,
    detail: e.sentAt ? `Sent ${formatDay(e.sentAt)}` : undefined,
    action: 'Review and sign',
    href: e.href,
  }));
  return { waiting, query };
}

function DocumentVault({ userId, email }: { userId: string; email?: string }) {
  const { query, handleDownload, updateDocument } = usePortalDocuments(userId, true);
  const { data: documents = EMPTY_DOCUMENTS, isPending: loading, isError } = query;
  const { waiting, query: signatures } = useSignaturesWaiting(userId, email);
  const [filters, setFilters] = useState<DocumentFilters>(NO_FILTERS);
  const set = (patch: Partial<DocumentFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const categories = useMemo(() => documentCategories(documents), [documents]);
  const { rows, filtering } = useMemo(
    () => visibleDocuments(documents, filters),
    [documents, filters],
  );
  const shown = filtering ? rows.length : documents.length;

  const actions = {
    open: async (doc: DocumentItem) => {
      const opened = await handleDownload(doc);
      if (opened && doc.status === 'new') void updateDocument(doc.id, { status: 'viewed' });
    },
    favourite: (doc: DocumentItem) =>
      void updateDocument(doc.id, { isFavourite: !doc.isFavourite }),
  };

  // The figures and the rail show once there is something to show in them.
  const held = !loading && !isError && documents.length > 0;
  const withRail = held || waiting.length > 0;

  return (
    <div className="min-h-full">
      <div className={PAGE}>
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className={H1}>Documents</h1>
            <p className={LEDE}>
              Your policy schedules, tax certificates, signed forms and anything we have shared with
              you.
            </p>
          </div>
          <nav aria-label="More documents" className="flex flex-wrap gap-2">
            <Link to="/e-signatures" className={BUTTON}>
              Signature history
            </Link>
            <Link to="/history" className={BUTTON}>
              Document history
            </Link>
          </nav>
        </header>

        {held && (
          <DocumentsHero
            documents={documents}
            toSign={signatures.isPending || signatures.isError ? null : waiting.length}
          />
        )}
        {signatures.isPending && <p role="status">Checking signature requests…</p>}
        {signatures.isError && (
          <div role="alert" className="ds-card p-4 text-sm">
            We could not refresh your signature requests.{' '}
            {waiting.length > 0 && 'Showing the last available requests.'}
            <button
              type="button"
              className="ml-2 min-h-11 underline"
              onClick={() => void signatures.refetch()}
            >
              Retry signature check
            </button>
          </div>
        )}

        <div
          className={`grid grid-cols-1 items-start gap-4 sm:gap-5 ${withRail ? 'xl:grid-cols-[minmax(0,1fr)_340px]' : ''}`}
        >
          <section
            aria-labelledby="documents-list-title"
            className="ds-card min-w-0 overflow-hidden"
          >
            <div className="ds-card-h flex-wrap gap-y-2">
              <div className="min-w-0">
                <h2 id="documents-list-title" className="ds-h2">
                  Your documents
                </h2>
                <p className="ds-meta" aria-live="polite">
                  {loading
                    ? 'Loading your documents'
                    : isError
                      ? null
                      : `Showing ${shown} of ${documents.length} items`}
                </p>
              </div>
              {filtering && (
                <button type="button" className={BUTTON} onClick={() => setFilters(NO_FILTERS)}>
                  Clear Filters
                </button>
              )}
            </div>

            {!loading && !isError && documents.length > 0 && (
              <div className="flex flex-col gap-3 border-b border-nw-line-soft px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:px-5">
                <label className="flex min-h-[44px] w-full items-center gap-2 rounded border rounded border-[#8c8577] bg-white px-3 sm:max-w-sm sm:flex-1">
                  <Search aria-hidden="true" className="size-5 shrink-0 text-[#5e6676]" />
                  <input
                    type="search"
                    value={filters.search}
                    onChange={(event) => set({ search: event.target.value })}
                    aria-label="Search documents"
                    placeholder="Search documents..."
                    className="min-w-0 flex-1 bg-transparent text-base outline-none"
                  />
                </label>
                <Select
                  value={filters.category === null ? ALL : categoryValue(filters.category)}
                  onValueChange={(value) =>
                    set({
                      category:
                        value === ALL
                          ? null
                          : (categories.find((c) => categoryValue(c) === value) ?? null),
                    })
                  }
                >
                  <SelectTrigger aria-label="Category" className={TRIGGER}>
                    <SelectValue placeholder="All Categories" />
                  </SelectTrigger>
                  <SelectContent className="w-[var(--radix-select-trigger-width)] [&_[role=option]]:min-h-[44px] wrap-anywhere">
                    <SelectItem value={ALL}>All Categories</SelectItem>
                    {categories.map((category) => (
                      <SelectItem key={category} value={categoryValue(category)}>
                        {category}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={filters.range}
                  onValueChange={(value) => set({ range: value as DateRange })}
                >
                  <SelectTrigger aria-label="Date range" className={TRIGGER}>
                    <SelectValue placeholder="All Time" />
                  </SelectTrigger>
                  <SelectContent className="[&_[role=option]]:min-h-[44px]">
                    {DATE_RANGES.map((range) => (
                      <SelectItem key={range.value} value={range.value}>
                        {range.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {loading ? (
              <BrandSectionLoader title="Loading your documents" containerClassName="py-4" />
            ) : isError ? (
              <div
                role="alert"
                className="flex flex-col items-center gap-3 p-6 text-center text-sm text-[#2f3747]"
              >
                <p>We couldn’t load your documents.</p>
                <button
                  type="button"
                  className={BUTTON}
                  disabled={query.isFetching}
                  onClick={() => query.refetch()}
                >
                  Try again
                </button>
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center gap-3 p-6 text-center text-sm text-[#5e6676]">
                <p>{filtering ? 'No matching documents' : 'No documents found'}</p>
              </div>
            ) : (
              <DocumentRows rows={rows} actions={actions} filtering={filtering} bare />
            )}
          </section>
          {withRail && (
            <aside
              aria-label="Waiting for you and starred"
              className="grid min-w-0 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-1"
            >
              {waiting.length > 0 && <WaitingCard items={waiting} />}
              {held && <StarredCard documents={documents} onOpen={actions.open} />}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

export default TransactionsDocumentsPage;
