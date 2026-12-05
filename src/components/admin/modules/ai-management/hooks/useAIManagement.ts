/**
 * AI Management Module — React Query Hooks
 *
 * All server state managed via React Query (§6, §11.2).
 * Hooks are narrowly scoped and named after intent.
 */

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { aiManagementKeys } from './queryKeys';
import {
  agentApi,
  vascoConfigApi,
  analyticsApi,
  feedbackApi,
  handoffApi,
  ragIndexApi,
  surfacesApi,
} from '../api';
import { QUERY_STALE_TIME, ANALYTICS_STALE_TIME } from '../constants';
import type { HandoffStatus, RebuildProgress } from '../types';
import { toast } from 'sonner';

// ============================================================================
// AGENT REGISTRY
// ============================================================================

export function useAgents() {
  return useQuery({
    queryKey: aiManagementKeys.agents(),
    queryFn: () => agentApi.getAgents(),
    staleTime: QUERY_STALE_TIME,
  });
}

export function useAgent(id: string) {
  return useQuery({
    queryKey: aiManagementKeys.agent(id),
    queryFn: () => agentApi.getAgent(id),
    staleTime: QUERY_STALE_TIME,
    enabled: !!id,
  });
}

// ============================================================================
// SURFACES — where Vasco works
// ============================================================================

export function useVascoSurfaces() {
  return useQuery({
    queryKey: aiManagementKeys.surfaces(),
    queryFn: () => surfacesApi.getOverview(),
    staleTime: QUERY_STALE_TIME,
  });
}

// ============================================================================
// VASCO CONFIG (Feature Flag)
// ============================================================================

export function useVascoConfig() {
  return useQuery({
    queryKey: aiManagementKeys.vascoConfig(),
    queryFn: () => vascoConfigApi.getConfig(),
    staleTime: QUERY_STALE_TIME,
  });
}

export function useToggleVasco() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (enabled: boolean) => vascoConfigApi.updateConfig(enabled),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.vascoConfig() });
      toast.success(`Vasco ${data.enabled ? 'enabled' : 'disabled'} successfully`);
    },
    onError: () => {
      toast.error('Failed to update Vasco status');
    },
  });
}

// ============================================================================
// ANALYTICS
// ============================================================================

export function useAnalyticsSummary() {
  return useQuery({
    queryKey: aiManagementKeys.analytics(),
    queryFn: () => analyticsApi.getSummary(),
    staleTime: ANALYTICS_STALE_TIME,
  });
}

// ============================================================================
// FEEDBACK
// ============================================================================

export function useFeedback(limit = 50) {
  return useQuery({
    queryKey: aiManagementKeys.feedback(),
    queryFn: () => feedbackApi.getRecent(limit),
    staleTime: QUERY_STALE_TIME,
  });
}

// ============================================================================
// HANDOFFS
// ============================================================================

export function useHandoffs(status?: HandoffStatus) {
  return useQuery({
    queryKey: aiManagementKeys.handoffs(status),
    queryFn: () => handoffApi.getAll(status),
    staleTime: QUERY_STALE_TIME,
  });
}

export function useUpdateHandoffStatus() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: HandoffStatus }) =>
      handoffApi.updateStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.all });
      toast.success('Handoff status updated');
    },
    onError: () => {
      toast.error('Failed to update handoff status');
    },
  });
}

// ============================================================================
// RAG INDEX
// ============================================================================

export function useRagIndexStatus() {
  return useQuery({
    queryKey: aiManagementKeys.ragIndex(),
    queryFn: () => ragIndexApi.getStatus(),
    staleTime: ANALYTICS_STALE_TIME,
  });
}

/**
 * Rebuild the knowledge index. The server works in bounded steps, so this
 * runs several requests; `progress` reports how far it has got.
 */
export function useTriggerReindex() {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<RebuildProgress | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      setProgress(null);
      return ragIndexApi.triggerReindex(setProgress);
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
      const kbCount = result.kbEntriesIndexed ?? 0;
      const seconds = ((result.durationMs ?? 0) / 1000).toFixed(1);
      toast.success(
        `Vasco's knowledge is up to date: ${result.articlesIndexed} articles and ${kbCount} entries (${result.totalChunks} chunks), checked in ${seconds}s`,
      );
      if (result.errors && result.errors.length > 0) {
        toast.error(
          `${result.errors.length} source${result.errors.length === 1 ? '' : 's'} could not be indexed: ${result.errors[0]}`,
        );
      }
    },
    onError: () => {
      // Whatever finished before the failure is kept; the counts show it.
      queryClient.invalidateQueries({ queryKey: aiManagementKeys.ragIndex() });
      toast.error(
        'The rebuild stopped part-way. What was done is kept — press Rebuild to carry on.',
      );
    },
    onSettled: () => setProgress(null),
  });

  return Object.assign(mutation, { progress });
}
