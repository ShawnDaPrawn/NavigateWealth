/**
 * Data hooks for Compliance. Every change invalidates the whole `compliance`
 * key: the screens show the same few records from several angles (a report
 * moves the Overview, the People list, a register and a profile at once), and
 * a stale figure on a compliance screen is worse than a refetch.
 */
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationOptions,
} from '@tanstack/react-query';
import { clientKeys, complianceKeys } from '../../../../utils/queryKeys';
import { useCurrentUserPermissions } from '../personnel';
import type { RiskReport, SubjectKind } from '../../../../shared/compliance';
import { complianceApi } from './api';

const STALE = 30_000;

/** What the signed-in person may do in Compliance. */
export function useComplianceAccess() {
  const { canDo, isSuperAdmin, permissions } = useCurrentUserPermissions();
  const can = (capability: 'view' | 'create' | 'edit' | 'delete' | 'approve') =>
    isSuperAdmin || canDo('compliance', capability);
  return {
    canCreate: can('create'),
    canEdit: can('edit'),
    /** Compliance has no separate delete permission: whoever may edit may delete. */
    canDelete: can('edit'),
    /** The key individual or compliance officer: approves ratings and the RMCP. */
    /**
     * Approval must have been given on purpose. Elsewhere an account with no
     * capabilities ticked has all of them; here it does not, and the server
     * applies the same rule.
     */
    canApprove:
      isSuperAdmin ||
      (can('approve') &&
        (permissions
          ? (permissions.modules?.compliance?.capabilities ?? []).includes('approve')
          : true)),
  };
}

export type ComplianceAccess = ReturnType<typeof useComplianceAccess>;

// ── Reads ────────────────────────────────────────────────────────────────────

export const useOverview = () =>
  useQuery({
    queryKey: complianceKeys.overview(),
    queryFn: complianceApi.overview,
    staleTime: STALE,
  });

export const useRmcp = () =>
  useQuery({ queryKey: complianceKeys.rmcp(), queryFn: complianceApi.rmcp, staleTime: STALE });

export const useRmcpVersion = (version: string | null) =>
  useQuery({
    queryKey: complianceKeys.rmcpVersion(version ?? ''),
    queryFn: () => complianceApi.rmcpVersion(version!),
    enabled: Boolean(version),
    staleTime: Infinity,
  });

export const useReports = () =>
  useQuery({
    queryKey: complianceKeys.reports(),
    queryFn: complianceApi.reports,
    staleTime: STALE,
  });

export const useReport = (id: string | null) =>
  useQuery({
    queryKey: complianceKeys.report(id ?? ''),
    queryFn: () => complianceApi.report(id!),
    enabled: Boolean(id),
    staleTime: STALE,
  });

export const useSubjectRecords = () =>
  useQuery({
    queryKey: complianceKeys.subjects(),
    queryFn: complianceApi.subjects,
    staleTime: STALE,
  });

export const useSubjectRecord = (id: string | null, kind: SubjectKind) =>
  useQuery({
    queryKey: complianceKeys.subject(id ?? ''),
    queryFn: () => complianceApi.subject(id!, kind),
    enabled: Boolean(id),
    staleTime: STALE,
  });

/** Every company and trust Compliance keeps a record for. */
export const useEntityRecords = () =>
  useQuery({
    queryKey: complianceKeys.entities(),
    queryFn: () => complianceApi.entities(),
    staleTime: STALE,
  });

export const useLists = () =>
  useQuery({ queryKey: complianceKeys.lists(), queryFn: complianceApi.lists, staleTime: STALE });

/** Every pass of everyone against a list, and what the nightly job last did. */
export const useScreeningHistory = () =>
  useQuery({
    queryKey: complianceKeys.screeningRuns(),
    queryFn: () => complianceApi.screeningHistory(),
    staleTime: STALE,
  });

export const useListEntries = (id: string | null, query: string) =>
  useQuery({
    queryKey: complianceKeys.listEntries(id ?? '', query),
    queryFn: () => complianceApi.listEntries(id!, query),
    enabled: Boolean(id),
    staleTime: STALE,
    placeholderData: (previous) => previous,
  });

export const useRegister = (id: string | null, enabled = true) =>
  useQuery({
    queryKey: complianceKeys.register(id ?? ''),
    queryFn: () => complianceApi.register(id!),
    enabled: Boolean(id) && enabled,
    staleTime: STALE,
    retry: false,
  });

export const useObligations = () =>
  useQuery({
    queryKey: complianceKeys.obligations(),
    queryFn: complianceApi.obligations,
    staleTime: STALE,
  });

export const useFileReviews = () =>
  useQuery({
    queryKey: complianceKeys.fileReviews(),
    queryFn: complianceApi.fileReviews,
    staleTime: STALE,
  });

// ── Writes ───────────────────────────────────────────────────────────────────

const refresh = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ queryKey: complianceKeys.all });

/**
 * A mutation that refreshes every Compliance screen when it lands.
 *
 * ```ts
 * const save = useComplianceMutation(complianceApi.saveDraft);
 * save.mutate(config, { onSuccess: () => toast.success('Draft saved') });
 * ```
 */
export function useComplianceMutation<TInput, TResult>(
  mutationFn: (input: TInput) => Promise<TResult>,
  options?: Pick<UseMutationOptions<TResult, Error, TInput>, 'onSuccess' | 'onError'>,
) {
  const queryClient = useQueryClient();
  return useMutation<TResult, Error, TInput>({
    mutationFn,
    ...options,
    onSuccess: async (...args) => {
      await refresh(queryClient);
      await options?.onSuccess?.(...args);
    },
  });
}

/**
 * A mutation that returns the changed report. The report on screen updates at
 * once from the answer, then everything else refreshes behind it.
 */
export function useReportMutation<TInput>(mutationFn: (input: TInput) => Promise<RiskReport>) {
  const queryClient = useQueryClient();
  return useMutation<RiskReport, Error, TInput>({
    mutationFn,
    onSuccess: (report) => {
      queryClient.setQueryData(complianceKeys.report(report.id), report);
      // A finalised, approved, stopped or reopened report changes the client's
      // own record, which Client Management caches for several minutes.
      if (report.status !== 'draft' || report.screening) {
        void queryClient.invalidateQueries({ queryKey: clientKeys.profile(report.subjectId) });
        void queryClient.invalidateQueries({ queryKey: clientKeys.lists() });
      }
      void queryClient.invalidateQueries({
        queryKey: complianceKeys.all,
        predicate: (q) => q.queryKey.join('/') !== complianceKeys.report(report.id).join('/'),
      });
    },
  });
}
