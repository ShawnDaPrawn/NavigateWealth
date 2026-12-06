/**
 * Server state for the Issue Manager's event figures (GUIDELINES §6). The
 * issue list itself is still loaded by IssuesModule; these two are separate
 * requests so a slow count never holds the list or the issue page.
 */
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { qualityIssueKeys } from '../../../../utils/queryKeys';
import {
  createInboundFilter,
  deleteInboundFilter,
  fetchInboundFilters,
  fetchIssueEvents,
  fetchIssueInsights,
  fetchIssueOverview,
} from './api';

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

/** The rules that drop matching browser reports. */
export function useInboundFilters() {
  return useQuery({
    queryKey: qualityIssueKeys.filters(),
    queryFn: fetchInboundFilters,
    staleTime: STALE_TIME,
  });
}

export function useAddInboundFilter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createInboundFilter,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qualityIssueKeys.filters() }),
  });
}

export function useRemoveInboundFilter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteInboundFilter,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qualityIssueKeys.filters() }),
  });
}
