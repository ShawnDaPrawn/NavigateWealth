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
import { RefreshCw } from 'lucide-react';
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

const NO_FILTERS: Filters = { search: '', category: 'all', dateRange: 'all' };

export function CommunicationPage() {
  const { data: communications = [], isLoading, refetch } = useCommunications();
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
    <div className="min-h-screen bg-[#f8f9fb]">
      <div className="mx-auto flex max-w-screen-2xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h1 className="text-3xl text-gray-900" style={{ fontFamily: 'var(--nw-font-serif)' }}>
              Messages
            </h1>
            <p className="text-sm text-gray-600 sm:text-base">
              Everything between you and Navigate Wealth, in one place.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="min-h-[44px]">
              <a href={CONTACT.emailHref}>Email us</a>
            </Button>
            <Button
              className="min-h-[44px] bg-[#6d28d9] text-white hover:bg-[#5b21b6]"
              onClick={() => setBookingOpen(true)}
            >
              Book a meeting
            </Button>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div
            ref={inboxRef}
            className={`${selected ? 'hidden' : 'flex'} min-w-0 flex-col gap-4 lg:flex`}
          >
            <CommunicationFilters
              filters={filters}
              onSearchChange={(search) => setFilter({ search })}
              onCategoryChange={(category) => setFilter({ category })}
              onDateRangeChange={(dateRange) =>
                setFilter({ dateRange: dateRange as Filters['dateRange'] })
              }
            />

            <div className="flex items-center justify-between gap-2">
              <div className="text-sm text-gray-600" aria-live="polite">
                {isLoading ? (
                  <BrandInlineLoader label="Loading messages..." />
                ) : (
                  <span>
                    Showing {filtered.length} messages
                    {unread > 0 && <span className="text-gray-500"> · {unread} unread</span>}
                  </span>
                )}
              </div>
              <div className="flex gap-1">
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
                  className="size-[44px] p-0 text-gray-600 hover:text-gray-900"
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
                  />
                </Button>
              </div>
            </div>

            <CommunicationList
              communications={filtered}
              isLoading={isLoading}
              hasActiveFilters={hasActiveFilters}
              currentPage={currentPage}
              selectedId={selectedId}
              onPageChange={setCurrentPage}
              onSelect={handleSelect}
            />

            <p className="text-xs text-gray-500">
              Messages stay here for {MESSAGE_RETENTION_DAYS} days from when they arrive.
            </p>
          </div>

          <div className={`${selected ? 'block' : 'hidden'} min-w-0 lg:block`}>
            {selected ? (
              <MessageReader communication={selected} onBack={handleBack} />
            ) : (
              <div className="flex min-h-[12rem] items-center justify-center rounded-lg border border-dashed border-gray-300 px-6 text-center text-sm text-gray-600">
                Choose a message to read it here.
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
