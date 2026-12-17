/**
 * Product management → Inbox (design PM-Inbox): what arrived from the portal
 * agent, from spreadsheets and from statements read by AI, waiting for
 * someone to accept or reject it. Accepted and Rejected keep what has had a
 * decision; Reading accuracy shows how well AI reads documents.
 *
 * A run opens for review at `?tab=inbox&run=…` (`InboxReview`), a page of
 * its own. "Upload statements" (`StatementUpload`) opens the review of what
 * was read as soon as it is read.
 */
import { lazy, Suspense, useState } from 'react';
import { Inbox as InboxIcon } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { productManagementAddress } from '../productManagementAddress';

import { DsButton, ErrorState, useBreadcrumbTrail, useUrlState } from '../../../layout/page';
import { arrivedText } from '../providerPage';
import { InboxReview } from './InboxReview';
import { StatementUpload } from './StatementUpload';
import {
  INBOX_PAGES,
  INBOX_PAGE_LABELS,
  howText,
  openRunId,
  resultText,
  whatArrived,
  type InboxItem,
  type InboxView,
} from './inboxModel';
import { useInboxList } from './useInbox';

// The quality figures are read rarely next to the lists, so they load on open.
const ReadingAccuracy = lazy(() =>
  import('./ReadingAccuracy').then((m) => ({ default: m.ReadingAccuracy })),
);

const EMPTY: Record<InboxView, string> = {
  waiting:
    'Nothing is waiting. When a portal run, a spreadsheet or a statement changes a policy, it arrives here to be accepted.',
  accepted: 'Nothing has been accepted yet.',
  rejected: 'Nothing has been rejected.',
};

function InboxRow({ item, onOpen }: { item: InboxItem; onOpen: (id: string) => void }) {
  const what = whatArrived(item);
  const result = resultText(item);
  return (
    <tr className="border-b border-nw-line-soft align-top last:border-b-0">
      <td className="hidden whitespace-nowrap px-4 py-3 tabular-nums text-nw-text-2 sm:table-cell">
        {arrivedText(item.createdAt)}
      </td>
      <td className="px-4 py-3">
        <span className="font-medium text-nw-ink">{item.providerName}</span>
        {/* On a phone the columns fold into the lines under the provider. */}
        <p className="ds-meta mt-0.5 md:hidden">
          {what.title} · {what.detail}
        </p>
        <p className="ds-meta mt-0.5 sm:hidden">
          {arrivedText(item.createdAt)} · {result}
        </p>
      </td>
      <td className="hidden px-4 py-3 md:table-cell">
        <span className="text-nw-ink">{what.title}</span>
        <p className="ds-meta mt-0.5">{what.detail}</p>
      </td>
      <td className="hidden px-4 py-3 text-nw-text-2 lg:table-cell">{howText(item.source)}</td>
      <td className="hidden px-4 py-3 sm:table-cell">
        <span className={item.toCheck > 0 && item.state === 'waiting' ? 'text-amber-800' : ''}>
          {result}
        </span>
      </td>
      <td className="px-4 py-3 text-right">
        <DsButton
          size="sm"
          variant={item.state === 'waiting' ? 'primary' : 'ghost'}
          onClick={() => onOpen(item.id)}
          aria-label={`${item.state === 'waiting' ? 'Review' : 'Open'} ${what.title} from ${item.providerName}, ${arrivedText(item.createdAt)}`}
        >
          {item.state === 'waiting' ? 'Review' : 'Open'}
        </DsButton>
      </td>
    </tr>
  );
}

function InboxList() {
  const [page, setPage] = useUrlState('view', 'waiting', INBOX_PAGES);
  useBreadcrumbTrail(
    page === 'accuracy'
      ? [{ label: 'Inbox', onClick: () => setPage('waiting') }, { label: 'Reading accuracy' }]
      : [{ label: 'Inbox' }],
  );
  const [, setSearchParams] = useSearchParams();
  // Reading accuracy still shows the waiting count, so it reads the Waiting list.
  const view: InboxView = page === 'accuracy' ? 'waiting' : page;
  const { items, truncated, waitingCount, failed, error, refetch } = useInboxList(view);

  const open = (runId: string) =>
    setSearchParams(() => productManagementAddress({ tab: 'inbox', view, run: runId }));
  const [uploading, setUploading] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Inbox views" className="flex flex-wrap gap-1">
          {INBOX_PAGES.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={page === v}
              onClick={() => setPage(v)}
              className={`rounded-full px-3 py-1 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60 ${
                page === v ? 'bg-nw-ink text-white' : 'text-nw-text-2 hover:text-nw-ink'
              }`}
            >
              {INBOX_PAGE_LABELS[v]}
              {v === 'waiting' && waitingCount !== null && (
                <span className="ml-1.5 tabular-nums">{waitingCount}</span>
              )}
            </button>
          ))}
        </div>
        <DsButton onClick={() => setUploading(true)}>Upload statements</DsButton>
      </div>
      <StatementUpload
        open={uploading}
        onOpenChange={setUploading}
        onRead={(runId) =>
          setSearchParams(() =>
            productManagementAddress({ tab: 'inbox', view: 'waiting', run: runId }),
          )
        }
      />

      {page === 'accuracy' ? (
        <Suspense fallback={<p className="ds-meta">Loading</p>}>
          <ReadingAccuracy />
        </Suspense>
      ) : failed ? (
        <ErrorState
          title="Unable to load the inbox"
          onRetry={() => void refetch()}
          details={(error as Error | null)?.message}
        />
      ) : (
        <section className="ds-card overflow-hidden" aria-label={INBOX_PAGE_LABELS[view]}>
          {items === null ? (
            <p className="ds-meta px-4 py-6">Loading</p>
          ) : items.length === 0 ? (
            <div className="flex items-center gap-3 px-4 py-8 text-sm text-nw-text-2">
              <InboxIcon className="h-5 w-5 shrink-0 text-nw-text-3" aria-hidden="true" />
              {EMPTY[view]}
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-nw-line">
                  <th className="ds-lbl hidden px-4 py-2 font-medium sm:table-cell">Arrived</th>
                  <th className="ds-lbl px-4 py-2 font-medium">Provider</th>
                  <th className="ds-lbl hidden px-4 py-2 font-medium md:table-cell">
                    What arrived
                  </th>
                  <th className="ds-lbl hidden px-4 py-2 font-medium lg:table-cell">How</th>
                  <th className="ds-lbl hidden px-4 py-2 font-medium sm:table-cell">Result</th>
                  <th className="px-4 py-2">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <InboxRow key={item.id} item={item} onOpen={open} />
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
      {page !== 'accuracy' && truncated && (
        <p className="ds-meta">Showing the newest {items?.length}.</p>
      )}
    </div>
  );
}

export function InboxTab() {
  const [searchParams, setSearchParams] = useSearchParams();
  const runId = openRunId(searchParams);
  if (runId) {
    const back = () =>
      setSearchParams(() =>
        productManagementAddress({ tab: 'inbox', view: searchParams.get('view') }),
      );
    return <InboxReview runId={runId} onBack={back} />;
  }
  return <InboxList />;
}
