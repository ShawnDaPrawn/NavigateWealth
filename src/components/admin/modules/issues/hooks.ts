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
  mergeQualityIssue,
  searchIssueEvents,
  unmergeQualityIssue,
} from './api';
import { useDebouncedValue } from '../../../../shared/hooks/useDebouncedValue';
import {
  eventSearchTerms,
  type IssueEventMatches,
} from '../../../../shared/quality/issueEventSearch';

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

/**
 * Merging and unmerging change which events belong to which issue, so every
 * event figure is read again. The list itself is reloaded by IssuesModule.
 */
export function useMergeIssue() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ from, into }: { from: string; into: string }) => mergeQualityIssue(from, into),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qualityIssueKeys.all }),
  });
}

export function useUnmergeIssue() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unmergeQualityIssue,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qualityIssueKeys.all }),
  });
}

const SEARCH_SETTLE_MS = 300;

export interface IssueEventSearch {
  /**
   * The issues whose events match what is in the search box now. Absent while
   * the search is too short to run, still being typed, loading, or failed.
   */
  matches?: IssueEventMatches;
  /**
   * More issues matched than one search can name, so an issue that is not in
   * `matches` may still have a matching event.
   */
  truncated: boolean;
  /** A search is on its way: the list may still gain issues. */
  isSearching: boolean;
  /** The search failed. The list still shows what matches on the issue itself. */
  isError: boolean;
}

/**
 * Searches the events of every issue for what is typed in the list's search
 * box, once typing has paused. The answer is only handed back while it is the
 * answer to the search on screen, so the list never shows matches for words
 * that have since been changed.
 */
export function useIssueEventSearch(search: string): IssueEventSearch {
  const typed = eventSearchTerms(search).join(' ');
  const settled = eventSearchTerms(useDebouncedValue(search, SEARCH_SETTLE_MS)).join(' ');
  const query = useQuery({
    queryKey: qualityIssueKeys.eventSearch(settled),
    queryFn: () => searchIssueEvents(settled),
    staleTime: STALE_TIME,
    enabled: settled !== '',
  });

  if (typed === '') return { truncated: false, isSearching: false, isError: false };
  const current = typed === settled;
  return {
    matches: current ? query.data?.matches : undefined,
    truncated: current && query.data?.truncated === true,
    isSearching: !current || query.isLoading,
    isError: current && query.isError,
  };
}
