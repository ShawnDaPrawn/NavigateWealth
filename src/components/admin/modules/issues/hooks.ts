/**
 * Server state for the Issue Manager's event figures (GUIDELINES §6). The
 * issue list itself is still loaded by IssuesModule; this is a separate
 * request so a slow count never holds the list.
 */
import { useQuery } from '@tanstack/react-query';
import { qualityIssueKeys } from '../../../../utils/queryKeys';
import { fetchIssueOverview } from './api';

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
