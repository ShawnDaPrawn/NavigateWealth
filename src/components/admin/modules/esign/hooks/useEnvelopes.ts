/**
 * useEnvelopes Hook (React Query)
 *
 * Guidelines §6  — All server state managed by React Query.
 * Guidelines §11.2 — Deterministic query keys from centralized registry.
 */

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { esignApi } from '../api';
import type { EsignEnvelope } from '../types';
import { esignKeys } from './useEnvelopesQuery';

interface UseEnvelopesOptions {
  clientId?: string;
  clientEmail?: string;
  autoLoad?: boolean;
}

interface UseEnvelopesReturn {
  envelopes: EsignEnvelope[];
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  getEnvelope: (id: string) => Promise<EsignEnvelope | null>;
}

/**
 * Reads what is shown of the envelopes again: what is on screen now, the rest
 * when it is next opened. The dashboard is off screen while a document is
 * prepared and used to come back with the list it had kept, so a document just
 * sent was missing from it for up to two minutes.
 */
export function useRefreshEnvelopes(): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: esignKeys.all });
  }, [queryClient]);
}

export function useEnvelopes(options: UseEnvelopesOptions = {}): UseEnvelopesReturn {
  const { clientId, clientEmail, autoLoad = true } = options;
  const queryClient = useQueryClient();

  const listKey = useMemo(
    () => (clientId ? esignKeys.clientEnvelopes(clientId) : esignKeys.allEnvelopes()),
    [clientId],
  );
  const {
    data: envelopes = [],
    isLoading: loading,
    error: queryError,
  } = useQuery({
    queryKey: listKey,
    queryFn: async () => {
      if (clientId) {
        const response = await esignApi.getClientEnvelopes(clientId, clientEmail);
        return response.envelopes || [];
      }
      const response = await esignApi.getAllEnvelopes();
      return response.envelopes || [];
    },
    enabled: autoLoad,
    staleTime: 2 * 60 * 1000, // 2 minutes
  });

  // Invalidate THIS list's key too: a client's list lives under
  // ['esign', 'client', id], outside esignKeys.envelopes(), so the client
  // drawer's refetch() after a send/void/delete never refreshed its own list.
  const refetch = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: esignKeys.envelopes() }),
      queryClient.invalidateQueries({ queryKey: listKey }),
    ]);
  }, [queryClient, listKey]);

  const getEnvelope = useCallback(async (id: string): Promise<EsignEnvelope | null> => {
    try {
      return await esignApi.getEnvelope(id);
    } catch (err) {
      console.error('Failed to load envelope:', err);
      return null;
    }
  }, []);

  return {
    envelopes,
    loading,
    error: queryError
      ? queryError instanceof Error
        ? queryError.message
        : 'Failed to load envelopes'
      : null,
    refetch,
    getEnvelope,
  };
}
