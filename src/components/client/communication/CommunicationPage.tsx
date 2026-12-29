/**
 * CommunicationPage — the client portal's Messages (design: `Messages`).
 *
 * The inbox's own filters (search, category, date range) above a list of
 * messages; the message being read sits beside the list on a desktop and is
 * the whole page on a phone until "Back to messages".
 *
 * Guidelines refs: §4.1 (module entry), §7 (presentation layer), §8.7, §8.8
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, RefreshCw } from 'lucide-react';
import { Button } from '../../ui/button';
import { BrandInlineLoader } from '../../ui/brand-loader';
import { ConsultationModal } from '../../modals/ConsultationModal';
import { CONTACT, MESSAGE_RETENTION_DAYS } from './constants';
import { filterCommunications } from './utils';
import { useCommunications, useMarkAsRead } from './hooks/useCommunications';
import { CommunicationFilters } from './components/CommunicationFilters';
import { CommunicationList } from './components/CommunicationList';
import { MessageReader } from './components/MessageReader';
import type { Communication, CommunicationFilters as Filters } from './types';
import { BTN_P, BTN_S, H1, LEDE, META, PAGE } from '../../portal/ui/nw';

const NO_FILTERS: Filters = { search: '', category: 'all', dateRange: 'all' };

export function CommunicationPage() {
  const { data, isLoading, isError, refetch } = useCommunications();
  const communications = useMemo(() => data ?? [], [data]);
  // Nothing to show and no answer: say so, never "you have no messages".
  const unavailable = isError && !data;
  const markAsRead = useMarkAsRead();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [bookingOpen, setBookingOpen] = useState(false);

  const hasActiveFilters =
    filters.search !== '' || filters.category !== 'all' || filters.dateRange !== 'all';

  const filtered = useMemo(
    () => filterCommunications(communications, filters),
    [communications, filters],
  );
  const selected = communications.find((c) => c.id === selectedId) ?? null;
  const unread = communications.filter((c) => !c.read).length;

  // "Back to messages" hides the reader (and its focused button) on a phone,
  // so focus returns to the row of the message that was open.
  const inboxRef = useRef<HTMLDivElement>(null);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  useEffect(() => {
    if (!returnTo) return;
    const rows = inboxRef.current?.querySelectorAll<HTMLElement>('[data-message-id]') ?? [];
    Array.from(rows)
      .find((row) => row.dataset.messageId === returnTo)
      ?.focus();
    setReturnTo(null);
  }, [returnTo]);

  const handleBack = () => {
    setReturnTo(selectedId);
    setSelectedId(null);
  };

  const handleSelect = (comm: Communication) => {
    setSelectedId(comm.id);
    if (!comm.read) markAsRead.mutate(comm.id);
  };

  const setFilter = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setCurrentPage(1);
  };

  return (
    <div className="min-h-full">
      <div className={PAGE}>
        <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className={H1}>Messages</h1>
            <p className={LEDE}>Everything between you and Navigate Wealth, in one place.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={CONTACT.emailHref} className={BTN_S}>
              Email us
            </a>
            <button type="button" className={BTN_P} onClick={() => setBookingOpen(true)}>
              Book a meeting
            </button>
          </div>
        </header>

        <div className="grid grid-cols-1 items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div
            ref={inboxRef}
            className={`${selected ? 'hidden' : 'flex'} min-w-0 flex-col gap-3 lg:flex`}
          >
            <section aria-labelledby="inbox-title" className="ds-card min-w-0 overflow-hidden">
              <div className="ds-card-h flex-wrap gap-y-1">
                <div className="min-w-0">
                  <h2 id="inbox-title" className="ds-h2">
                    Inbox
                  </h2>
                  <div className="ds-meta" aria-live="polite">
                    {isLoading ? (
                      <BrandInlineLoader label="Loading messages..." />
                    ) : unavailable ? null : (
                      <span>
                        Showing {filtered.length} {filtered.length === 1 ? 'message' : 'messages'}
                        {unread > 0 && <span> · {unread} unread</span>}
                      </span>
                    )}
                  </div>
                </div>
                <div className="-mr-2 flex gap-1">
                  {hasActiveFilters && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setFilters(NO_FILTERS);
                        setCurrentPage(1);
                      }}
                      className="min-h-[44px] text-[#6d28d9] hover:text-[#5b21b6]"
                    >
                      Clear Filters
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => refetch()}
                    aria-label="Refresh messages"
                    className="size-[44px] p-0 text-[#5e6676] hover:text-[#0d1626]"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
                    />
                  </Button>
                </div>
              </div>

              <div className="border-b border-nw-line-soft p-4">
                <CommunicationFilters
                  filters={filters}
                  onSearchChange={(search) => setFilter({ search })}
                  onCategoryChange={(category) => setFilter({ category })}
                  onDateRangeChange={(dateRange) =>
                    setFilter({ dateRange: dateRange as Filters['dateRange'] })
                  }
                />
              </div>

              {unavailable ? (
                <div role="alert" className="flex flex-col items-start gap-3 px-6 py-10">
                  <h3 className="text-base font-medium text-[#0d1626]">
                    Your messages could not be loaded
                  </h3>
                  <p className={META}>
                    We could not reach them just now. Nothing has been lost. Try again in a moment.
                  </p>
                  <button type="button" className={BTN_S} onClick={() => void refetch()}>
                    Try again
                  </button>
                </div>
              ) : (
                <CommunicationList
                  communications={filtered}
                  isLoading={isLoading}
                  hasActiveFilters={hasActiveFilters}
                  currentPage={currentPage}
                  selectedId={selectedId}
                  onPageChange={setCurrentPage}
                  onSelect={handleSelect}
                />
              )}
            </section>

            <p className="text-[12px] text-[#5e6676]">
              Messages stay here for {MESSAGE_RETENTION_DAYS} days from when they arrive.
            </p>
          </div>

          <div className={`${selected ? 'block' : 'hidden'} min-w-0 lg:block`}>
            {selected ? (
              <MessageReader communication={selected} onBack={handleBack} />
            ) : (
              <div className="ds-card flex min-h-[16rem] flex-col items-center justify-center gap-2 px-6 py-10 text-center">
                <MessageSquare aria-hidden="true" className="size-8 text-nw-muted" />
                <p className="text-[15px] font-semibold text-nw-ink">
                  Choose a message to read it here.
                </p>
                {data && (
                  <p className="ds-meta max-w-xs">
                    {unread > 0
                      ? `${unread} unread, marked with a dot in your inbox.`
                      : 'You have read everything we have sent you.'}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConsultationModal isOpen={bookingOpen} onClose={() => setBookingOpen(false)} />
    </div>
  );
}

export default CommunicationPage;
