/**
 * Server state for the Issue Manager's event figures (GUIDELINES §6). The
 * issue list itself is still loaded by IssuesModule; these two are separate
 * requests so a slow count never holds the list or the issue page.
 */
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { qualityIssueKeys } from '../../../../utils/queryKeys';
import { fetchIssueEvents, fetchIssueInsights, fetchIssueOverview } from './api';

const STALE_TIME = 60 * 1000;

/** Recent activity for every issue, for the list. */
export function useIssueOverview(enabled = true) {
  return useQuery({
    queryKey: qualityIssueKeys.overview(),
    queryFn: fetchIssueOverview,
    staleTime: STALE_TIME,
    enabled,
  });
}

/** The full picture of one issue, for its page. */
export function useIssueInsights(fingerprint: string, enabled = true) {
  return useQuery({
    queryKey: qualityIssueKeys.insights(fingerprint),
    queryFn: () => fetchIssueInsights(fingerprint),
    staleTime: STALE_TIME,
    enabled,
  });
}

/** An issue's events, newest first, a page at a time. */
export function useIssueEvents(fingerprint: string) {
  return useInfiniteQuery({
    queryKey: qualityIssueKeys.events(fingerprint),
    queryFn: ({ pageParam }) => fetchIssueEvents(fingerprint, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextBefore,
    staleTime: STALE_TIME,
  });
}
