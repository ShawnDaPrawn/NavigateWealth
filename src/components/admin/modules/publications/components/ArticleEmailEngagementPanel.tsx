import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../../../ui/button';
import { Badge } from '../../../../ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../../ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogTitle,
} from '../../../../ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BookOpenCheck,
  CheckCircle,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  MailOpen,
  RefreshCw,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { PublicationsAPI } from '../api';
import type {
  ArticleEmailDeliveryStatus,
  ArticleEmailEngagementDetail,
  ArticleEmailEngagementRecipient,
  ArticleEmailEngagementSummary,
  ArticleNotificationProcessorState,
} from '../types';
import { Skeleton } from '../../../../ui/skeleton';
import { ErrorState } from '../../../layout/page';

const EMAIL_ENGAGEMENT_CHANGED_EVENT = 'publications:email-engagement-changed';

function asCount(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function normalizeSummary(summary: ArticleEmailEngagementSummary): ArticleEmailEngagementSummary {
  return {
    ...summary,
    isDeleted: summary.isDeleted === true,
    deletedAt: summary.deletedAt ?? null,
    campaignId: summary.campaignId ?? null,
    campaignStatus: summary.campaignStatus ?? null,
    intendedRecipientCount: asCount(summary.intendedRecipientCount),
    sendingCount: asCount(summary.sendingCount),
    failedRetryableCount: asCount(summary.failedRetryableCount),
    failedTerminalCount: asCount(summary.failedTerminalCount),
    lastActivityAt: summary.lastActivityAt ?? null,
    lastError: summary.lastError ?? null,
    pending: asCount(summary.pending),
    sent: asCount(summary.sent),
    failed: asCount(summary.failed),
    undelivered: asCount(summary.undelivered),
    publishPending: asCount(summary.publishPending),
    publishFailed: asCount(summary.publishFailed),
    publishUndelivered: asCount(summary.publishUndelivered),
    resharePending: asCount(summary.resharePending),
    reshareFailed: asCount(summary.reshareFailed),
    reshareUndelivered: asCount(summary.reshareUndelivered),
    opened: asCount(summary.opened),
    read: asCount(summary.read),
    openRate:
      typeof summary.openRate === 'number' && Number.isFinite(summary.openRate)
        ? summary.openRate
        : 0,
    readRate:
      typeof summary.readRate === 'number' && Number.isFinite(summary.readRate)
        ? summary.readRate
        : 0,
  };
}

function normalizeDetail(detail: ArticleEmailEngagementDetail): ArticleEmailEngagementDetail {
  return {
    ...detail,
    summary: normalizeSummary(detail.summary),
  };
}

function formatDateTime(value: string | null): string {
  if (!value) return '-';

  try {
    return new Date(value).toLocaleString('en-ZA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return value;
  }
}

function formatRate(value: number): string {
  return `${value.toFixed(1)}%`;
}

function formatMinutesAgo(value: string | null): string {
  if (!value) return '-';

  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '-';

  const minutes = Math.max(0, (Date.now() - timestamp) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${Math.round(minutes)} min ago`;
  return `${(minutes / 60).toFixed(1)} h ago`;
}

function statusBadgeVariant(status: ArticleEmailDeliveryStatus): string {
  switch (status) {
    case 'sent':
      return 'bg-green-50 text-green-700 border-green-200';
    case 'failed_terminal':
    case 'failed':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'failed_retryable':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'sending':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    default:
      return 'bg-amber-50 text-amber-700 border-amber-200';
  }
}

/**
 * The Status chip's text. An article only has a publish campaign when it went
 * out with "Notify newsletter subscribers" ticked, so one published to the
 * website alone has no status. That used to fall back to "queued", which read
 * as if an email were about to go out.
 */
function campaignStatusLabel(summary: ArticleEmailEngagementSummary): string {
  if (summary.campaignStatus) return summary.campaignStatus.replace(/_/g, ' ');
  // No campaign but tracked sends: a reshare, or a send from before campaigns.
  const hasEmailActivity =
    (summary.intendedRecipientCount ?? 0) + summary.sent + summary.pending + summary.failed > 0;
  return hasEmailActivity ? 'emailed' : 'not emailed';
}

function campaignStatusBadgeClass(status: ArticleEmailEngagementSummary['campaignStatus']): string {
  switch (status) {
    case null:
    case undefined:
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'completed':
      return 'bg-green-50 text-green-700 border-green-200';
    case 'completed_with_failures':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'queue_failed':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'no_recipients':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case 'processing':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'queued':
    default:
      return 'bg-purple-50 text-purple-700 border-purple-200';
  }
}

function sourceBadgeClass(source: ArticleEmailEngagementRecipient['source']): string {
  return source === 'reshare'
    ? 'bg-purple-50 text-purple-700 border-purple-200'
    : 'bg-blue-50 text-blue-700 border-blue-200';
}

export function ArticleEmailEngagementPanel() {
  const [summaries, setSummaries] = useState<ArticleEmailEngagementSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [processorState, setProcessorState] = useState<ArticleNotificationProcessorState | null>(
    null,
  );
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [selectedArticleId, setSelectedArticleId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ArticleEmailEngagementDetail | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [retryingArticleId, setRetryingArticleId] = useState<string | null>(null);

  // An answer counts only for what is shown now: the list with or without
  // deleted articles, and the article opened last.
  const wanted = useRef({ includeDeleted, articleId: '' });
  wanted.current.includeDeleted = includeDeleted;

  const loadSummary = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent === true;
      if (!silent) setIsLoading(true);
      setError(null);

      try {
        const [summaryResult, processorResult] = await Promise.allSettled([
          PublicationsAPI.Articles.getEmailEngagementSummary({ includeDeleted }),
          PublicationsAPI.Articles.getNotificationProcessorStatus(),
        ]);

        if (wanted.current.includeDeleted !== includeDeleted) return;
        if (summaryResult.status === 'rejected') throw summaryResult.reason;

        setSummaries(summaryResult.value.map(normalizeSummary));
        if (processorResult.status === 'fulfilled') {
          setProcessorState(processorResult.value);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load article email engagement');
      } finally {
        if (!silent && wanted.current.includeDeleted === includeDeleted) setIsLoading(false);
      }
    },
    [includeDeleted],
  );

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    const intervalId = setInterval(() => {
      // Skip the background refetch while the tab is hidden — there's no point
      // hitting the network when nobody's looking, and it lets the machine idle.
      if (document.visibilityState === 'hidden') return;
      void loadSummary({ silent: true });
    }, 30_000);

    return () => clearInterval(intervalId);
  }, [loadSummary]);

  const openDetail = useCallback(async (articleId: string) => {
    const isWanted = () => wanted.current.articleId === articleId;
    wanted.current.articleId = articleId;
    setSelectedArticleId(articleId);
    setIsDetailLoading(true);
    setDetail(null);

    setDetailError(null);
    try {
      const result = await PublicationsAPI.Articles.getArticleEmailEngagement(articleId);
      if (isWanted()) setDetail(normalizeDetail(result));
    } catch (err) {
      if (!isWanted()) return;
      setDetailError(err instanceof Error ? err.message : 'Failed to load recipient activity');
    } finally {
      if (isWanted()) setIsDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    let refreshTimeout: ReturnType<typeof setTimeout> | null = null;

    const scheduleRefresh = () => {
      if (refreshTimeout) return;
      refreshTimeout = setTimeout(() => {
        refreshTimeout = null;
        void loadSummary({ silent: true });
      }, 300);
    };

    const handleWindowFocus = () => {
      scheduleRefresh();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleRefresh();
      }
    };

    const handleEmailEngagementChanged = (event: Event) => {
      const articleId = (event as CustomEvent<{ articleId?: string }>).detail?.articleId;
      scheduleRefresh();

      if (selectedArticleId && articleId === selectedArticleId) {
        void openDetail(selectedArticleId);
      }
    };

    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener(EMAIL_ENGAGEMENT_CHANGED_EVENT, handleEmailEngagementChanged);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (refreshTimeout) {
        clearTimeout(refreshTimeout);
      }
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener(EMAIL_ENGAGEMENT_CHANGED_EVENT, handleEmailEngagementChanged);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadSummary, openDetail, selectedArticleId]);

  const retryUndelivered = async (articleId: string) => {
    setRetryingArticleId(articleId);

    try {
      const result = await PublicationsAPI.Articles.retryUndeliveredArticleNotifications(
        articleId,
        {
          source: 'publish',
          blastAll: true,
        },
      );

      if (result.mode === 'blast_all') {
        const blasted = result.blastRecipientCount ?? result.recipientCount;
        if (typeof blasted === 'number' && blasted > 0) {
          toast.success(
            result.recipientCount > 0
              ? `Re-sent to ${blasted} subscriber(s); ${result.recipientCount} still queued for retry`
              : `Re-sent to ${blasted} subscriber(s)`,
          );
        } else {
          toast.success('Publish blast completed');
        }
      } else if (result.kind === 'publish' && result.pendingCount > 0) {
        toast.success(`Resumed publish delivery for ${result.pendingCount} remaining recipient(s)`);
      } else if (result.recipientCount === 0) {
        toast.info('No undelivered publish recipients remain for this article');
      } else {
        toast.success(`Queued retry for ${result.recipientCount} undelivered publish recipient(s)`);
      }

      await loadSummary({ silent: true });
      if (selectedArticleId === articleId) {
        await openDetail(articleId);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to retry undelivered recipients');
    } finally {
      setRetryingArticleId(null);
    }
  };

  const totals = useMemo(() => {
    const pending = summaries.reduce((sum, item) => sum + item.pending, 0);
    const sent = summaries.reduce((sum, item) => sum + item.sent, 0);
    const opened = summaries.reduce((sum, item) => sum + item.opened, 0);
    const read = summaries.reduce((sum, item) => sum + item.read, 0);
    const failed = summaries.reduce((sum, item) => sum + item.failed, 0);

    return {
      pending,
      sent,
      opened,
      read,
      failed,
      openRate: sent > 0 ? (opened / sent) * 100 : 0,
      readRate: sent > 0 ? (read / sent) * 100 : 0,
    };
  }, [summaries]);

  return (
    <>
      <div className="space-y-6">
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 xl:[&>*:last-child:nth-child(odd)]:col-span-1">
          <MetricCard
            label="Emails Sent"
            value={totals.sent.toLocaleString()}
            icon={Mail}
            accent="blue"
            sub={`${summaries.length} tracked article campaign(s)`}
          />
          <MetricCard
            label="Unique Opens"
            value={totals.opened.toLocaleString()}
            icon={MailOpen}
            accent="purple"
            sub={formatRate(totals.openRate)}
          />
          <MetricCard
            label="Read Completions"
            value={totals.read.toLocaleString()}
            icon={BookOpenCheck}
            accent="green"
            sub={formatRate(totals.readRate)}
          />
          <MetricCard
            label="Pending Delivery"
            value={totals.pending.toLocaleString()}
            icon={AlertCircle}
            accent="amber"
            sub="Recipients not yet confirmed as sent"
          />
          <MetricCard
            label="Delivery Failures"
            value={totals.failed.toLocaleString()}
            icon={Activity}
            accent="amber"
            sub="Recipients that still need recovery"
          />
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Delivery Processor Health</CardTitle>
            <CardDescription>
              Supabase cron should call the notification processor periodically. While this admin
              session is open, the dashboard also nudges the processor every 15s so queues can drain
              without relying on cron alone.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 [&>*:last-child:nth-child(odd)]:col-span-2 xl:[&>*:last-child:nth-child(odd)]:col-span-1">
              <MetricCard
                label="Heartbeat"
                value={
                  processorState?.lastHeartbeatAt
                    ? formatMinutesAgo(processorState.lastHeartbeatAt)
                    : '-'
                }
                icon={Activity}
                accent={processorState?.stuckJobCount ? 'amber' : 'green'}
                sub={
                  processorState?.mode
                    ? `Last mode: ${processorState.mode}`
                    : 'No processor heartbeat yet'
                }
              />
              <MetricCard
                label="Active Jobs"
                value={(processorState?.activeJobCount ?? 0).toLocaleString()}
                icon={RefreshCw}
                accent="blue"
                sub={`${processorState?.queuedJobCount ?? 0} queued / ${processorState?.processingJobCount ?? 0} processing`}
              />
              <MetricCard
                label="Stuck Jobs"
                value={(processorState?.stuckJobCount ?? 0).toLocaleString()}
                icon={AlertTriangle}
                accent={processorState?.stuckJobCount ? 'amber' : 'green'}
                sub={
                  processorState?.stuckJobCount
                    ? `No progress for ${(processorState.staleJobThresholdMs / 60_000).toFixed(0)}+ min`
                    : 'No stuck jobs detected'
                }
              />
              <MetricCard
                label="Last Success"
                value={
                  processorState?.lastSuccessAt
                    ? formatMinutesAgo(processorState.lastSuccessAt)
                    : '-'
                }
                icon={CheckCircle}
                accent={processorState?.lastError ? 'amber' : 'green'}
                sub={
                  processorState?.lastError
                    ? 'Last processor run hit an error'
                    : 'Processor healthy'
                }
              />
            </div>

            {processorState?.lastError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="font-medium">Last processor error</p>
                <p className="mt-1">{processorState.lastError}</p>
              </div>
            )}

            {processorState?.stuckJobs?.length ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3">
                <p className="text-sm font-medium text-red-800">Stuck delivery jobs</p>
                <div className="mt-2 space-y-2 text-sm text-red-700">
                  {processorState.stuckJobs.slice(0, 3).map((job) => (
                    <div
                      key={job.id}
                      className="rounded-md border border-red-100 bg-white/70 px-3 py-2"
                    >
                      <p className="font-medium">{job.articleTitle}</p>
                      <p>
                        {job.phase} phase, {job.pendingCountEstimate} remaining, last progress{' '}
                        {formatMinutesAgo(job.lastProgressAt)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <CardTitle className="text-base">Article Email Engagement</CardTitle>
                <CardDescription>
                  Same-domain links only. No tracking pixel. Opens and reads are recorded after
                  on-page engagement signals.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadSummary()}
                  disabled={isLoading}
                  title="Refresh engagement data"
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="h-4 w-4" />
                  )}
                  <span className="ml-1.5">Refresh</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIncludeDeleted((current) => !current)}
                >
                  {includeDeleted ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  <span className="ml-1.5">{includeDeleted ? 'Hide Deleted' : 'Show Deleted'}</span>
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div
                aria-busy="true"
                aria-label="Loading article email engagement"
                className="space-y-2"
              >
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-10 w-full rounded-lg" />
                ))}
              </div>
            ) : error ? (
              <ErrorState
                title="Unable to load article email engagement"
                onRetry={() => void loadSummary()}
                details={error}
              />
            ) : summaries.length === 0 ? (
              <div className="py-12 text-center">
                <Users className="h-8 w-8 mx-auto text-muted-foreground/40 mb-3" />
                <p className="text-sm font-medium text-gray-900">No tracked article sends yet</p>
                <p className="text-xs text-muted-foreground mt-1">
                  Publish or reshare an article to start collecting email engagement.
                </p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Article</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Intended</TableHead>
                    <TableHead>Sent</TableHead>
                    <TableHead>Remaining</TableHead>
                    <TableHead>Failed</TableHead>
                    <TableHead>Opened</TableHead>
                    <TableHead>Read</TableHead>
                    <TableHead>Open Rate</TableHead>
                    <TableHead>Read Rate</TableHead>
                    <TableHead>Last Activity</TableHead>
                    <TableHead className="text-right">Recipients</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summaries.map((summary) => (
                    <TableRow key={summary.articleId}>
                      <TableCell className="align-top">
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 truncate max-w-[320px]">
                            {summary.articleTitle}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">
                            {summary.isDeleted
                              ? `Deleted ${formatDateTime(summary.deletedAt || null)}`
                              : summary.publishedAt
                                ? `Published ${formatDateTime(summary.publishedAt)}`
                                : 'Tracked via article email send'}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-col gap-2">
                          <Badge className={campaignStatusBadgeClass(summary.campaignStatus)}>
                            {campaignStatusLabel(summary)}
                          </Badge>
                          {summary.isDeleted && (
                            <Badge className="bg-slate-100 text-slate-700 border-slate-200">
                              deleted article
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {(
                          summary.intendedRecipientCount ??
                          summary.sent + summary.publishUndelivered + summary.publishFailed
                        ).toLocaleString()}
                      </TableCell>
                      <TableCell>{summary.sent.toLocaleString()}</TableCell>
                      <TableCell>{summary.pending.toLocaleString()}</TableCell>
                      <TableCell>{summary.failed.toLocaleString()}</TableCell>
                      <TableCell>{summary.opened.toLocaleString()}</TableCell>
                      <TableCell>{summary.read.toLocaleString()}</TableCell>
                      <TableCell>{formatRate(summary.openRate)}</TableCell>
                      <TableCell>{formatRate(summary.readRate)}</TableCell>
                      <TableCell>
                        {formatDateTime(
                          summary.lastActivityAt ||
                            summary.latestReadAt ||
                            summary.latestOpenedAt ||
                            summary.latestSentAt,
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          {summary.publishUndelivered > 0 && !summary.isDeleted && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void retryUndelivered(summary.articleId)}
                              disabled={retryingArticleId === summary.articleId}
                            >
                              {retryingArticleId === summary.articleId ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4" />
                              )}
                              <span className="ml-1.5">Re-send all</span>
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void openDetail(summary.articleId)}
                          >
                            View Recipients
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={Boolean(selectedArticleId)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedArticleId(null);
            setDetail(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-6xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>{detail?.summary.articleTitle || 'Recipient engagement'}</DialogTitle>
            <DialogDescription>
              Recipient-level article email activity, including send status, opens, and read
              completions.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-auto">
            {isDetailLoading ? (
              <div
                aria-busy="true"
                aria-label="Loading recipient activity"
                className="space-y-2 p-1"
              >
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-10 w-full rounded-lg" />
                ))}
              </div>
            ) : detailError && selectedArticleId ? (
              <ErrorState
                title="Unable to load recipient activity"
                onRetry={() => void openDetail(selectedArticleId)}
                details={detailError}
              />
            ) : !detail ? (
              <div className="py-16 text-center text-sm text-muted-foreground">
                No recipient detail available.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Badge className={campaignStatusBadgeClass(detail.summary.campaignStatus)}>
                      {campaignStatusLabel(detail.summary)}
                    </Badge>
                    {detail.summary.isDeleted && (
                      <Badge className="bg-slate-100 text-slate-700 border-slate-200">
                        deleted article
                      </Badge>
                    )}
                    {detail.summary.lastError && (
                      <p className="text-xs text-red-600 max-w-[420px]">
                        {detail.summary.lastError}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-6 gap-3 [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1">
                  <DetailStat
                    label="Intended"
                    value={
                      detail.summary.intendedRecipientCount ??
                      detail.summary.sent +
                        detail.summary.publishUndelivered +
                        detail.summary.publishFailed
                    }
                  />
                  <DetailStat label="Sent" value={detail.summary.sent} />
                  <DetailStat label="Remaining" value={detail.summary.pending} />
                  <DetailStat label="Failed" value={detail.summary.failed} />
                  <DetailStat label="Opened" value={detail.summary.opened} />
                  <DetailStat label="Read" value={detail.summary.read} />
                  <DetailStat label="Read Rate" value={formatRate(detail.summary.readRate)} />
                </div>

                {detail.summary.publishUndelivered > 0 && !detail.summary.isDeleted && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-amber-900">
                        {detail.summary.publishUndelivered} publish recipient(s) still need delivery
                        attention
                      </p>
                      <p className="text-xs text-amber-700 mt-1">
                        Re-send to all newsletter subscribers (same as publish). Failed addresses
                        stay on the retry queue.
                      </p>
                    </div>
                  </div>
                )}

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Recipient</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Opened</TableHead>
                      <TableHead>Read</TableHead>
                      <TableHead>Last Activity</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.recipients.map((recipient) => (
                      <TableRow key={recipient.token}>
                        <TableCell className="align-top">
                          <div>
                            <p className="font-medium text-gray-900">
                              {recipient.recipientName || recipient.recipientEmail}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">
                              {recipient.recipientEmail}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge className={sourceBadgeClass(recipient.source)}>
                            {recipient.source === 'reshare' ? 'Reshare' : 'Publish'}
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="space-y-1">
                            <Badge className={statusBadgeVariant(recipient.deliveryStatus)}>
                              {recipient.deliveryStatus}
                            </Badge>
                            {recipient.deliveryError && (
                              <p className="text-[11px] text-red-600 max-w-[240px] whitespace-normal">
                                {recipient.deliveryError}
                              </p>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {recipient.openedAt ? (
                            <div>
                              <p>{formatDateTime(recipient.openedAt)}</p>
                              <p className="text-xs text-muted-foreground mt-1">
                                {recipient.openCount} event(s)
                              </p>
                            </div>
                          ) : (
                            '-'
                          )}
                        </TableCell>
                        <TableCell>
                          {recipient.readAt ? (
                            <div>
                              <p>{formatDateTime(recipient.readAt)}</p>
                              <p className="text-xs text-muted-foreground mt-1">
                                {recipient.readCount} event(s)
                              </p>
                            </div>
                          ) : (
                            '-'
                          )}
                        </TableCell>
                        <TableCell>
                          {formatDateTime(
                            recipient.lastReadAt || recipient.lastOpenedAt || recipient.sentAt,
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setSelectedArticleId(null);
                setDetail(null);
              }}
            >
              Close
            </Button>
            {detail && detail.summary.publishUndelivered > 0 && !detail.summary.isDeleted && (
              <Button
                onClick={() => void retryUndelivered(detail.summary.articleId)}
                disabled={retryingArticleId === detail.summary.articleId}
              >
                {retryingArticleId === detail.summary.articleId ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                )}
                Retry undelivered ({detail.summary.publishUndelivered})
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MetricCard({
  label,
  value,
  icon: Icon,
  accent,
  sub,
}: {
  label: string;
  value: string;
  icon: React.ElementType;
  accent: 'blue' | 'purple' | 'green' | 'amber';
  sub: string;
}) {
  const tone = {
    blue: 'bg-blue-50 text-blue-600 ring-blue-100',
    purple: 'bg-purple-50 text-purple-600 ring-purple-100',
    green: 'bg-green-50 text-green-600 ring-green-100',
    amber: 'bg-amber-50 text-amber-600 ring-amber-100',
  }[accent];

  return (
    <Card>
      <CardContent className="pt-5 pb-4 px-5">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{label}</p>
            <p className="text-2xl font-bold tracking-tight text-gray-900">{value}</p>
          </div>
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ring-1 ${tone}`}>
            <Icon className="w-5 h-5" />
          </div>
        </div>
        <p className="text-xs text-muted-foreground mt-2">{sub}</p>
      </CardContent>
    </Card>
  );
}

function DetailStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border bg-muted/20 px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold text-gray-900 mt-1">{value}</p>
    </div>
  );
}
