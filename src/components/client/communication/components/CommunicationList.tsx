/**
 * CommunicationList — Message list with loading / empty states and pagination.
 */

import { ChevronLeft, ChevronRight, MessageSquare } from 'lucide-react';
import { ITEMS_PER_PAGE } from '../constants';
import type { Communication } from '../types';
import { MessageRow } from './MessageRow';

interface CommunicationListProps {
  communications: Communication[];
  isLoading: boolean;
  hasActiveFilters: boolean;
  currentPage: number;
  selectedId: string | null;
  onPageChange: (page: number) => void;
  onSelect: (comm: Communication) => void;
}

const PAGE_BUTTON =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-md border border-[#b9b2a4] px-3 text-sm text-[#2f3747] hover:bg-[#fbfaf7] disabled:cursor-not-allowed disabled:opacity-50';

export function CommunicationList({
  communications,
  isLoading,
  hasActiveFilters,
  currentPage: openedPage,
  selectedId,
  onPageChange,
  onSelect,
}: CommunicationListProps) {
  const totalPages = Math.max(1, Math.ceil(communications.length / ITEMS_PER_PAGE));
  // Messages leave the list by themselves, so the page that was open can be gone.
  const currentPage = Math.min(openedPage, totalPages);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const page = communications.slice(startIndex, endIndex);

  if (isLoading) {
    return (
      <div className="flex flex-col gap-2 p-4" aria-hidden="true">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-lg bg-[#ece7de]" />
        ))}
      </div>
    );
  }

  if (page.length === 0) {
    return (
      <div className="px-6 py-10 text-center">
        <MessageSquare aria-hidden="true" className="mx-auto mb-3 h-10 w-10 text-[#b9b2a4]" />
        <h3 className="mb-1 text-base font-medium text-[#0d1626]">No messages</h3>
        <p className="text-sm text-[#5e6676]">
          {hasActiveFilters
            ? 'There are no messages matching your criteria'
            : 'You have no new messages at this time'}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="Messages" className="divide-y divide-[#ece7de]">
        {page.map((comm) => (
          <li key={comm.id}>
            <MessageRow
              communication={comm}
              selected={comm.id === selectedId}
              onSelect={onSelect}
            />
          </li>
        ))}
      </ul>

      {totalPages > 1 && (
        <nav aria-label="Pages" className="flex flex-col gap-2 px-4 pb-4">
          <p className="text-sm text-[#5e6676]">
            Showing {startIndex + 1} to {Math.min(endIndex, communications.length)} of{' '}
            {communications.length} messages
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={PAGE_BUTTON}
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
            >
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
              Previous
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                type="button"
                aria-current={currentPage === p ? 'page' : undefined}
                onClick={() => onPageChange(p)}
                className={`${PAGE_BUTTON} ${currentPage === p ? 'border-[#6d28d9] bg-[#6d28d9] text-white hover:bg-[#5b21b6]' : ''}`}
              >
                {p}
              </button>
            ))}
            <button
              type="button"
              className={PAGE_BUTTON}
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
            >
              Next
              <ChevronRight aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
