/** Audit trail — server state (§11.2). */

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { adminAuditApi } from '../api';
import { auditTrailKeys } from '../hooks/queryKeys';
import type { AuditLogFilters } from '../types';

/** One page of entries. The previous page stays on screen while the next loads. */
export function useAuditTrailPage(query: AuditLogFilters) {
  return useQuery({
    queryKey: auditTrailKeys.list({ ...query }),
    queryFn: () => adminAuditApi.getPage(query),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

/** Everyone with entries, for the person filter. */
export function useAuditActors() {
  return useQuery({
    queryKey: auditTrailKeys.actors(),
    queryFn: () => adminAuditApi.getActors(),
    staleTime: 5 * 60_000,
  });
}
