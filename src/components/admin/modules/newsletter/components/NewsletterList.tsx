/**
 * Newsletter — the list.
 *
 * Every newsletter, newest first, with drafts handed over by the monthly
 * routine pinned at the top. Status filtering and pagination happen on the
 * server, which also returns counts across all pages.
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search, Sparkles, Upload, X } from 'lucide-react';
import { Button } from '../../../../ui/button';
import { Card, CardContent } from '../../../../ui/card';

import { Skeleton } from '../../../../ui/skeleton';

import { CAMPAIGN_STATUS_FILTERS } from '../constants';
import { useDeleteCampaign, useStudioCampaigns } from '../hooks/useNewsletterStudio';
import type { NewsletterCampaign, NewsletterCaps } from '../types';
import { isCampaignDeletable } from '../utils/campaign';
import { formatDateTime, formatNumber, formatRate, formatRelative } from '../utils/format';
import { CampaignProgressLine } from './CampaignProgressLine';
import { CampaignStatusBadge } from './StatusBadge';
import { EmptyState, ErrorState } from './shared';
import { Tabs } from '../../../../ui/tabs';
import {
  NavTabsList,
  NavTabsTrigger,
  Notice as SharedNotice,
  useConfirm,
  useUrlState,
} from '../../../layout/page';

const STATUS_IDS = CAMPAIGN_STATUS_FILTERS.map((option) => option.id);

export function NewsletterList({
  caps,
  onOpen,
  onNew,
}: {
  caps: NewsletterCaps;
  onOpen: (campaignId: string) => void;
  onNew: () => void;
}) {
  const [filter, setFilter] = useUrlState('status', 'all', STATUS_IDS);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const { confirm, confirmDialog } = useConfirm();

  const askDelete = async (campaign: NewsletterCampaign) => {
    const ok = await confirm({
      title: `Delete “${campaign.title}”?`,
      description:
        'This removes the newsletter, its PDF and its delivery history. Emails already delivered are unaffected. This cannot be undone.',
      confirmLabel: 'Delete',
      cancelLabel: 'Keep it',
      destructive: true,
    });
    if (ok) remove.mutate(campaign.id);
  };

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const [page, setPage] = useState(1);
  const statuses = CAMPAIGN_STATUS_FILTERS.find((o) => o.id === filter)?.statuses;
  useEffect(() => setPage(1), [filter, debouncedSearch]);
  const { data, isLoading, isError, error, refetch, isFetching } = useStudioCampaigns({
    page,
    status: statuses?.join(','),
    search: debouncedSearch || undefined,
  });
  const remove = useDeleteCampaign();
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / (data?.limit || 100)));
  useEffect(() => {
    if (data && page > pages) setPage(pages);
  }, [data, page, pages]);

  const chipOptions = useMemo(() => {
    const counts = data?.statusCounts;
    return CAMPAIGN_STATUS_FILTERS.map((option) => ({
      id: option.id,
      label: option.label,
      count: counts
        ? option.statuses
          ? option.statuses.reduce((sum, status) => sum + (counts[status] ?? 0), 0)
          : Object.values(counts).reduce((sum, n) => sum + n, 0)
        : undefined,
    }));
  }, [data]);

  const all = useMemo(() => data?.campaigns ?? [], [data]);
  const awaitingReview = all.filter((c) => c.status === 'draft' && c.source === 'routine');
  const visible = useMemo(() => {
    const option = CAMPAIGN_STATUS_FILTERS.find((o) => o.id === filter);
    if (!option?.statuses) return all;
    return all.filter((c) => option.statuses!.includes(c.status));
  }, [all, filter]);

  const hasFilters = Boolean(debouncedSearch) || filter !== 'all';

  return (
    <div className="space-y-4">
      {awaitingReview.length > 0 && filter === 'all' && !debouncedSearch ? (
        <SharedNotice kind="attention" title="Waiting for your review">
          — the monthly routine handed over{' '}
          {awaitingReview.length === 1 ? 'a draft' : `${awaitingReview.length} drafts`}:{' '}
          {awaitingReview.map((campaign, index) => (
            <span key={campaign.id}>
              {index > 0 ? ', ' : null}
              <button
                type="button"
                onClick={() => onOpen(campaign.id)}
                className="font-semibold underline underline-offset-2 hover:no-underline"
              >
                {campaign.title}
              </button>
              {campaign.pdf ? null : <span className="text-xs"> (no PDF attached)</span>}
            </span>
          ))}
        </SharedNotice>
      ) : null}

      <Tabs value={filter} onValueChange={setFilter}>
        <NavTabsList aria-label="Filter newsletters by status">
          {chipOptions.map((option) => (
            <NavTabsTrigger key={option.id} value={option.id} count={option.count}>
              {option.label}
            </NavTabsTrigger>
          ))}
        </NavTabsList>
      </Tabs>

      <div className="ds-toolbar">
        <div className="relative w-full sm:w-[280px]">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title…"
            aria-label="Search newsletters"
            className="ds-input w-full"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {isError ? (
        <ErrorState
          title="Unable to load newsletters"
          details={error instanceof Error ? error.message : undefined}
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      ) : (
        <Card className="gap-0 overflow-hidden">
          <CardContent className="p-0">
            {isLoading ? (
              <div className="space-y-2 p-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full rounded-xl" />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <EmptyState
                icon={hasFilters ? Search : Sparkles}
                title={hasFilters ? 'No newsletters match your filters' : 'No newsletters yet'}
                description={
                  hasFilters
                    ? 'Try another status or a different search.'
                    : 'Upload the finished PDF, add a title and a short description, choose an audience, and send. The monthly routine can also hand one over for you to approve.'
                }
                action={
                  hasFilters ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setFilter('all');
                        setSearch('');
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : caps.create ? (
                    <Button onClick={onNew}>
                      <Upload className="h-4 w-4" aria-hidden /> Upload a newsletter
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ul>
                {visible.map((campaign) => (
                  <li key={campaign.id}>
                    <div
                      role="link"
                      tabIndex={0}
                      onClick={() => onOpen(campaign.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onOpen(campaign.id);
                        }
                      }}
                      className="ds-todo-row cursor-pointer focus:outline-none focus-visible:bg-[#fbfaf7]"
                    >
                      <div className="grow">
                        <div className="flex flex-wrap items-center gap-2">
                          <b className="truncate">{campaign.title}</b>
                          <CampaignStatusBadge status={campaign.status} />
                          {campaign.source === 'routine' && campaign.status === 'draft' ? (
                            <span className="ds-pill warn">From monthly routine</span>
                          ) : null}
                          {campaign.website ? (
                            <span className="ds-pill brand" title="Live on the public website">
                              On website
                            </span>
                          ) : null}
                          {campaign.stuck ? (
                            <span
                              className="ds-pill warn"
                              title="No delivery progress for a few minutes"
                            >
                              Stalled
                            </span>
                          ) : null}
                        </div>
                        <p className="ds-meta mt-0.5 truncate">
                          {campaign.listNames.join(', ') || 'No audience'}
                          {' · '}
                          {campaign.status === 'scheduled'
                            ? `Sends ${formatDateTime(campaign.scheduledAt)}`
                            : campaign.status === 'finished' && campaign.completedAt
                              ? `Sent ${formatRelative(campaign.completedAt)}`
                              : `Updated ${formatRelative(campaign.updatedAt)}`}
                          {' · '}
                          {campaign.sentCount > 0
                            ? `${formatNumber(campaign.sentCount)} delivered · ${formatRate(campaign.readCount, campaign.sentCount)} read`
                            : campaign.pdf
                              ? 'PDF attached'
                              : 'No PDF yet'}
                        </p>
                        {campaign.recipientCount > 0 &&
                        (campaign.status === 'queued' ||
                          campaign.status === 'sending' ||
                          campaign.status === 'paused') ? (
                          <CampaignProgressLine campaign={campaign} className="mt-1.5" />
                        ) : null}
                      </div>
                      {caps.delete && isCampaignDeletable(campaign) ? (
                        <button
                          type="button"
                          className="ds-btn ds-btn-sm ds-btn-ghost !text-[#b91c1c]"
                          aria-label={`Delete ${campaign.title}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            void askDelete(campaign);
                          }}
                        >
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
          {!isLoading && visible.length > 0 ? (
            <div className="flex flex-wrap gap-2 items-center justify-between border-t border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
              <span>
                Showing {formatNumber(visible.length)} of {formatNumber(data?.total ?? 0)}{' '}
                {(data?.total ?? 0) === 1 ? 'newsletter' : 'newsletters'}
              </span>
              {pages > 1 && (
                <nav aria-label="Newsletter pages" className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page === 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <span>
                    Page {page} of {pages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= pages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </nav>
              )}
              {isFetching ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> Refreshing
                </span>
              ) : null}
            </div>
          ) : null}
        </Card>
      )}

      {confirmDialog}
    </div>
  );
}
